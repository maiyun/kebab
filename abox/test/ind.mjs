import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as rpc from '../../lib/core/rpc.js';
import { IndManager, discoverIndConfigs, normalizeIndConfigs } from '../../sys/master/ind.js';

const SOURCE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RUNNER_PATH = path.join(SOURCE_DIR, 'sys', 'ind.js');
const MAIN_PATH = path.join(SOURCE_DIR, 'main.js');

/** --- 轮询等待条件满足，超时抛出可读错误 --- */
async function waitFor(predicate, timeoutMs = 8_000, label = 'condition') {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const result = await predicate();
        if (result) {
            return result;
        }
        await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`Timed out waiting for ${label}`);
}

/** --- 获取一个本机临时空闲 TCP 端口 --- */
function getFreePort() {
    return new Promise((resolve, reject) => {
        const server = net.createServer();
        server.unref();
        server.on('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const address = server.address();
            const port = typeof address === 'object' && address ? address.port : 0;
            server.close((err) => {
                if (err) {
                    reject(err);
                    return;
                }
                resolve(port);
            });
        });
    });
}

/** --- 创建带标准 conf/ 与 ind/ 的临时 Kebab 运行根目录 --- */
function createTempHost(configOverrides = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kebab-ind-test-'));
    for (const sub of ['conf', 'conf/vhost', 'conf/cert', 'ind', 'www', 'ftmp', 'log', 'lib', 'mod']) {
        fs.mkdirSync(path.join(dir, sub), { recursive: true });
    }
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({
        'name': 'kebab-ind-fixture',
        'type': 'module',
    }, null, 2));
    fs.writeFileSync(path.join(dir, 'conf/cert.json'), '[]');
    const config = {
        'httpPort': 0,
        'httpsPort': 0,
        'rpcPort': 0,
        'rpcSecret': '0123456789abcdef0123456789abcdef',
        'debug': false,
        'max': 2,
        'hosts': [],
        'logFormat': 'jsonl',
        'logRetention': false,
        'set': {
            'timezone': 8,
            'mustHttps': false,
            'cacheTtl': 0,
            'staticVer': '1',
            'staticPath': '',
        },
        'kv': {
            'host': '',
            'port': 6379,
            'index': 0,
            'pre': 'test:',
            'user': '',
            'pwd': '',
        },
        ...configOverrides,
    };
    fs.writeFileSync(path.join(dir, 'conf/config.json'), JSON.stringify(config, null, 2));
    return { dir, config };
}

/** --- 写入一个测试用 ind 模块及可选 ind.json 清单 --- */
function writeIndScript(hostDir, name, sourceCode, manifest) {
    const indDir = path.join(hostDir, 'ind', name);
    fs.mkdirSync(indDir, { recursive: true });
    fs.writeFileSync(path.join(indDir, 'index.js'), sourceCode);
    if (manifest !== undefined) {
        fs.writeFileSync(
            path.join(indDir, 'ind.json'),
            typeof manifest === 'string' ? manifest : JSON.stringify(manifest, null, 2)
        );
    }
}

/** --- 读取 JSONL 事件日志文件 --- */
function readEvents(filePath) {
    if (!fs.existsSync(filePath)) {
        return [];
    }
    return fs.readFileSync(filePath, 'utf8')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => JSON.parse(line));
}

