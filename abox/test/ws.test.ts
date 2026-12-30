import * as assert from 'node:assert/strict';
import * as http from 'node:http';
import * as net from 'node:net';
import * as nodeTest from 'node:test';
import WebSocket from 'ws';

import * as lSocket from '#kebab/lib/socket.js';
import * as lWs from '#kebab/lib/ws.js';
import type * as sCtr from '#kebab/sys/ctr.js';

await nodeTest.test('WebSocket supports upgrade, host mapping, backpressure and transport pause', async () => {
    const server = http.createServer();
    let serverSocket: lWs.Socket | undefined;
    let serverClose: lWs.ISocketCloseInfo | undefined;
    let requestHost = '';

    server.on('upgrade', (request, socket, head) => {
        if (request.url === '/reject') {
            socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
            return;
        }
        requestHost = request.headers.host ?? '';
        serverSocket = lWs.createServer(request, socket as net.Socket, head, {
            'headers': {
                'x-kebab-ws': 'ws',
            },
            'timeout': 5_000,
        });
        serverSocket.on('message', message => {
            switch (message.opcode) {
                case lWs.EOpcode.TEXT: {
                    serverSocket?.writeText(message.data);
                    break;
                }
                case lWs.EOpcode.BINARY: {
                    serverSocket?.writeBinary(message.data);
                    break;
                }
                case lWs.EOpcode.PING: {
                    serverSocket?.pong(message.data);
                    break;
                }
                default: {
                    break;
                }
            }
        }).on('close', info => {
            serverClose = info;
        });
    });

    await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });

    try {
        const address = server.address();
        assert.ok(address && typeof address === 'object');
        const client = await lWs.connect(`ws://kebab.test:${address.port}/test`, {
            'hosts': {
                'kebab.test': '127.0.0.1',
            },
            'timeout': 5,
        });
        assert.ok(client);
        assert.strictEqual(requestHost, `kebab.test:${address.port}`);

        const received: Buffer[] = [];
        let pong = '';
        let drainCount = 0;
        const completed = new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => { reject(new Error('Timed out waiting for WebSocket data.')); }, 10_000);
            client.on('message', message => {
                if (message.opcode === lWs.EOpcode.PONG) {
                    pong = message.data.toString();
                }
                else {
                    received.push(message.data);
                }
                if ((received.length === 2) && (pong === 'heartbeat')) {
                    clearTimeout(timer);
                    resolve();
                }
            }).on('drain', () => {
                ++drainCount;
            }).on('error', reject);
        });

        client.pause();
        const textWritable = client.writeText('hello');
        const large = Buffer.alloc(4 * 1024 * 1024, 0x5a);
        const binaryWritable = client.writeBinary(large);
        const pingWritable = client.ping('heartbeat');
        assert.ok(!textWritable || !binaryWritable || !pingWritable);
        setTimeout(() => { client.resume(); }, 100);

        await completed;
        assert.strictEqual(received[0].toString(), 'hello');
        assert.deepStrictEqual(received[1], large);
        assert.strictEqual(pong, 'heartbeat');
        assert.ok(drainCount >= 1);

        const closeReason = 'temporary server error';
        client.end(1011, closeReason);
        await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => { reject(new Error('Timed out waiting for close.')); }, 5_000);
            client.on('close', info => {
                clearTimeout(timer);
                assert.strictEqual(info.code, 1011);
                assert.strictEqual(info.reason, closeReason);
                resolve();
            });
        });
        assert.strictEqual(serverClose?.code, 1011);
        assert.strictEqual(serverClose.reason, closeReason);

        let upgradeHeader = '';
        const nativeClient = new WebSocket(`ws://127.0.0.1:${address.port}/headers`, {
            'perMessageDeflate': false,
        });
        nativeClient.once('upgrade', response => {
            const value = response.headers['x-kebab-ws'];
            upgradeHeader = Array.isArray(value) ? value[0] ?? '' : value ?? '';
        });
        await new Promise<void>((resolve, reject) => {
            nativeClient.once('open', resolve);
            nativeClient.once('error', reject);
        });
        assert.strictEqual(upgradeHeader, 'ws');
        nativeClient.close(1000);
        await new Promise<void>(resolve => nativeClient.once('close', () => { resolve(); }));

        let connectError: unknown;
        const rejected = await lWs.connect(`ws://127.0.0.1:${address.port}/reject`, {
            'onConnectError': error => {
                connectError = error;
            },
            'timeout': 5,
        });
        assert.strictEqual(rejected, null);
        assert.match(String(connectError), /403 Forbidden/);
    }
    finally {
        serverSocket?.destroy();
        await new Promise<void>(resolve => server.close(() => { resolve(); }));
    }
});

