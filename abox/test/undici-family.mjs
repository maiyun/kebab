import * as assert from 'node:assert/strict';
import * as dns from 'node:dns/promises';
import * as http from 'node:http';
import * as nodeTest from 'node:test';
import * as timers from 'node:timers/promises';

import * as lUndici from '#kebab/lib/undici.js';

/**
 * --- 启动记录来访协议族与客户端端口的临时 HTTP 服务 ---
 * @param host 监听地址
 * @param port 监听端口，0 为随机端口
 */
async function listen(host, port = 0) {
    const records = [];
    const server = http.createServer((req, res) => {
        records.push({
            'family': req.socket.remoteFamily ?? '',
            'port': req.socket.remotePort ?? 0,
        });
        res.setHeader('Keep-Alive', 'timeout=60');
        res.end(req.socket.remoteFamily ?? 'unknown');
    });
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
            server.off('error', reject);
            resolve();
        });
    });
    const address = server.address();
    return {
        server,
        'port': address.port,
        records,
    };
}

/**
 * --- 关闭临时 HTTP 服务 ---
 * @param server HTTP 服务
 */
async function close(server) {
    await new Promise((resolve, reject) => {
        server.close((error) => {
            if (error) {
                reject(error);
                return;
            }
            resolve();
        });
    });
}

/**
 * --- 检查当前环境 localhost 是否同时解析 IPv6 ---
 */
async function hasLocalhostIPv6() {
    try {
        const list = await dns.lookup('localhost', { 'all': true });
        return list.some((item) => item.family === 6);
    }
    catch {
        return false;
    }
}

await nodeTest.test('family: 4 forces IPv4 via get, open().family(4), and fetch', async () => {
    const { server, port, records } = await listen('127.0.0.1');
    const url = `http://localhost:${port}`;
    try {
        const res1 = await lUndici.get(url, { 'family': 4, 'log': false });
        assert.strictEqual((await res1.getContent())?.toString(), 'IPv4');

        const res2 = await lUndici.open(url).family(4).request();
        assert.strictEqual((await res2.getContent())?.toString(), 'IPv4');

        const res3 = await lUndici.fetch(url, { 'family': 4 });
        assert.strictEqual(await res3.text(), 'IPv4');

        assert.strictEqual(records.length, 3);
        for (const item of records) {
            assert.strictEqual(item.family, 'IPv4');
        }
    }
    finally {
        await close(server);
    }
});

await nodeTest.test('family: 6 rejects an IPv4-only listener on localhost when IPv6 is absent or mismatched', async () => {
    const { server, port, records } = await listen('127.0.0.1');
    const url = `http://localhost:${port}`;
    try {
        const resV6 = await lUndici.get(url, { 'family': 6, 'log': false });
        assert.ok(resV6.error, 'expected family: 6 request to IPv4-only listener to fail');
        assert.strictEqual(records.length, 0);
    }
    finally {
        await close(server);
    }
});

await nodeTest.test('family: 4 does not fall back to an IPv6-only listener', async (t) => {
    if (!(await hasLocalhostIPv6())) {
        t.skip('localhost does not resolve to IPv6 in this environment');
        return;
    }
    let srv6;
    try {
        srv6 = await listen('::1');
    }
    catch {
        t.skip('IPv6 loopback ::1 is unavailable in this environment');
        return;
    }
    const url = `http://localhost:${srv6.port}`;
    try {
        const resV4 = await lUndici.get(url, { 'family': 4, 'log': false });
        assert.ok(resV4.error, 'expected family: 4 request to IPv6-only listener to fail');
        assert.strictEqual(srv6.records.length, 0);

        const resV6 = await lUndici.get(url, { 'family': 6, 'log': false });
        assert.strictEqual(resV6.error, null);
        assert.strictEqual((await resV6.getContent())?.toString(), 'IPv6');
        assert.strictEqual(srv6.records.length, 1);
        assert.strictEqual(srv6.records[0].family, 'IPv6');
    }
    finally {
        await close(srv6.server);
    }
});

await nodeTest.test('family: 4 works together with hosts override and fallback lookup', async () => {
    const { server, port, records } = await listen('127.0.0.1');
    try {
        // --- 命中 hosts 映射 ---
        const resOverride = await lUndici.get(`http://ipv4-override.test:${port}`, {
            'hosts': { 'ipv4-override.test': '127.0.0.1' },
            'family': 4,
            'log': false,
        });
        assert.strictEqual(resOverride.error, null);
        assert.strictEqual((await resOverride.getContent())?.toString(), 'IPv4');

        // --- 未命中 hosts 映射，回退到 dns.lookup 且仍遵循 family: 4 ---
        const resFallback = await lUndici.get(`http://localhost:${port}`, {
            'hosts': { 'other.test': '127.0.0.1' },
            'family': 4,
            'log': false,
        });
        assert.strictEqual(resFallback.error, null);
        assert.strictEqual((await resFallback.getContent())?.toString(), 'IPv4');

        assert.strictEqual(records.length, 2);
        assert.strictEqual(records[0].family, 'IPv4');
        assert.strictEqual(records[1].family, 'IPv4');
    }
    finally {
        await close(server);
    }
});

await nodeTest.test('family isolates default agent pools while reusing within the same family', async () => {
    const { server, port, records } = await listen('127.0.0.1');
    const url = `http://127.0.0.1:${port}`;
    try {
        const r1 = await lUndici.get(url, { 'log': false });
        assert.strictEqual((await r1.getContent())?.toString(), 'IPv4');
        await timers.setImmediate();

        const r2 = await lUndici.get(url, { 'family': 4, 'log': false });
        assert.strictEqual((await r2.getContent())?.toString(), 'IPv4');
        await timers.setImmediate();

        const r3 = await lUndici.get(url, { 'family': 4, 'log': false });
        assert.strictEqual((await r3.getContent())?.toString(), 'IPv4');

        assert.strictEqual(records.length, 3);
        assert.notStrictEqual(records[0].port, records[1].port);
        assert.strictEqual(records[1].port, records[2].port);
    }
    finally {
        await close(server);
    }
});

await nodeTest.test('local binds localAddress at Agent top level and errors on unavailable or mismatched IP', async () => {
    const { server, port } = await listen('127.0.0.1');
    const url = `http://127.0.0.1:${port}`;
    try {
        // --- 有效本机 IPv4 + family: 4 正常成功 ---
        const okRes = await lUndici.get(url, {
            'local': '127.0.0.1',
            'family': 4,
            'log': false,
        });
        assert.strictEqual(okRes.error, null);
        assert.strictEqual((await okRes.getContent())?.toString(), 'IPv4');

        // --- 本机不存在的网卡 IP 必须触发绑定失败，而不是被 undici 忽略 ---
        const unavailableRes = await lUndici.get(url, {
            'local': '192.0.2.123',
            'family': 4,
            'log': false,
        });
        assert.ok(unavailableRes.error, 'expected non-local address bind to fail');

        // --- local 为 IPv6 而目标与 family 为 IPv4，必须触发绑定失败 ---
        const mismatchRes = await lUndici.get(url, {
            'local': '::1',
            'family': 4,
            'log': false,
        });
        assert.ok(mismatchRes.error, 'expected IPv6 localAddress with IPv4 target to fail');
    }
    finally {
        await close(server);
    }
});