/** --- 构造可注入故障与过期控制的共享内存 KV 分布式锁 --- */
function createSharedMockKv() {
    const locks = new Map();
    const history = [];
    let failMode = false;
    let tokenSeq = 0;

    const cleanupExpired = (key) => {
        const item = locks.get(key);
        if (item && Date.now() >= item.expiresAt) {
            locks.delete(key);
        }
    };

    const client = {
        async lock(key, ttl, token) {
            history.push({ 'op': 'lock', 'key': key, 'at': Date.now() });
            if (failMode) {
                return false;
            }
            cleanupExpired(key);
            if (locks.has(key)) {
                return null;
            }
            const nextToken = token ?? `tok-${++tokenSeq}`;
            locks.set(key, {
                'token': nextToken,
                'expiresAt': Date.now() + ttl * 1_000,
            });
            return nextToken;
        },
        async renewLock(key, token, ttl) {
            history.push({ 'op': 'renew', 'key': key, 'token': token, 'at': Date.now() });
            if (failMode) {
                return false;
            }
            cleanupExpired(key);
            const item = locks.get(key);
            if (!item || item.token !== token) {
                return 0;
            }
            item.expiresAt = Date.now() + ttl * 1_000;
            return 1;
        },
        async unlock(key, token) {
            history.push({ 'op': 'unlock', 'key': key, 'token': token, 'at': Date.now() });
            if (failMode) {
                return false;
            }
            cleanupExpired(key);
            const item = locks.get(key);
            if (!item || item.token !== token) {
                return 0;
            }
            locks.delete(key);
            return 1;
        },
    };

    return {
        client,
        locks,
        history,
        setFail(flag) {
            failMode = flag;
        },
        forceExpire(key) {
            locks.delete(key);
        },
    };
}

/** --- 向指定本机 RPC 端口发送签名命令 --- */
function sendRpc(rpcPort, secret, payload) {
    return new Promise((resolve, reject) => {
        const req = http.request({
            'hostname': '127.0.0.1',
            'port': rpcPort,
            'path': '/' + rpc.sign({
                ...payload,
                'time': Math.floor(Date.now() / 1_000),
            }, secret),
        }, (res) => {
            const chunks = [];
            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () => resolve({
                'statusCode': res.statusCode,
                'body': Buffer.concat(chunks).toString('utf8'),
            }));
        });
        req.on('error', reject);
        req.end();
    });
}

test('normalizeIndConfigs normalizes objects, defaults, and rejects invalid names', () => {
    const warnings = [];
    const list = normalizeIndConfigs([
        { 'name': 'basic-job' },
        { 'name': 'basic-job', 'mode': 'cluster' },
        { 'name': 'multi-worker', 'mode': 'node', 'instances': 3, 'restartWithWeb': true },
        { 'name': 'global-cron', 'mode': 'cluster', 'instances': 4, 'ttl': 2, 'autoRestart': false },
        { 'name': '../escape' },
        { 'name': 'sub/path' },
        { 'name': '' },
        { 'name': 'bad name' },
    ], (...args) => warnings.push(args));

    assert.equal(list.length, 3);
    assert.deepEqual(list[0], {
        'name': 'basic-job',
        'mode': 'node',
        'instances': 1,
        'ttl': 30,
        'restartWithWeb': false,
        'autoRestart': true,
        'stopTimeoutMs': 10_000,
    });
    assert.deepEqual(list[1], {
        'name': 'multi-worker',
        'mode': 'node',
        'instances': 3,
        'ttl': 30,
        'restartWithWeb': true,
        'autoRestart': true,
        'stopTimeoutMs': 10_000,
    });
    assert.deepEqual(list[2], {
        'name': 'global-cron',
        'mode': 'cluster',
        'instances': 1,
        'ttl': 5,
        'restartWithWeb': false,
        'autoRestart': false,
        'stopTimeoutMs': 10_000,
    });
    assert.ok(warnings.length >= 5);
});