await nodeTest.test('WebSocket pipe forwards explicit reasons without exposing transport errors', async () => {
    const targetServer = http.createServer();
    const proxyServer = http.createServer();
    const expectedReason = 'target temporarily unavailable';
    let targetSocket: lWs.Socket | undefined;
    let proxySocket: lWs.Socket | undefined;
    const proxyTasks: Array<Promise<number>> = [];

    targetServer.on('upgrade', (request, socket, head) => {
        targetSocket = lWs.createServer(request, socket as net.Socket, head);
        if (request.url === '/transport-error') {
            setTimeout(() => targetSocket?.destroy(), 20);
        }
        else {
            setTimeout(() => targetSocket?.end(1011, expectedReason), 20);
        }
    });
    await new Promise<void>((resolve, reject) => {
        targetServer.once('error', reject);
        targetServer.listen(0, '127.0.0.1', resolve);
    });
    const targetAddress = targetServer.address();
    assert.ok(targetAddress && typeof targetAddress === 'object');

    proxyServer.on('upgrade', (request, socket, head) => {
        proxySocket = lWs.createServer(request, socket as net.Socket, head);
        const targetPath = request.url === '/proxy-transport-error' ? 'transport-error' : 'explicit-close';
        const values = {
            '_req': request,
            '_socket': proxySocket,
            '_get': {
                'auth': 'test',
                'url': `ws://127.0.0.1:${targetAddress.port}/${targetPath}`,
            },
        };
        const ctr = {
            getPrototype(name: keyof typeof values): typeof values[keyof typeof values] {
                return values[name];
            },
        } as unknown as sCtr.Ctr;
        proxyTasks.push(lWs.mproxy(ctr, 'test'));
    });
    await new Promise<void>((resolve, reject) => {
        proxyServer.once('error', reject);
        proxyServer.listen(0, '127.0.0.1', resolve);
    });

    try {
        const proxyAddress = proxyServer.address();
        assert.ok(proxyAddress && typeof proxyAddress === 'object');
        const client = await lWs.connect(`ws://127.0.0.1:${proxyAddress.port}/proxy`);
        assert.ok(client);
        const info = await new Promise<lWs.ISocketCloseInfo>((resolve, reject) => {
            const timer = setTimeout(() => { reject(new Error('Timed out waiting for piped close reason.')); }, 5_000);
            client.on('close', closeInfo => {
                clearTimeout(timer);
                resolve(closeInfo);
            });
        });
        assert.strictEqual(info.code, 1011);
        assert.strictEqual(info.reason, expectedReason);

        const transportErrorClient = await lWs.connect(
            `ws://127.0.0.1:${proxyAddress.port}/proxy-transport-error`
        );
        assert.ok(transportErrorClient);
        const transportErrorInfo = await new Promise<lWs.ISocketCloseInfo>((resolve, reject) => {
            const timer = setTimeout(() => { reject(new Error('Timed out waiting for transport error close.')); }, 5_000);
            transportErrorClient.on('close', closeInfo => {
                clearTimeout(timer);
                resolve(closeInfo);
            });
        });
        assert.strictEqual(transportErrorInfo.code, 1011);
        assert.strictEqual(transportErrorInfo.reason, '');
    }
    finally {
        await Promise.all(proxyTasks);
        proxySocket?.destroy();
        targetSocket?.destroy();
        await new Promise<void>(resolve => proxyServer.close(() => { resolve(); }));
        await new Promise<void>(resolve => targetServer.close(() => { resolve(); }));
    }
});

