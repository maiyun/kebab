import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import ts from '../../node_modules/typescript/lib/typescript.js';
import * as core from '../../lib/core.js';
import * as logWriter from '../../lib/core/log.js';
import * as frameworkFs from '../../lib/fs.js';
import * as text from '../../lib/text.js';
import * as route from '../../sys/route.js';

async function declarations(file, names) {
    const src = ts.createSourceFile(file, await fs.readFile(new URL(`../../${file}`, import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
    return names.map(name => {
        const node = src.statements.find(item => ts.isFunctionDeclaration(item) && item.name?.text === name);
        assert.ok(node, `Missing ${name}`);
        return node.getText(src).replace(/^export /, '');
    }).join('\n');
}

test('buffered log writer aggregates lines, flushes on demand, and recovers after directory removal', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'kebab-log-buf-'));
    try {
        logWriter.resetCache();
        const dir = path.join(root, 'site-visit/2026/12/08/') ;
        const filePath = path.join(dir, '10.jsonl');
        logWriter.enqueue(dir, filePath, '{"a":1}\n', false);
        logWriter.enqueue(dir, filePath, '{"a":2}\n', false);
        await logWriter.flush();
        const first = await fs.readFile(filePath, 'utf8');
        assert.equal(first, '{"a":1}\n{"a":2}\n');

        // --- 模拟外部删除目录后继续写入，应自动失效缓存并重建目录 ---
        await fs.rm(dir, { recursive: true, force: true });
        logWriter.enqueue(dir, filePath, '{"a":3}\n', false);
        await logWriter.flush();
        const second = await fs.readFile(filePath, 'utf8');
        assert.equal(second, '{"a":3}\n');
    }
    finally {
        logWriter.resetCache();
        await fs.rm(root, { recursive: true, force: true });
    }
});