test('discoverIndConfigs scans ind/*/ind.json, skips non-autoStart and invalid entries, and sorts by directory name', async (t) => {
    const { dir } = createTempHost();
    const indDir = path.join(dir, 'ind');
    t.after(() => {
        fs.rmSync(dir, { 'recursive': true, 'force': true });
    });

    // --- 缺失目录返回空数组 ---
    assert.deepEqual(await discoverIndConfigs(path.join(dir, 'missing-ind')), []);

    // --- 普通文件、隐藏目录、无 ind.json、autoStart 未开启均应静默跳过 ---
    fs.writeFileSync(path.join(indDir, 'lock.txt'), '123');
    writeIndScript(dir, '.hidden-job', '', { 'autoStart': true });
    writeIndScript(dir, 'standalone-only', '');
    writeIndScript(dir, 'disabled-job', '', { 'autoStart': false, 'mode': 'node' });
    writeIndScript(dir, 'implicit-off', '', { 'mode': 'cluster' });

    // --- 非法目录名与损坏 ind.json 应记录告警并跳过 ---
    writeIndScript(dir, 'bad dir', '', { 'autoStart': true });
    writeIndScript(dir, 'broken-json', '', '{not-valid-json');
    writeIndScript(dir, 'array-json', '', '[]');

    // --- 合法启用项按目录名升序返回并补全默认值 ---
    writeIndScript(dir, 'zeta-node', '', {
        'autoStart': true,
        'mode': 'node',
        'instances': 2,
        'restartWithWeb': true,
    });
    writeIndScript(dir, 'alpha-cluster', '', {
        'autoStart': true,
        'mode': 'cluster',
        'ttl': 15,
        'autoRestart': false,
    });

    const warnings = [];
    const list = await discoverIndConfigs(indDir, (...args) => warnings.push(args));
    assert.deepEqual(list, [
        {
            'name': 'alpha-cluster',
            'mode': 'cluster',
            'instances': 1,
            'ttl': 15,
            'restartWithWeb': false,
            'autoRestart': false,
            'stopTimeoutMs': 10_000,
        },
        {
            'name': 'zeta-node',
            'mode': 'node',
            'instances': 2,
            'ttl': 30,
            'restartWithWeb': true,
            'autoRestart': true,
            'stopTimeoutMs': 10_000,
        },
    ]);
    assert.equal(warnings.length, 3);
});

test('node mode runs single or multi-instance child processes, restarts stop-before-start, and supports legacy scripts', async (t) => {
    const { dir } = createTempHost();
    const eventsFile = path.join(dir, 'events.jsonl');
    const exclusivePort = await getFreePort();

    // --- 演示模块 1：独占端口，验证 restart 严格“先停旧、再起新”无 EADDRINUSE ---
    writeIndScript(dir, 'port-holder', `
        import fs from 'node:fs';
        import net from 'node:net';
        let server = null;
        export async function start(ctx) {
            server = net.createServer();
            await new Promise((resolve, reject) => {
                server.once('error', reject);
                server.listen(${exclusivePort}, '127.0.0.1', resolve);
            });
            fs.appendFileSync(${JSON.stringify(eventsFile)}, JSON.stringify({
                type: 'start', name: ctx.name, mode: ctx.mode, slot: ctx.slot, pid: process.pid, at: Date.now()
            }) + '\\n');
        }
        export async function stop() {
            if (server) {
                await new Promise((resolve) => server.close(resolve));
                server = null;
            }
            fs.appendFileSync(${JSON.stringify(eventsFile)}, JSON.stringify({
                type: 'stop', name: 'port-holder', pid: process.pid, at: Date.now()
            }) + '\\n');
        }
    `);

    // --- 演示模块 2：单机多实例（instances: 2） ---
    writeIndScript(dir, 'worker-pool', `
        import fs from 'node:fs';
        let timer = null;
        export async function start(ctx) {
            fs.appendFileSync(${JSON.stringify(eventsFile)}, JSON.stringify({
                type: 'start', name: ctx.name, mode: ctx.mode, slot: ctx.slot, pid: process.pid
            }) + '\\n');
            timer = setInterval(() => {}, 10_000);
        }
        export async function stop() {
            clearInterval(timer);
        }
    `);

    // --- 演示模块 3：兼容旧式顶层脚本（不导出 start/stop） ---
    writeIndScript(dir, 'legacy-script', `
        import fs from 'node:fs';
        fs.appendFileSync(${JSON.stringify(eventsFile)}, JSON.stringify({
            type: 'legacy-start', pid: process.pid
        }) + '\\n');
        setInterval(() => {}, 10_000);
    `);

    const manager = new IndManager([
        { 'name': 'port-holder' },
        { 'name': 'worker-pool', 'mode': 'node', 'instances': 2 },
        { 'name': 'legacy-script' },
    ], {
        'runnerPath': RUNNER_PATH,
        'cwd': dir,
        'log': () => {},
    });
    t.after(async () => {
        await manager.stopAll();
        fs.rmSync(dir, { 'recursive': true, 'force': true });
    });

    await manager.startAll();

    // --- 等待全部子进程完成启动 ---
    await waitFor(() => {
        const events = readEvents(eventsFile);
        const portStarts = events.filter((e) => e.type === 'start' && e.name === 'port-holder');
        const poolStarts = events.filter((e) => e.type === 'start' && e.name === 'worker-pool');
        const legacyStarts = events.filter((e) => e.type === 'legacy-start');
        return portStarts.length === 1 && poolStarts.length === 2 && legacyStarts.length === 1;
    }, 8_000, 'node mode ind startups');

    const status = manager.getStatus();
    const portStatus = status.find((s) => s.name === 'port-holder');
    const poolStatus = status.find((s) => s.name === 'worker-pool');
    assert.equal(portStatus.mode, 'node');
    assert.equal(portStatus.leader, false);
    assert.equal(portStatus.pids.length, 1);
    assert.equal(poolStatus.pids.length, 2);

    const poolSlots = readEvents(eventsFile)
        .filter((e) => e.type === 'start' && e.name === 'worker-pool')
        .map((e) => e.slot)
        .sort();
    assert.deepEqual(poolSlots, [0, 1]);

    // --- 重启独占端口的 ind：必须先停旧进程释放端口，再拉起新进程 ---
    const oldPid = portStatus.pids[0];
    assert.equal(await manager.restart('port-holder'), true);
    await waitFor(() => {
        const events = readEvents(eventsFile).filter((e) => e.name === 'port-holder');
        return events.length >= 3;
    }, 8_000, 'port-holder restart events');

    const portEvents = readEvents(eventsFile).filter((e) => e.name === 'port-holder');
    assert.equal(portEvents[0].type, 'start');
    assert.equal(portEvents[1].type, 'stop');
    assert.equal(portEvents[1].pid, oldPid);
    assert.equal(portEvents[2].type, 'start');
    assert.notEqual(portEvents[2].pid, oldPid);
    assert.ok(portEvents[2].at >= portEvents[1].at);

    await manager.stopAll();
    const stoppedStatus = manager.getStatus();
    for (const item of stoppedStatus) {
        assert.equal(item.state, 'stopped');
        assert.equal(item.pids.length, 0);
    }
});

