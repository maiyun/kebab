import * as assert from 'node:assert/strict';
import * as http from 'node:http';
import * as nodeTest from 'node:test';

import * as lNet from '#kebab/lib/net.js';
import * as lNetFormData from '#kebab/lib/net/formdata.js';
import * as lNetRequest from '#kebab/lib/net/request.js';
import * as lNetResponse from '#kebab/lib/net/response.js';
import * as lUndici from '#kebab/lib/undici.js';
import * as lUndiciFormData from '#kebab/lib/undici/formdata.js';
import * as lUndiciRequest from '#kebab/lib/undici/request.js';
import * as lUndiciResponse from '#kebab/lib/undici/response.js';

/**
 * --- 启动临时 HTTP 测试服务 ---
 */
async function listen() {
    const server = http.createServer((req, res) => {
        if (req.url === '/json') {
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ 'ok': true, 'method': req.method }));
            return;
        }
        if (req.url === '/bad-json') {
            res.end('not-json');
            return;
        }
        res.end('hello:' + req.method);
    });
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => {
            server.off('error', reject);
            resolve();
        });
    });
    const address = server.address();
    return {
        server,
        'url': `http://127.0.0.1:${address.port}`,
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

await nodeTest.test('lib/net re-exports undici classes and proxy helpers', () => {
    assert.strictEqual(lNetResponse.Response, lUndiciResponse.Response);
    assert.strictEqual(lNetRequest.Request, lUndiciRequest.Request);
    assert.strictEqual(lNetFormData.FormData, lUndiciFormData.FormData);
    assert.strictEqual(lNet.filterHeaders, lUndici.filterProxyHeaders);
    assert.strictEqual(lNet.mproxy, lUndici.mproxy);
    assert.strictEqual(lNet.rproxy, lUndici.rproxy);
    assert.strictEqual(lNet.mproxyData, lUndici.mproxyData);
    assert.strictEqual('getCa' in lNet, false);
});

await nodeTest.test('lib/net delegates requests to undici and keeps *ResponseJson null semantics', async () => {
    const { server, url } = await listen();
    try {
        const resGet = await lNet.get(url, { 'family': 4, 'log': false });
        assert.ok(resGet instanceof lNetResponse.Response);
        assert.ok(resGet instanceof lUndiciResponse.Response);
        assert.strictEqual((await resGet.getContent())?.toString(), 'hello:GET');

        const resOpen = await lNet.open(url).post().request();
        assert.strictEqual((await resOpen.getContent())?.toString(), 'hello:POST');

        const resFetch = await lNet.fetch(url, { 'family': 4 });
        assert.strictEqual(await resFetch.text(), 'hello:GET');

        const okJson = await lNet.getResponseJson(`${url}/json`, { 'log': false });
        assert.deepStrictEqual(okJson, { 'ok': true, 'method': 'GET' });

        const okPostJson = await lNet.postJsonResponseJson(`${url}/json`, { 'a': 1 }, { 'log': false });
        assert.deepStrictEqual(okPostJson, { 'ok': true, 'method': 'POST' });

        // --- 解析失败按旧版 net 契约返回 null 而非 false ---
        const badJson = await lNet.getResponseJson(`${url}/bad-json`, { 'log': false });
        assert.strictEqual(badJson, null);

        const badPostJson = await lNet.postResponseJson(`${url}/bad-json`, { 'a': 1 }, { 'log': false });
        assert.strictEqual(badPostJson, null);
    }
    finally {
        await close(server);
    }
});