await nodeTest.test('WebSocket rproxy preserves invalid UTF-8 text frame bytes', async () => {
    const targetServer = http.createServer();
    const proxyServer = http.createServer();
    const payload = Buffer.from([0xff, 0x00, 0xfe]);
    const proxyTasks: Array<Promise<boolean>> = [];
    let targetSocket: lWs.Socket | undefined;
    let proxySocket: lWs.Socket | undefined;
    let client: lWs.Socket | null = null;
    let targetMessage: { 'opcode': lWs.EOpcode; 'data': Buffer; } | undefined;

    targetServer.on('upgrade', (request, socket, head) => {
        targetSocket = lWs.createServer(request, socket as net.Socket, head);
        targetSocket.on('message', message => {
            targetMessage = message;
            targetSocket?.writeText(message.data);
        });
    });
    await new Promise<void>((resolve, reject) => {
        targetServer.once('error', reject);
        targetServer.listen(0, '127.0.0.1', resolve);
    });
    const targetAddress = targetServer.address();
    assert.ok(targetAddress && typeof targetAddress === 'object');

    proxyServer.on('upgrade', (request, socket, head) => {
        proxySocket = lWs.createServer(request, socket as net.Socket, head);
        const values = { '_req': request, '_socket': proxySocket };
        const ctr = {
            getPrototype(name: keyof typeof values): typeof values[keyof typeof values] {
                return values[name];
            },
        } as unknown as sCtr.Ctr;
        proxyTasks.push(lWs.rproxy(ctr, `ws://127.0.0.1:${targetAddress.port}/`));
    });
    await new Promise<void>((resolve, reject) => {
        proxyServer.once('error', reject);
        proxyServer.listen(0, '127.0.0.1', resolve);
    });

    try {
        const proxyAddress = proxyServer.address();
        assert.ok(proxyAddress && typeof proxyAddress === 'object');
        const connected = await lWs.connect(`ws://127.0.0.1:${proxyAddress.port}/`);
        assert.ok(connected);
        client = connected;
        const reply = new Promise<{ 'opcode': lWs.EOpcode; 'data': Buffer; }>((resolve, reject) => {
            const timer = setTimeout(() => { reject(new Error('Timed out waiting for proxied text.')); }, 5_000);
            connected.on('message', message => {
                clearTimeout(timer);
                resolve(message);
            }).on('error', reject);
        });
        connected.writeText(payload);
        const message = await reply;
        assert.strictEqual(targetMessage?.opcode, lWs.EOpcode.TEXT);
        assert.deepStrictEqual(targetMessage.data, payload);
        assert.strictEqual(message.opcode, lWs.EOpcode.TEXT);
        assert.deepStrictEqual(message.data, payload);
        connected.end();
    }
    finally {
        client?.destroy();
        proxySocket?.destroy();
        targetSocket?.destroy();
        await Promise.all(proxyTasks);
        await new Promise<void>(resolve => proxyServer.close(() => { resolve(); }));
        await new Promise<void>(resolve => targetServer.close(() => { resolve(); }));
    }
});

await nodeTest.test('WebSocket connect signal and rwebsocket abort pending handshake immediately', async () => {
    const stalledSockets = new Set<net.Socket>();
    let remoteClosed = false;
    let resolveRemoteClosed: (() => void) | null = null;
    const remoteClosedPromise = new Promise<void>(resolve => {
        resolveRemoteClosed = resolve;
    });

    // --- 模拟只接受 TCP 但永不完成 WS 握手的慢远端（resume 确保对端关闭时立即触发 close） ---
    const stalledServer = net.createServer(sock => {
        stalledSockets.add(sock);
        sock.resume();
        sock.on('close', () => {
            stalledSockets.delete(sock);
            remoteClosed = true;
            resolveRemoteClosed?.();
        });
    });
    await new Promise<void>((resolve, reject) => {
        stalledServer.once('error', reject);
        stalledServer.listen(0, '127.0.0.1', resolve);
    });
    const stalledAddr = stalledServer.address();
    assert.ok(stalledAddr && typeof stalledAddr === 'object');

    let proxyServer: net.Server | null = null;
    try {
        // 1. 直接调用 lWs.connect，传入已中止或握手中途触发的 signal 应立刻返回 null
        const preAborted = new AbortController();
        preAborted.abort();
        const preResult = await lWs.connect(`ws://127.0.0.1:${stalledAddr.port}/`, {
            'timeout': 10,
            'signal': preAborted.signal,
        });
        assert.strictEqual(preResult, null);

        const midAbort = new AbortController();
        setTimeout(() => { midAbort.abort(); }, 80);
        const startMs = Date.now();
        const midResult = await lWs.connect(`ws://127.0.0.1:${stalledAddr.port}/`, {
            'timeout': 10,
            'signal': midAbort.signal,
        });
        const elapsedMs = Date.now() - startMs;
        assert.strictEqual(midResult, null);
        assert.ok(elapsedMs < 2_000, `Expected immediate abort, got ${elapsedMs}ms`);

        // 2. rwebsocket 本地 TCP 提前断开时，必须同步中止远端正在进行的 WS 握手
        remoteClosed = false;
        const rwsClosedPromise = new Promise<void>(resolve => {
            resolveRemoteClosed = resolve;
        });
        proxyServer = lSocket.rwebsocket(0, `ws://127.0.0.1:${stalledAddr.port}/`, { 'timeout': 10 });
        await new Promise<void>(resolve => {
            if (proxyServer?.listening) {
                resolve();
            }
            else {
                proxyServer?.once('listening', resolve);
            }
        });
        const proxyAddr = proxyServer.address();
        assert.ok(proxyAddr && typeof proxyAddr === 'object');

        const localClient = net.connect(proxyAddr.port, '127.0.0.1');
        await new Promise<void>((resolve, reject) => {
            localClient.once('connect', resolve);
            localClient.once('error', reject);
        });
        // --- 模拟 PG 客户端先发 SSLRequest 首包再超时断开的场景 ---
        localClient.write(Buffer.from([0x00, 0x00, 0x00, 0x08, 0x04, 0xd2, 0x16, 0x2f]));
        await new Promise<void>(resolve => setTimeout(resolve, 60));
        localClient.end();

        await Promise.race([
            rwsClosedPromise,
            new Promise<void>((_resolve, reject) => setTimeout(() => reject(new Error('Upstream handshake was not aborted.')), 2_000)),
        ]);
        assert.strictEqual(remoteClosed, true);
        void remoteClosedPromise;
    }
    finally {
        for (const sock of stalledSockets) {
            sock.destroy();
        }
        if (proxyServer) {
            await new Promise<void>(resolve => proxyServer?.close(() => { resolve(); }));
        }
        await new Promise<void>(resolve => stalledServer.close(() => { resolve(); }));
    }
});