test('node mode auto-restarts crashed child with backoff and reload reconciles config', async (t) => {
    const { dir } = createTempHost();
    const markerFile = path.join(dir, 'crash-count.txt');

    // --- 首次启动故意退出码 1 崩溃，第二次保持运行 ---
    writeIndScript(dir, 'flaky-job', `
        import fs from 'node:fs';
        const prev = fs.existsSync(${JSON.stringify(markerFile)})
            ? Number(fs.readFileSync(${JSON.stringify(markerFile)}, 'utf8'))
            : 0;
        const next = prev + 1;
        fs.writeFileSync(${JSON.stringify(markerFile)}, String(next));
        if (next === 1) {
            process.exit(1);
        }
        setInterval(() => {}, 10_000);
    `);

    writeIndScript(dir, 'added-job', `
        import fs from 'node:fs';
        fs.writeFileSync(${JSON.stringify(path.join(dir, 'added.txt'))}, String(process.pid));
        setInterval(() => {}, 10_000);
    `);

    const manager = new IndManager([{ 'name': 'flaky-job' }], {
        'runnerPath': RUNNER_PATH,
        'cwd': dir,
        'log': () => {},
        'backoffBaseMs': 100,
        'backoffMaxMs': 500,
    });
    t.after(async () => {
        await manager.stopAll();
        fs.rmSync(dir, { 'recursive': true, 'force': true });
    });

    await manager.startAll();
    await waitFor(() => {
        return fs.existsSync(markerFile) && fs.readFileSync(markerFile, 'utf8') === '2';
    }, 8_000, 'flaky-job auto-restart');

    const afterCrash = manager.getStatus().find((s) => s.name === 'flaky-job');
    assert.equal(afterCrash.restarts, 1);
    assert.equal(afterCrash.pids.length, 1);
    const stablePid = afterCrash.pids[0];

    // --- reload：仅修改 restartWithWeb 不中断 flaky-job，同时新增 added-job ---
    await manager.reload([
        { 'name': 'flaky-job', 'mode': 'node', 'restartWithWeb': true },
        { 'name': 'added-job' },
    ]);
    await waitFor(() => fs.existsSync(path.join(dir, 'added.txt')), 8_000, 'added-job startup');
    assert.equal(manager.getStatus().find((s) => s.name === 'flaky-job').pids[0], stablePid);

    // --- reload：移除 flaky-job，确认被优雅停止并从托管表删除 ---
    await manager.reload([{ 'name': 'added-job' }]);
    assert.equal(manager.has('flaky-job'), false);
    assert.equal(manager.getStatus().length, 1);
});

