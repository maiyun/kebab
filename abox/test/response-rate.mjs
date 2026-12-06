import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import * as http from 'node:http';
import * as http2 from 'node:http2';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { duplexPair } from 'node:stream';
import { test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { parseUrl } from '../../lib/text.js';
import { run } from '../../sys/route.js';

const rate = 128 * 1024;
const payload = 'a'.repeat(rate);
const unicodePayload = '汉'.repeat(Math.floor(rate / 3));
const fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'kebab-response-rate-'));

try {
    const ctrUrl = new URL('../../sys/ctr.js', import.meta.url).href;
    await fs.mkdir(path.join(fixture, 'ctr'));
    await fs.writeFile(path.join(fixture, 'package.json'), '{"type":"module"}');
    await fs.writeFile(path.join(fixture, 'kebab.json'), JSON.stringify({ set: { cacheTtl: 0 }, session: { name: 'sid' }, route: {} }));
    await fs.writeFile(path.join(fixture, 'ctr/middle.js'), `
        import { Ctr } from ${JSON.stringify(ctrUrl)};
        export default class extends Ctr {
            onLoad() { this._responseRate = ${rate}; }
        }
    `);
    const demoPath = path.join(fixture, 'ctr/demo.js');
    await fs.writeFile(demoPath, `
        import { EventEmitter } from 'node:events';
        import { PassThrough, Readable } from 'node:stream';
        import { pipeline } from 'node:stream/promises';
        import { Ctr } from ${JSON.stringify(ctrUrl)};

        const body = 'a'.repeat(${rate});
        const unicodeBody = '汉'.repeat(${unicodePayload.length});
        function pending() {
            const source = new Readable({ read() { this.push(Buffer.alloc(16 * 1024, 'a')); } });
            source.once('close', () => events.emit('source-closed'));
            return source;
        }
        export const events = new EventEmitter();
        export default class extends Ctr {
            buffer() {
                this._cacheTTL = 60;
                return Buffer.from(body);
            }
            combined() { return ['<', Readable.from([body]), Buffer.from('>')]; }
            json() { return { text: unicodeBody }; }
            gzip() {
                this._responseRate = 1024;
                return Readable.from([body]);
            }
            passthrough() {
                this._responseRate = ${rate / 2} + 0.5;
                this._cacheTTL = 60;
                this._httpCode = 202;
                this._res.setHeader('content-type', 'application/octet-stream');
                const output = new PassThrough();
                void pipeline(Readable.from([body.slice(0, body.length / 2)]), output).catch(() => {});
                return output;
            }
            unlimited() {
                this._responseRate = 0;
                return { text: body };
            }
            invalid() {
                this._responseRate = -1;
                return body;
            }
            cancel() { return pending(); }
            cancelPassthrough() {
                const output = new PassThrough();
                void pipeline(pending(), output).catch(() => {});
                return output;
            }
        }
    `);
    const { events } = await import(pathToFileURL(demoPath).href);

    await test('response rate covers HTTP/1 and HTTP/2 controller output', { timeout: 20_000 }, async (t) => {
        for (const protocol of ['http1', 'http2']) {
            await t.test(protocol, { timeout: 10_000 }, async (t) => {
                const connection = connect(protocol);
                t.after(() => connection.close());

                for (const [action, status, expected] of [
                    ['buffer', 200, payload],
                    ['combined', 200, `<${payload}>`],
                    ['passthrough', 202, payload.slice(0, payload.length / 2)],
                ]) {
                    const response = await download(connection, action);
                    assert.equal(response.status, status);
                    assert.equal(response.body.toString(), expected);
                    assert.ok(response.duration >= 550, `${action} transferred in ${response.duration} ms`);
                    if (action === 'buffer' || action === 'passthrough') {
                        assert.equal(response.headers['cache-control'], 'max-age=60');
                        assert.ok(Date.parse(response.headers.expires) > Date.now());
                    }
                }

                const json = await download(connection, 'unlimited');
                assert.equal(JSON.parse(json.body.toString()).text, payload);
                assert.ok(json.duration < 850, `disabled rate transferred in ${json.duration} ms`);

                const limitedJson = await download(connection, 'json');
                assert.equal(JSON.parse(limitedJson.body.toString()).text, unicodePayload);
                assert.ok(limitedJson.duration >= 550, `multibyte JSON transferred in ${limitedJson.duration} ms`);

                const invalidRate = await download(connection, 'invalid');
                assert.equal(invalidRate.body.toString(), payload);
                assert.ok(invalidRate.duration < 850, `invalid rate transferred in ${invalidRate.duration} ms`);

                const zipped = await download(connection, 'gzip', { 'accept-encoding': 'gzip' });
                assert.equal(zipped.headers['content-encoding'], 'gzip');
                assert.equal(gunzipSync(zipped.body).toString(), payload);
                assert.ok(zipped.duration < 2000, `gzip content transferred in ${zipped.duration} ms`);
            });
        }
    });

    await test('a client abort closes returned and passthrough sources', { timeout: 8_000 }, async (t) => {
        for (const [protocol, action] of [
            ['http1', 'cancel'],
            ['http2', 'cancel-passthrough'],
        ]) {
            await t.test(protocol, { timeout: 3_000 }, async (t) => {
                const connection = connect(protocol);
                t.after(() => connection.close());

                const sourceClosed = once(events, 'source-closed', { signal: AbortSignal.timeout(2000) });
                const response = await connection.request(action);
                await once(response.stream, 'data', { signal: AbortSignal.timeout(2000) });
                response.abort();
                await sourceClosed;

                if (protocol === 'http2') {
                    const next = await download(connection, 'unlimited');
                    assert.equal(JSON.parse(next.body.toString()).text, payload);
                }
            });
        }
    });
}
finally {
    await fs.rm(fixture, { recursive: true, force: true });
}