await nodeTest.test('WebSocket rsocket forwards binary payloads and cleans up target on close', async () => {
    let targetClosed = false;
    let resolveTargetClosed: (() => void) | null = null;
    const targetClosedPromise = new Promise<void>(resolve => {
        resolveTargetClosed = resolve;
    });

    const echoServer = net.createServer(sock => {
        sock.on('data', chunk => {
            sock.write(chunk);
        });
        sock.on('close', () => {
            targetClosed = true;
            resolveTargetClosed?.();
        });
    });
    await new Promise<void>((resolve, reject) => {
        echoServer.once('error', reject);
        echoServer.listen(0, '127.0.0.1', resolve);
    });
    const echoAddr = echoServer.address();
    assert.ok(echoAddr && typeof echoAddr === 'object');

    const wsHttpServer = http.createServer();
    const rsocketTasks: Array<Promise<boolean>> = [];
    wsHttpServer.on('upgrade', (request, socket, head) => {
        const ws = lWs.createServer(request, socket as net.Socket, head);
        const values = { '_socket': ws };
        const ctr = {
            getPrototype(name: keyof typeof values): typeof values[keyof typeof values] {
                return values[name];
            },
        } as unknown as sCtr.Ctr;
        rsocketTasks.push(lWs.rsocket(ctr, '127.0.0.1', echoAddr.port));
    });
    await new Promise<void>((resolve, reject) => {
        wsHttpServer.once('error', reject);
        wsHttpServer.listen(0, '127.0.0.1', resolve);
    });
    const wsAddr = wsHttpServer.address();
    assert.ok(wsAddr && typeof wsAddr === 'object');

    let client: lWs.Socket | null = null;
    try {
        client = await lWs.connect(`ws://127.0.0.1:${wsAddr.port}/`);
        assert.ok(client);
        const payload = Buffer.from('kebab-rsocket-ping');
        const echoed = new Promise<Buffer>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('Timed out waiting for rsocket echo.')), 5_000);
            client?.on('message', msg => {
                if (msg.opcode === lWs.EOpcode.BINARY) {
                    clearTimeout(timer);
                    resolve(msg.data);
                }
            });
        });
        client.writeBinary(payload);
        assert.deepStrictEqual(await echoed, payload);

        client.end(1000, 'done');
        await Promise.race([
            targetClosedPromise,
            new Promise<void>((_resolve, reject) => setTimeout(() => reject(new Error('Target TCP socket did not close.')), 2_000)),
        ]);
        assert.strictEqual(targetClosed, true);
        const results = await Promise.all(rsocketTasks);
        assert.deepStrictEqual(results, [true]);
    }
    finally {
        client?.destroy();
        await new Promise<void>(resolve => wsHttpServer.close(() => { resolve(); }));
        await new Promise<void>(resolve => echoServer.close(() => { resolve(); }));
    }
});