test('cluster mode elects a single leader across nodes, hands off on stop, stops on lock loss, and fails closed without KV', async (t) => {
    const { dir } = createTempHost();
    const eventsFile = path.join(dir, 'cluster-events.jsonl');
    const sharedKv = createSharedMockKv();

    writeIndScript(dir, 'cluster-cron', `
        import fs from 'node:fs';
        let timer = null;
        export async function start(ctx) {
            fs.appendFileSync(${JSON.stringify(eventsFile)}, JSON.stringify({
                type: 'start', mode: ctx.mode, pid: process.pid, at: Date.now()
            }) + '\\n');
            timer = setInterval(() => {}, 10_000);
        }
        export async function stop() {
            clearInterval(timer);
            fs.appendFileSync(${JSON.stringify(eventsFile)}, JSON.stringify({
                type: 'stop', pid: process.pid, at: Date.now()
            }) + '\\n');
        }
    `);

    // --- 1. Fail-Closed：无 KV 配置时绝不启动子进程 ---
    const noKvManager = new IndManager([{ 'name': 'cluster-cron', 'mode': 'cluster', 'ttl': 5 }], {
        'runnerPath': RUNNER_PATH,
        'cwd': dir,
        'log': () => {},
        'getLockClient': () => null,
        'standbyPollMs': 150,
    });
    t.after(async () => {
        await noKvManager.stopAll();
    });
    await noKvManager.startAll();
    const noKvStatus = noKvManager.getStatus()[0];
    assert.equal(noKvStatus.state, 'error');
    assert.equal(noKvStatus.leader, false);
    assert.equal(noKvStatus.pids.length, 0);
    assert.equal(readEvents(eventsFile).length, 0);
    await noKvManager.stopAll();

    // --- 2. 双节点并发抢锁：全集群严格只有一个 Leader，另一个 standby 零进程 ---
    const createNode = () => new IndManager([{ 'name': 'cluster-cron', 'mode': 'cluster', 'ttl': 5 }], {
        'runnerPath': RUNNER_PATH,
        'cwd': dir,
        'log': () => {},
        'getLockClient': () => sharedKv.client,
        'renewIntervalMs': 120,
        'standbyPollMs': 100,
    });
    const nodeA = createNode();
    const nodeB = createNode();
    t.after(async () => {
        await nodeA.stopAll();
        await nodeB.stopAll();
        fs.rmSync(dir, { 'recursive': true, 'force': true });
    });

    await Promise.all([nodeA.startAll(), nodeB.startAll()]);
    await waitFor(() => readEvents(eventsFile).filter((e) => e.type === 'start').length === 1, 8_000, 'single cluster leader');

    const statusA1 = nodeA.getStatus()[0];
    const statusB1 = nodeB.getStatus()[0];
    const [leader1, standby1] = statusA1.leader ? [nodeA, nodeB] : [nodeB, nodeA];
    const [leaderStatus1, standbyStatus1] = statusA1.leader ? [statusA1, statusB1] : [statusB1, statusA1];

    assert.equal(leaderStatus1.leader, true);
    assert.equal(leaderStatus1.state, 'running');
    assert.equal(leaderStatus1.pids.length, 1);
    assert.equal(standbyStatus1.leader, false);
    assert.equal(standbyStatus1.state, 'standby');
    assert.equal(standbyStatus1.pids.length, 0);

    // --- 等待至少一次自动续租成功 ---
    await waitFor(() => sharedKv.history.some((h) => h.op === 'renew'), 3_000, 'cluster lock renewal');

    // --- 3. 优雅停机交接：旧 Leader 先彻底停掉子进程，再 unlock，备节点接管 ---
    const firstLeaderPid = leaderStatus1.pids[0];
    await leader1.stopAll();

    await waitFor(() => {
        const st = standby1.getStatus()[0];
        return st.leader && st.pids.length === 1 && readEvents(eventsFile).filter((e) => e.type === 'start').length === 2;
    }, 8_000, 'failover after graceful stop');

    const eventsAfterHandoff = readEvents(eventsFile);
    const firstStop = eventsAfterHandoff.find((e) => e.type === 'stop' && e.pid === firstLeaderPid);
    const secondStart = eventsAfterHandoff.filter((e) => e.type === 'start')[1];
    assert.ok(firstStop, 'old leader child must run stop() before releasing lock');
    assert.ok(secondStart.at >= firstStop.at, 'new leader must start only after old leader stopped');
    assert.notEqual(secondStart.pid, firstLeaderPid);

    // --- 4. 模拟锁过期/失锁：当前 Leader 续租返回 0 后必须立即自停子进程防脑裂 ---
    const secondLeaderPid = standby1.getStatus()[0].pids[0];
    sharedKv.setFail(false);
    // --- 用外部令牌覆盖锁键模拟锁过期被其他节点拿走 ---
    sharedKv.locks.set('kebab:ind:lock:cluster-cron', {
        'token': 'external-owner-token',
        'expiresAt': Date.now() + 60_000,
    });

    await waitFor(() => {
        const st = standby1.getStatus()[0];
        return !st.leader && st.state === 'standby' && st.pids.length === 0;
    }, 8_000, 'split-brain protection on lock loss');

    const stopOnLoss = readEvents(eventsFile).find((e) => e.type === 'stop' && e.pid === secondLeaderPid);
    assert.ok(stopOnLoss, 'leader must stop child when cluster lock is lost');
});