test('request timing logs -visit with status/costMs, triggers -slow, supports _slowMs override and rproxy', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'kebab-perf-route-'));
    const rootPath = `${root}/`;
    const ctrUrl = new URL('../../sys/ctr.js', import.meta.url).href;
    const proxyUrl = new URL('../../lib/undici.js', import.meta.url).href;
    let upstream;
    let front;
    try {
        upstream = http.createServer(async (_req, res) => {
            await new Promise(r => setTimeout(r, 45));
            res.writeHead(201);
            res.end('upstream-ok');
        });
        upstream.listen(0, '127.0.0.1');
        await once(upstream, 'listening');
        const upstreamPort = upstream.address().port;

        await fs.mkdir(path.join(root, 'ctr'));
        await fs.writeFile(path.join(root, 'package.json'), '{"type":"module"}');
        await fs.writeFile(path.join(root, 'kebab.json'), JSON.stringify({ set: { cacheTtl: 0 }, route: { '@': 'main' } }));
        await fs.writeFile(path.join(root, 'ctr/middle.js'), `
            import { Ctr } from ${JSON.stringify(ctrUrl)};
            import { rproxy } from ${JSON.stringify(proxyUrl)};
            export default class extends Ctr {
                async onReqStart() {
                    if (this._config.const.path === 'proxy-slow') {
                        await rproxy(this, { 'proxy-slow': 'http://127.0.0.1:${upstreamPort}/' });
                        return -1;
                    }
                    if (this._config.const.path === 'proxy-relaxed') {
                        this._slowMs = 500;
                        await rproxy(this, { 'proxy-relaxed': 'http://127.0.0.1:${upstreamPort}/' });
                        return -1;
                    }
                    return 1;
                }
            }
        `);
        await fs.writeFile(path.join(root, 'ctr/main.js'), `
            import { Ctr } from ${JSON.stringify(ctrUrl)};
            export default class extends Ctr {
                async slow() {
                    await new Promise(r => setTimeout(r, 45));
                    return 'slow-ok';
                }
                async relaxed() {
                    this._slowMs = 500;
                    await new Promise(r => setTimeout(r, 45));
                    return 'relaxed-ok';
                }
                async disabled() {
                    this._slowMs = 0;
                    await new Promise(r => setTimeout(r, 45));
                    return 'disabled-ok';
                }
                async withAsync() {
                    this._asyncTask(async () => {
                        await new Promise(r => setTimeout(r, 60));
                    });
                    return 'fast-ok';
                }
            }
        `);

        const logs = [];
        const handler = new Function(
            'lText', 'lCore', 'sCtr', 'getVhostByHostname', 'lFs', 'sRoute', 'kebab', 'http', 'stopping', 'isExamplePath', 'rejectExample',
            `${await declarations('sys/child.js', ['requestHandler'])}\nreturn requestHandler;`
        )(
            text,
            { globalConfig: { slowRequestMs: 30 }, log(...args) { logs.push(args); }, writeHead(res, status) { res.writeHead(status); } },
            {},
            async host => host === 'example.test' ? { real: rootPath } : null,
            frameworkFs,
            { async run(data) { clearTimeout(data.timer.timer); return route.run(data); } },
            { VER: 'test' },
            http,
            false,
            async () => false,
            () => { throw new Error('Unexpected rejection'); }
        );

        front = http.createServer((req, res) => { handler(req, res, false).catch(error => res.destroy(error)); });
        front.listen(0, '127.0.0.1');
        await once(front, 'listening');

        async function req(pathname) {
            logs.length = 0;
            const r = http.request({
                host: '127.0.0.1',
                port: front.address().port,
                path: pathname,
                method: 'GET',
                headers: { host: 'example.test', 'accept-encoding': 'identity' },
            });
            r.end();
            const [res] = await once(r, 'response');
            const chunks = [];
            for await (const chunk of res) chunks.push(chunk);
            // --- 等待服务端 finally 完成（包含 _asyncTask 场景） ---
            for (let i = 0; i < 40 && logs.length === 0; ++i) {
                await new Promise(resolve => setTimeout(resolve, 10));
            }
            return { status: res.statusCode, body: Buffer.concat(chunks).toString(), logs: [...logs] };
        }

        // --- 1. 超过全局阈值（30ms）的普通接口：记录 -visit 和 -slow ---
        const slowRes = await req('/main/slow');
        assert.equal(slowRes.status, 200);
        assert.equal(slowRes.logs.length, 2);
        assert.equal(slowRes.logs[0][2], '-visit');
        assert.equal(slowRes.logs[0][0].status, 200);
        assert.equal(slowRes.logs[0][0].method, 'GET');
        assert.ok(slowRes.logs[0][0].costMs >= 30);
        assert.equal(slowRes.logs[1][2], '-slow');
        assert.match(slowRes.logs[1][1], /^\[SLOW\] GET 200 .* \(limit:30ms\)/);

        // --- 2. 接口单独放宽 _slowMs = 500：只记录 -visit，不记录 -slow ---
        const relaxedRes = await req('/main/relaxed');
        assert.equal(relaxedRes.logs.length, 1);
        assert.equal(relaxedRes.logs[0][2], '-visit');

        // --- 3. 接口关闭慢日志 _slowMs = 0：只记录 -visit，不记录 -slow ---
        const disabledRes = await req('/main/disabled');
        assert.equal(disabledRes.logs.length, 1);
        assert.equal(disabledRes.logs[0][2], '-visit');

        // --- 4. _asyncTask 后台耗时不计入客户端 costMs，不误报慢接口 ---
        const asyncRes = await req('/main/with-async');
        assert.equal(asyncRes.logs.length, 1);
        assert.equal(asyncRes.logs[0][2], '-visit');
        assert.ok(asyncRes.logs[0][0].costMs < 30, `costMs=${asyncRes.logs[0][0].costMs}`);
        assert.ok((asyncRes.logs[0][0].asyncMs ?? 0) >= 40, `asyncMs=${asyncRes.logs[0][0].asyncMs}`);

        // --- 5. rproxy 超阈值：记录 rproxy=true 且触发 -slow ---
        const proxySlow = await req('/proxy-slow');
        assert.equal(proxySlow.status, 201);
        assert.equal(proxySlow.logs.length, 2);
        assert.equal(proxySlow.logs[0][0].rproxy, true);
        assert.equal(proxySlow.logs[0][0].status, 201);
        assert.equal(proxySlow.logs[1][2], '-slow');
        assert.match(proxySlow.logs[1][1], /\[rproxy\]/);

        // --- 6. rproxy 配合 _slowMs 放宽：只记录 -visit（含 rproxy=true），不报 -slow ---
        const proxyRelaxed = await req('/proxy-relaxed');
        assert.equal(proxyRelaxed.status, 201);
        assert.equal(proxyRelaxed.logs.length, 1);
        assert.equal(proxyRelaxed.logs[0][2], '-visit');
        assert.equal(proxyRelaxed.logs[0][0].rproxy, true);
    }
    finally {
        if (front?.listening) await new Promise(resolve => front.close(resolve));
        if (upstream?.listening) await new Promise(resolve => upstream.close(resolve));
        route.clearKebabConfigs();
        await fs.rm(root, { recursive: true, force: true });
    }
});

test('lCore.log writes optional perf fields in jsonl and flushes via flushLog', async () => {
    const prevFormat = core.globalConfig.logFormat;
    try {
        core.globalConfig.logFormat = 'jsonl';
        core.log({
            hostname: 'perf-unit.test',
            urlFull: 'http://perf-unit.test',
            path: '/ping',
            method: 'POST',
            status: 200,
            costMs: 12.5,
            rproxy: true,
        }, 'ok', '-visit');
        await core.flushLog();
        // --- 清理本次产生的测试日志目录 ---
        const logDir = path.resolve(new URL('../../../log/perf-unit.test-visit', import.meta.url).pathname);
        await fs.rm(logDir, { recursive: true, force: true });
    }
    finally {
        core.globalConfig.logFormat = prevFormat;
    }
});