function connect(protocol) {
    const sockets = new Set();
    const listener = (req, res) => {
        const uri = parseUrl(`http://example.test${req.url}`);
        run({ req, res, uri, rootPath: fixture + '/', urlBase: '/', path: req.url.slice(1) }).catch(error => res.destroy(error));
    };
    const server = protocol === 'http2' ? http2.createServer(listener) : http.createServer(listener);
    function openSocket() {
        // Exercise both Node HTTP transports without binding a TCP port.
        const [client, peer] = duplexPair();
        sockets.add(client);
        sockets.add(peer);
        client.once('close', () => peer.destroy());
        for (const socket of [client, peer]) socket.once('close', () => sockets.delete(socket));
        server.emit('connection', peer);
        return client;
    }
    const session = protocol === 'http2' ? http2.connect('http://example.test', { createConnection: openSocket }) : null;
    return {
        request(action, headers = {}) {
            return new Promise((resolve, reject) => {
                const route = `/demo/${action}`;
                if (session) {
                    const req = session.request({ ':path': route, ...headers });
                    req.once('error', reject);
                    req.once('response', (headers) => resolve({
                        stream: req, status: headers[':status'], headers, abort: () => req.close(http2.constants.NGHTTP2_CANCEL),
                    }));
                    req.end();
                    return;
                }
                const req = http.get({ path: route, hostname: 'example.test', headers, createConnection: openSocket }, (res) => {
                    resolve({ stream: res, status: res.statusCode, headers: res.headers, abort: () => res.destroy() });
                });
                req.once('error', reject);
            });
        },
        close() {
            session?.destroy();
            for (const socket of sockets) socket.destroy();
        },
    };
}

async function download(connection, action, headers) {
    const started = performance.now();
    const response = await connection.request(action, headers);
    const chunks = [];
    for await (const chunk of response.stream) chunks.push(chunk);
    return { status: response.status, headers: response.headers, body: Buffer.concat(chunks), duration: performance.now() - started };
}