test('cluster mode yields lock to standby node after repeated crashes', async (t) => {
    const { dir } = createTempHost();
    const sharedKv = createSharedMockKv();
    const badHost = createTempHost();
    const goodMarker = path.join(dir, 'healthy-running.txt');

    // --- 故障节点的脚本每次都崩溃 ---
    writeIndScript(badHost.dir, 'failover-job', `
        process.exit(1);
    `);
    // --- 健康节点的脚本正常运行 ---
    writeIndScript(dir, 'failover-job', `
        import fs from 'node:fs';
        fs.writeFileSync(${JSON.stringify(goodMarker)}, String(process.pid));
        setInterval(() => {}, 10_000);
    `);

    const badNode = new IndManager([{ 'name': 'failover-job', 'mode': 'cluster', 'ttl': 5 }], {
        'runnerPath': RUNNER_PATH,
        'cwd': badHost.dir,
        'log': () => {},
        'getLockClient': () => sharedKv.client,
        'renewIntervalMs': 150,
        'standbyPollMs': 120,
        'backoffBaseMs': 40,
        'backoffMaxMs': 80,
    });
    const goodNode = new IndManager([{ 'name': 'failover-job', 'mode': 'cluster', 'ttl': 5 }], {
        'runnerPath': RUNNER_PATH,
        'cwd': dir,
        'log': () => {},
        'getLockClient': () => sharedKv.client,
        'renewIntervalMs': 150,
        'standbyPollMs': 120,
    });
    t.after(async () => {
        await badNode.stopAll();
        await goodNode.stopAll();
        fs.rmSync(badHost.dir, { 'recursive': true, 'force': true });
        fs.rmSync(dir, { 'recursive': true, 'force': true });
    });

    // --- 先让故障节点拿到锁，再启动健康节点热备 ---
    await badNode.startAll();
    await waitFor(() => badNode.getStatus()[0].leader, 5_000, 'badNode initial leader');
    await goodNode.startAll();

    // --- 故障节点连续崩溃 3 次后应自动释放锁，健康节点接管 ---
    await waitFor(() => fs.existsSync(goodMarker) && goodNode.getStatus()[0].leader, 10_000, 'healthy node takeover');
    assert.equal(goodNode.getStatus()[0].pids.length, 1);
});

test('real Kebab master with multi-worker (max=2) starts each ind only once and handles RPC lifecycle', async (t) => {
    const httpPort = await getFreePort();
    const httpsPort = await getFreePort();
    const rpcPort = await getFreePort();
    const secret = 'kebab_ind_integration_secret_32ch';

    const { dir } = createTempHost({
        'httpPort': httpPort,
        'httpsPort': httpsPort,
        'rpcPort': rpcPort,
        'rpcSecret': secret,
        'max': 2,
    });
    const eventsFile = path.join(dir, 'e2e-events.jsonl');

    const makeDemoScript = () => `
        import fs from 'node:fs';
        let timer = null;
        export async function start(ctx) {
            fs.appendFileSync(${JSON.stringify(eventsFile)}, JSON.stringify({
                type: 'start', name: ctx.name, mode: ctx.mode, slot: ctx.slot, pid: process.pid, at: Date.now()
            }) + '\\n');
            timer = setInterval(() => {}, 10_000);
        }
        export async function stop() {
            clearInterval(timer);
            fs.appendFileSync(${JSON.stringify(eventsFile)}, JSON.stringify({
                type: 'stop', pid: process.pid, at: Date.now()
            }) + '\\n');
        }
    `;
    writeIndScript(dir, 'steady-demo', makeDemoScript(), { 'autoStart': true, 'mode': 'node', 'restartWithWeb': false });
    writeIndScript(dir, 'linked-demo', makeDemoScript(), { 'autoStart': true, 'mode': 'node', 'restartWithWeb': true });
    writeIndScript(dir, 'removed-demo', makeDemoScript(), { 'autoStart': true, 'mode': 'node', 'restartWithWeb': false });
    writeIndScript(dir, 'added-demo', makeDemoScript(), { 'autoStart': false, 'mode': 'node', 'restartWithWeb': false });
    writeIndScript(dir, 'standalone-demo', makeDemoScript());

    const master = spawn(process.execPath, [MAIN_PATH], {
        'cwd': dir,
        'stdio': ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    master.stdout.on('data', (chunk) => {
        output += chunk.toString('utf8');
    });
    master.stderr.on('data', (chunk) => {
        output += chunk.toString('utf8');
    });

    t.after(async () => {
        if (master.exitCode === null) {
            try {
                await sendRpc(rpcPort, secret, { 'action': 'stop' });
            }
            catch {
                master.kill('SIGKILL');
            }
            await waitFor(() => master.exitCode !== null, 5_000, 'master cleanup exit').catch(() => {
                master.kill('SIGKILL');
            });
        }
        fs.rmSync(dir, { 'recursive': true, 'force': true });
    });

    // --- 等待 RPC 就绪且初始三个 ind 都已启动 ---
    await waitFor(async () => {
        try {
            const res = await sendRpc(rpcPort, secret, { 'action': 'ind-status' });
            if (res.statusCode !== 200) {
                return false;
            }
            const parsed = JSON.parse(res.body);
            return parsed.result === 1
                && parsed.list.length === 3
                && parsed.list.every((item) => item.state === 'running' && item.pids.length === 1);
        }
        catch {
            return false;
        }
    }, 10_000, `master RPC ind-status ready (output: ${output.slice(-300)})`);

    // --- 等待两个 HTTP worker 也启动，确认 ind 绝不会随 worker 数量翻倍 ---
    await waitFor(() => {
        const events = readEvents(eventsFile).filter((e) => e.type === 'start');
        return events.filter((e) => e.name === 'steady-demo').length === 1
            && events.filter((e) => e.name === 'linked-demo').length === 1
            && events.filter((e) => e.name === 'removed-demo').length === 1;
    }, 5_000, 'exactly one startup per ind');

    const initialStatus = JSON.parse((await sendRpc(rpcPort, secret, { 'action': 'ind-status' })).body).list;
    const steadyPid1 = initialStatus.find((s) => s.name === 'steady-demo').pids[0];
    const linkedPid1 = initialStatus.find((s) => s.name === 'linked-demo').pids[0];
    const removedPid1 = initialStatus.find((s) => s.name === 'removed-demo').pids[0];

    // --- 修改 ind/*/ind.json：移除 removed-demo 的 ind.json，开启 added-demo 的 autoStart，再触发 Web restart ---
    fs.unlinkSync(path.join(dir, 'ind', 'removed-demo', 'ind.json'));
    fs.writeFileSync(path.join(dir, 'ind', 'added-demo', 'ind.json'), JSON.stringify({
        'autoStart': true,
        'mode': 'node',
        'restartWithWeb': false,
    }, null, 2));

    // --- Web restart：移除项停止并清理、新增项自动拉起、steady 不动、linked 恰好重启一次 ---
    const webRestart = await sendRpc(rpcPort, secret, { 'action': 'restart' });
    assert.equal(webRestart.body, 'Done');
    await waitFor(async () => {
        const list = JSON.parse((await sendRpc(rpcPort, secret, { 'action': 'ind-status' })).body).list;
        const linked = list.find((s) => s.name === 'linked-demo');
        const added = list.find((s) => s.name === 'added-demo');
        const removed = list.find((s) => s.name === 'removed-demo');
        return !removed
            && linked?.pids.length === 1 && linked.pids[0] !== linkedPid1
            && added?.pids.length === 1;
    }, 8_000, 'restart reconciles ind additions, removals, and restartWithWeb');

    const afterWebRestart = JSON.parse((await sendRpc(rpcPort, secret, { 'action': 'ind-status' })).body).list;
    assert.equal(afterWebRestart.find((s) => s.name === 'steady-demo').pids[0], steadyPid1);
    await waitFor(() => {
        const events = readEvents(eventsFile);
        return events.some((e) => e.type === 'stop' && e.pid === removedPid1)
            && events.some((e) => e.type === 'start' && e.name === 'added-demo')
            && events.filter((e) => e.type === 'start' && e.name === 'linked-demo').length === 2;
    }, 5_000, 'removed-demo stop, added-demo start, and linked-demo restart events');
    assert.equal(
        readEvents(eventsFile).filter((e) => e.type === 'start' && e.name === 'linked-demo').length,
        2,
        'linked-demo should restart exactly once during web restart'
    );

    // --- 定向 RPC 控制：stop -> start -> restart ---
    assert.equal((await sendRpc(rpcPort, secret, {
        'action': 'ind', 'name': 'steady-demo', 'indAction': 'stop',
    })).body, 'Done');
    const afterStop = JSON.parse((await sendRpc(rpcPort, secret, { 'action': 'ind-status' })).body).list;
    assert.equal(afterStop.find((s) => s.name === 'steady-demo').state, 'stopped');
    assert.equal(afterStop.find((s) => s.name === 'steady-demo').pids.length, 0);

    assert.equal((await sendRpc(rpcPort, secret, {
        'action': 'ind', 'name': 'steady-demo', 'indAction': 'start',
    })).body, 'Done');
    await waitFor(async () => {
        const list = JSON.parse((await sendRpc(rpcPort, secret, { 'action': 'ind-status' })).body).list;
        return list.find((s) => s.name === 'steady-demo').pids.length === 1;
    }, 5_000, 'steady-demo started via RPC');

    // --- 非法名称与不存在的名称被 RPC 明确拒绝 ---
    assert.equal((await sendRpc(rpcPort, secret, {
        'action': 'ind', 'name': '../evil', 'indAction': 'restart',
    })).body, 'Invalid name format');
    assert.equal((await sendRpc(rpcPort, secret, {
        'action': 'ind', 'name': 'missing-ind', 'indAction': 'restart',
    })).body, 'Ind not found');

    // --- 发送 stop 优雅停机，确认 Master 与所有 ind 干净退出 ---
    const stopRes = await sendRpc(rpcPort, secret, { 'action': 'stop' });
    assert.equal(stopRes.body, 'Done');
    await waitFor(() => master.exitCode === 0, 10_000, 'master graceful exit');

    const finalEvents = readEvents(eventsFile);
    const startedPids = new Set(finalEvents.filter((e) => e.type === 'start').map((e) => e.pid));
    const stoppedPids = new Set(finalEvents.filter((e) => e.type === 'stop').map((e) => e.pid));
    for (const pid of startedPids) {
        assert.ok(stoppedPids.has(pid), `ind pid ${pid} must execute stop() on shutdown`);
    }
});
