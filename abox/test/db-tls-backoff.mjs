import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import tls from 'node:tls';

import * as lDb from '#kebab/lib/db.js';

/** 生成供本地测试使用的自签证书（包含 localhost 与 127.0.0.1 SAN） */
async function createSelfSignedCert() {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kebab-db-tls-'));
    const keyPath = path.join(dir, 'server.key');
    const certPath = path.join(dir, 'server.crt');
    try {
        execFileSync('openssl', [
            'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
            '-keyout', keyPath,
            '-out', certPath,
            '-days', '2',
            '-subj', '/CN=localhost',
            '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
        ], { 'stdio': 'ignore' });
        const [key, cert] = await Promise.all([
            fs.readFile(keyPath, 'utf8'),
            fs.readFile(certPath, 'utf8'),
        ]);
        return { 'key': key, 'cert': cert };
    }
    finally {
        await fs.rm(dir, { 'recursive': true, 'force': true });
    }
}

/** 构造 MySQL 协议包（3 字节小端长度 + 1 字节序号 + payload） */
function buildMysqlPacket(seq, payload) {
    const header = Buffer.alloc(4);
    header[0] = payload.length & 0xff;
    header[1] = (payload.length >> 8) & 0xff;
    header[2] = (payload.length >> 16) & 0xff;
    header[3] = seq & 0xff;
    return Buffer.concat([header, payload]);
}

/** 构造 MySQL Initial Handshake v10 报文 */
function buildMysqlHandshake(supportSsl) {
    const capLow = 0x0001 | 0x0008 | 0x0200 | 0x8000 | (supportSsl ? 0x0800 : 0);
    const capHigh = 0x0008;
    const version = Buffer.from('8.0.46-kebab-test\0', 'ascii');
    const connId = Buffer.alloc(4);
    connId.writeUInt32LE(1, 0);
    const scramble1 = Buffer.from('12345678', 'ascii');
    const filler = Buffer.from([0x00]);
    const capLowBuf = Buffer.alloc(2);
    capLowBuf.writeUInt16LE(capLow, 0);
    const charset = Buffer.from([45]);
    const status = Buffer.alloc(2);
    status.writeUInt16LE(2, 0);
    const capHighBuf = Buffer.alloc(2);
    capHighBuf.writeUInt16LE(capHigh, 0);
    const authLen = Buffer.from([21]);
    const reserved = Buffer.alloc(10);
    const scramble2 = Buffer.from('123456789012\0', 'ascii');
    const plugin = Buffer.from('mysql_native_password\0', 'ascii');
    return buildMysqlPacket(0, Buffer.concat([
        Buffer.from([10]),
        version,
        connId,
        scramble1,
        filler,
        capLowBuf,
        charset,
        status,
        capHighBuf,
        authLen,
        reserved,
        scramble2,
        plugin,
    ]));
}

/** 构造 MySQL OK 报文 */
function buildMysqlOk(seq) {
    return buildMysqlPacket(seq, Buffer.from([0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00]));
}

/** 构造 MySQL ERR 报文 */
function buildMysqlErr(seq, errno, sqlState, message) {
    const codeBuf = Buffer.alloc(2);
    codeBuf.writeUInt16LE(errno, 0);
    return buildMysqlPacket(seq, Buffer.concat([
        Buffer.from([0xff]),
        codeBuf,
        Buffer.from('#' + sqlState + message, 'utf8'),
    ]));
}

/** 启动模拟 MySQL 协议服务端，支持动态切换 SSL 支持、强制加密与握手报错 */
async function startMockMysqlServer(certPair, state) {
    const sockets = new Set();
    const stats = {
        'tcpConnections': 0,
        'tlsUpgrades': 0,
        'plainHandshakes': 0,
    };

    const server = net.createServer((rawSocket) => {
        sockets.add(rawSocket);
        rawSocket.on('close', () => sockets.delete(rawSocket));
        ++stats.tcpConnections;

        if (state.blockHost) {
            rawSocket.write(buildMysqlErr(0, 1129, 'HY000', "Host '127.0.0.1' is blocked because of many connection errors"));
            rawSocket.end();
            return;
        }

        rawSocket.write(buildMysqlHandshake(state.supportSsl));

        const attachHandler = (stream, isTls, initialSeq) => {
            let buf = Buffer.alloc(0);
            let authed = false;
            const onData = (chunk) => {
                buf = Buffer.concat([buf, chunk]);
                while (buf.length >= 4) {
                    const len = buf[0] | (buf[1] << 8) | (buf[2] << 16);
                    if (buf.length < 4 + len) {
                        break;
                    }
                    const seq = buf[3];
                    const payload = buf.subarray(4, 4 + len);
                    buf = buf.subarray(4 + len);

                    if (!authed) {
                        const flags = payload.length >= 4 ? payload.readUInt32LE(0) : 0;
                        // SSLRequest 固定 32 字节且带 CLIENT_SSL(0x0800)；紧随其后的 TLS ClientHello 若已粘包需 unshift 回 socket
                        if (!isTls && payload.length === 32 && (flags & 0x0800) !== 0) {
                            stream.removeListener('data', onData);
                            stream.pause();
                            if (buf.length > 0) {
                                stream.unshift(buf);
                                buf = Buffer.alloc(0);
                            }
                            ++stats.tlsUpgrades;
                            const tlsSocket = new tls.TLSSocket(stream, {
                                'isServer': true,
                                'key': certPair.key,
                                'cert': certPair.cert,
                            });
                            sockets.add(tlsSocket);
                            tlsSocket.on('error', () => {
                                tlsSocket.destroy();
                            });
                            tlsSocket.on('close', () => sockets.delete(tlsSocket));
                            attachHandler(tlsSocket, true, seq + 1);
                            return;
                        }
                        if (!isTls) {
                            ++stats.plainHandshakes;
                        }
                        if (state.requireSsl && !isTls) {
                            stream.write(buildMysqlErr(seq + 1, 3159, 'HY000', 'Connections using insecure transport are prohibited while --require_secure_transport=ON.'));
                            stream.end();
                            return;
                        }
                        authed = true;
                        stream.write(buildMysqlOk(seq + 1));
                        continue;
                    }

                    const cmd = payload[0];
                    if (cmd === 0x01) {
                        stream.end();
                        return;
                    }
                    if (cmd === 0x03) {
                        stream.write(buildMysqlOk(seq + 1));
                    }
                }
            };
            void initialSeq;
            stream.on('data', onData);
        };

        attachHandler(rawSocket, false, 1);
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    return {
        'port': addr.port,
        'stats': stats,
        async close() {
            for (const s of sockets) {
                s.destroy();
            }
            await new Promise((resolve) => server.close(resolve));
        },
    };
}

/** 构造 PGSQL 协议报文（1 字节类型 + 4 字节大端长度含自身 + payload） */
function buildPgMessage(typeChar, payload) {
    const buf = Buffer.alloc(5 + payload.length);
    buf[0] = typeChar.charCodeAt(0);
    buf.writeInt32BE(4 + payload.length, 1);
    payload.copy(buf, 5);
    return buf;
}

/** 构造 PGSQL ErrorResponse 报文 */
function buildPgError(message) {
    return buildPgMessage('E', Buffer.concat([
        Buffer.from('SFATAL\0', 'utf8'),
        Buffer.from('C28000\0', 'utf8'),
        Buffer.from('M' + message + '\0', 'utf8'),
        Buffer.from([0x00]),
    ]));
}

/** 构造 PGSQL AuthenticationOk + ReadyForQuery 报文 */
function buildPgAuthOk() {
    const authOk = buildPgMessage('R', Buffer.from([0, 0, 0, 0]));
    const ready = buildPgMessage('Z', Buffer.from('I', 'ascii'));
    return Buffer.concat([authOk, ready]);
}

/** 构造 PGSQL SELECT 1 最小结果报文 */
function buildPgSelectOk() {
    const complete = buildPgMessage('C', Buffer.from('SELECT 0\0', 'ascii'));
    const ready = buildPgMessage('Z', Buffer.from('I', 'ascii'));
    return Buffer.concat([complete, ready]);
}

/** 启动模拟 PostgreSQL 协议服务端，支持动态切换 SSL 支持、强制加密与认证失败 */
async function startMockPgServer(certPair, state) {
    const sockets = new Set();
    const stats = {
        'tcpConnections': 0,
        'tlsUpgrades': 0,
        'sslRejected': 0,
        'plainStartups': 0,
    };

    const server = net.createServer((rawSocket) => {
        sockets.add(rawSocket);
        rawSocket.on('close', () => sockets.delete(rawSocket));
        ++stats.tcpConnections;

        const attachHandler = (stream, isTls) => {
            let buf = Buffer.alloc(0);
            let started = false;
            const onData = (chunk) => {
                buf = Buffer.concat([buf, chunk]);
                while (buf.length > 0) {
                    if (!started) {
                        if (buf.length < 8) {
                            break;
                        }
                        const len = buf.readInt32BE(0);
                        if (buf.length < len) {
                            break;
                        }
                        const code = buf.readInt32BE(4);
                        const packet = buf.subarray(0, len);
                        buf = buf.subarray(len);
                        // SSLRequest: length=8, code=80877103
                        if (!isTls && len === 8 && code === 80877103) {
                            if (!state.supportSsl) {
                                ++stats.sslRejected;
                                stream.write(Buffer.from('N', 'ascii'));
                                continue;
                            }
                            stream.removeListener('data', onData);
                            ++stats.tlsUpgrades;
                            stream.write(Buffer.from('S', 'ascii'));
                            const tlsSocket = new tls.TLSSocket(stream, {
                                'isServer': true,
                                'key': certPair.key,
                                'cert': certPair.cert,
                            });
                            sockets.add(tlsSocket);
                            tlsSocket.on('error', () => {
                                tlsSocket.destroy();
                            });
                            tlsSocket.on('close', () => sockets.delete(tlsSocket));
                            attachHandler(tlsSocket, true);
                            return;
                        }
                        void packet;
                        if (!isTls) {
                            ++stats.plainStartups;
                        }
                        if (state.failAuth) {
                            stream.write(buildPgError('password authentication failed for user'));
                            stream.end();
                            return;
                        }
                        if (state.requireSsl && !isTls) {
                            stream.write(buildPgError('no pg_hba.conf entry for host "127.0.0.1", no encryption'));
                            stream.end();
                            return;
                        }
                        started = true;
                        stream.write(buildPgAuthOk());
                        continue;
                    }

                    if (buf.length < 5) {
                        break;
                    }
                    const type = String.fromCharCode(buf[0]);
                    const len = buf.readInt32BE(1);
                    if (buf.length < 1 + len) {
                        break;
                    }
                    buf = buf.subarray(1 + len);
                    if (type === 'X') {
                        stream.end();
                        return;
                    }
                    if (type === 'Q') {
                        stream.write(buildPgSelectOk());
                    }
                }
            };
            stream.on('data', onData);
        };

        attachHandler(rawSocket, false);
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    return {
        'port': addr.port,
        'stats': stats,
        async close() {
            for (const s of sockets) {
                s.destroy();
            }
            await new Promise((resolve) => server.close(resolve));
        },
    };
}

const certPair = await createSelfSignedCert();

test('MySQL unified TLS modes: default PREFERRED (with fallback & upgrade), tls:true strict CA, tls:{ca}, tls:false', async () => {
    const state = { 'supportSsl': true, 'requireSsl': false, 'blockHost': false };
    const srv = await startMockMysqlServer(certPair, state);
    try {
        // 1. 默认省略 tls：服务端支持自签 TLS 时自动走加密连接
        const poolAuto = lDb.get({
            'host': '127.0.0.1',
            'port': srv.port,
            'name': 'db_auto',
            'user': 'u1',
            'pwd': 'p1',
        }, { 'service': lDb.ESERVICE.MYSQL });
        const r1 = await poolAuto.query('SELECT 1');
        assert.equal(r1.result, 1);
        assert.equal(srv.stats.tlsUpgrades, 1);
        assert.equal(srv.stats.plainHandshakes, 0);

        // 2. 显式 tls: true：对自签证书严格校验并拒绝（绝不降级成 rejectUnauthorized:false）
        const poolStrict = lDb.get({
            'host': '127.0.0.1',
            'port': srv.port,
            'name': 'db_strict',
            'user': 'u2',
            'pwd': 'p2',
            'tls': true,
        }, { 'service': lDb.ESERVICE.MYSQL });
        const rStrict = await poolStrict.query('SELECT 1');
        assert.equal(rStrict.result, -500);

        // 3. 显式 tls: { ca, servername }：提供受信任 CA 时严格校验通过，且不污染调用方对象
        const caOpt = { 'ca': certPair.cert, 'servername': 'localhost' };
        const poolCa = lDb.get({
            'host': '127.0.0.1',
            'port': srv.port,
            'name': 'db_ca',
            'user': 'u3',
            'pwd': 'p3',
            'tls': caOpt,
        }, { 'service': lDb.ESERVICE.MYSQL });
        const rCa = await poolCa.query('SELECT 1');
        assert.equal(rCa.result, 1);
        assert.equal(Object.hasOwn(caOpt, 'rejectUnauthorized'), false);

        // 4. 显式 tls: false：走明文连接，且不复用同机已有 TLS 连接
        const poolPlain = lDb.get({
            'host': '127.0.0.1',
            'port': srv.port,
            'name': 'db_auto',
            'user': 'u1',
            'pwd': 'p1',
            'tls': false,
        }, { 'service': lDb.ESERVICE.MYSQL });
        const rPlain = await poolPlain.query('SELECT 1');
        assert.equal(rPlain.result, 1);
        assert.equal(srv.stats.plainHandshakes, 1);
    }
    finally {
        await srv.close();
    }

    // 5. 服务端不支持 SSL：默认 PREFERRED 自动无缝回退明文，后续复用回退缓存；服务端后续开启 requireSsl 时自动切回 TLS
    const fallbackState = { 'supportSsl': false, 'requireSsl': false, 'blockHost': false };
    const srvNoSsl = await startMockMysqlServer(certPair, fallbackState);
    try {
        const poolFallback = lDb.get({
            'host': '127.0.0.1',
            'port': srvNoSsl.port,
            'name': 'db_fb1',
            'user': 'u1',
            'pwd': 'p1',
        }, { 'service': lDb.ESERVICE.MYSQL });
        const rFb1 = await poolFallback.query('SELECT 1');
        assert.equal(rFb1.result, 1);
        assert.equal(srvNoSsl.stats.tlsUpgrades, 0);
        assert.equal(srvNoSsl.stats.plainHandshakes, 1);

        // 显式 tls: true 连不支持 SSL 的库必须失败（绝不静默降级明文）
        const poolMustTls = lDb.get({
            'host': '127.0.0.1',
            'port': srvNoSsl.port,
            'name': 'db_must_tls',
            'user': 'u_tls',
            'pwd': 'p',
            'tls': true,
        }, { 'service': lDb.ESERVICE.MYSQL });
        const rMustTls = await poolMustTls.query('SELECT 1');
        assert.equal(rMustTls.result, -500);
        assert.equal(srvNoSsl.stats.plainHandshakes, 1);

        // 模拟服务端后续启用了 SSL 且强制加密：命中明文回退缓存的新目标自动切回 TLS 恢复
        fallbackState.supportSsl = true;
        fallbackState.requireSsl = true;
        const poolUpgraded = lDb.get({
            'host': '127.0.0.1',
            'port': srvNoSsl.port,
            'name': 'db_fb2',
            'user': 'u2',
            'pwd': 'p2',
        }, { 'service': lDb.ESERVICE.MYSQL });
        const rUp = await poolUpgraded.query('SELECT 1');
        assert.equal(rUp.result, 1);
        assert.equal(srvNoSsl.stats.tlsUpgrades, 1);
    }
    finally {
        await srvNoSsl.close();
    }
});

test('PGSQL unified TLS modes match MySQL: default PREFERRED (with fallback & upgrade), tls:true strict CA, tls:{ca}, tls:false', async () => {
    const state = { 'supportSsl': true, 'requireSsl': false, 'failAuth': false };
    const srv = await startMockPgServer(certPair, state);
    try {
        // 1. 默认省略 tls：服务端支持自签 TLS 时自动走加密连接
        const poolAuto = lDb.get({
            'host': '127.0.0.1',
            'port': srv.port,
            'name': 'pg_auto',
            'user': 'u1',
            'pwd': 'p1',
        }, { 'service': lDb.ESERVICE.PGSQL });
        const r1 = await poolAuto.query('SELECT 1');
        assert.equal(r1.result, 1);
        assert.equal(srv.stats.tlsUpgrades, 1);
        assert.equal(srv.stats.plainStartups, 0);

        // 2. 显式 tls: true：对自签证书严格校验并拒绝
        const poolStrict = lDb.get({
            'host': '127.0.0.1',
            'port': srv.port,
            'name': 'pg_strict',
            'user': 'u2',
            'pwd': 'p2',
            'tls': true,
        }, { 'service': lDb.ESERVICE.PGSQL });
        const rStrict = await poolStrict.query('SELECT 1');
        assert.equal(rStrict.result, -500);

        // 3. 显式 tls: { ca, servername }：受信任 CA 严格校验通过
        const poolCa = lDb.get({
            'host': '127.0.0.1',
            'port': srv.port,
            'name': 'pg_ca',
            'user': 'u3',
            'pwd': 'p3',
            'tls': { 'ca': certPair.cert, 'servername': 'localhost' },
        }, { 'service': lDb.ESERVICE.PGSQL });
        const rCa = await poolCa.query('SELECT 1');
        assert.equal(rCa.result, 1);

        // 4. 显式 tls: false：明文直连，不复用已有 TLS 连接
        const poolPlain = lDb.get({
            'host': '127.0.0.1',
            'port': srv.port,
            'name': 'pg_auto',
            'user': 'u1',
            'pwd': 'p1',
            'tls': false,
        }, { 'service': lDb.ESERVICE.PGSQL });
        const rPlain = await poolPlain.query('SELECT 1');
        assert.equal(rPlain.result, 1);
        assert.equal(srv.stats.plainStartups, 1);
    }
    finally {
        await srv.close();
    }

    // 5. 服务端不支持 SSL：默认 PREFERRED 自动回退明文；显式 tls: true 拒绝降级；服务端热开启加密后自动切回 TLS
    const fallbackState = { 'supportSsl': false, 'requireSsl': false, 'failAuth': false };
    const srvNoSsl = await startMockPgServer(certPair, fallbackState);
    try {
        const poolFallback = lDb.get({
            'host': '127.0.0.1',
            'port': srvNoSsl.port,
            'name': 'pg_fb1',
            'user': 'u1',
            'pwd': 'p1',
        }, { 'service': lDb.ESERVICE.PGSQL });
        const rFb = await poolFallback.query('SELECT 1');
        assert.equal(rFb.result, 1);
        assert.equal(srvNoSsl.stats.sslRejected, 1);
        assert.equal(srvNoSsl.stats.plainStartups, 1);

        // 显式 tls: true 必须失败
        const poolMustTls = lDb.get({
            'host': '127.0.0.1',
            'port': srvNoSsl.port,
            'name': 'pg_must_tls',
            'user': 'u_tls',
            'pwd': 'p',
            'tls': true,
        }, { 'service': lDb.ESERVICE.PGSQL });
        const rMustTls = await poolMustTls.query('SELECT 1');
        assert.equal(rMustTls.result, -500);
        assert.equal(srvNoSsl.stats.plainStartups, 1);

        // 服务端开启强制 SSL 后自动切回 TLS 恢复
        fallbackState.supportSsl = true;
        fallbackState.requireSsl = true;
        const poolUpgraded = lDb.get({
            'host': '127.0.0.1',
            'port': srvNoSsl.port,
            'name': 'pg_fb2',
            'user': 'u2',
            'pwd': 'p2',
        }, { 'service': lDb.ESERVICE.PGSQL });
        const rUp = await poolUpgraded.query('SELECT 1');
        assert.equal(rUp.result, 1);
        assert.equal(srvNoSsl.stats.tlsUpgrades, 1);
    }
    finally {
        await srvNoSsl.close();
    }
});

test('Connect backoff stops storming MySQL and PGSQL during failures and recovers automatically after cooldown', async () => {
    // MySQL 被阻断后进入 2s 退避冷却，冷却期内不再向服务端发 TCP 连接；2s 后服务端恢复即放行单次探测并清零
    const mysqlState = { 'supportSsl': true, 'requireSsl': false, 'blockHost': true };
    const mysqlSrv = await startMockMysqlServer(certPair, mysqlState);
    try {
        const pool = lDb.get({
            'host': '127.0.0.1',
            'port': mysqlSrv.port,
            'name': 'db_backoff',
            'user': 'ub',
            'pwd': 'pb',
        }, { 'service': lDb.ESERVICE.MYSQL });

        const first = await pool.query('SELECT 1');
        assert.equal(first.result, -500);
        assert.equal(mysqlSrv.stats.tcpConnections, 1);

        // 冷却期内连续 5 次请求全部快速失败，不再新增 TCP 建连
        for (let i = 0; i < 5; ++i) {
            const res = await pool.query('SELECT 1');
            assert.equal(res.result, -500);
        }
        assert.equal(mysqlSrv.stats.tcpConnections, 1);

        // 等待首个 2s 冷却期结束且服务端恢复后自动放行探活并成功
        mysqlState.blockHost = false;
        await new Promise((resolve) => setTimeout(resolve, 2_100));
        const recovered = await pool.query('SELECT 1');
        assert.equal(recovered.result, 1);
        assert.equal(mysqlSrv.stats.tcpConnections, 2);
    }
    finally {
        await mysqlSrv.close();
    }

    // PGSQL 认证/握手失败同样进入 2s 退避冷却并在恢复后自动自愈
    const pgState = { 'supportSsl': false, 'requireSsl': false, 'failAuth': true };
    const pgSrv = await startMockPgServer(certPair, pgState);
    try {
        const pool = lDb.get({
            'host': '127.0.0.1',
            'port': pgSrv.port,
            'name': 'pg_backoff',
            'user': 'ub',
            'pwd': 'pb',
            'tls': false,
        }, { 'service': lDb.ESERVICE.PGSQL });

        const first = await pool.query('SELECT 1');
        assert.equal(first.result, -500);
        assert.equal(pgSrv.stats.tcpConnections, 1);

        for (let i = 0; i < 5; ++i) {
            const res = await pool.query('SELECT 1');
            assert.equal(res.result, -500);
        }
        assert.equal(pgSrv.stats.tcpConnections, 1);

        pgState.failAuth = false;
        await new Promise((resolve) => setTimeout(resolve, 2_100));
        const recovered = await pool.query('SELECT 1');
        assert.equal(recovered.result, 1);
        assert.equal(pgSrv.stats.tcpConnections, 2);
    }
    finally {
        await pgSrv.close();
    }
});

test('IConfigDb.connectTimeout 控制 PGSQL/MySQL 建连超时毫秒数', async () => {
    const silentSockets = new Set();
    const silentServer = net.createServer((sock) => {
        silentSockets.add(sock);
        sock.on('close', () => silentSockets.delete(sock));
    });
    await new Promise((resolve, reject) => {
        silentServer.once('error', reject);
        silentServer.listen(0, '127.0.0.1', resolve);
    });
    const addr = silentServer.address();
    assert.ok(addr && typeof addr === 'object');

    try {
        const pgPool = lDb.get({
            'host': '127.0.0.1',
            'port': addr.port,
            'name': 'pg_timeout',
            'user': 'ut',
            'pwd': 'pt',
            'tls': false,
            'connectTimeout': 250,
        }, { 'service': lDb.ESERVICE.PGSQL });

        const startPg = Date.now();
        const pgRes = await pgPool.query('SELECT 1');
        const elapsedPg = Date.now() - startPg;
        assert.equal(pgRes.result, -500);
        assert.ok(elapsedPg < 1_500, `Expected custom PG connectTimeout (~250ms), got ${elapsedPg}ms`);

        const mysqlPool = lDb.get({
            'host': '127.0.0.1',
            'port': addr.port,
            'name': 'mysql_timeout',
            'user': 'ut',
            'pwd': 'pt',
            'tls': false,
            'connectTimeout': 250,
        }, { 'service': lDb.ESERVICE.MYSQL });

        const startMysql = Date.now();
        const mysqlRes = await mysqlPool.query('SELECT 1');
        const elapsedMysql = Date.now() - startMysql;
        assert.equal(mysqlRes.result, -500);
        assert.ok(elapsedMysql < 1_500, `Expected custom MySQL connectTimeout (~250ms), got ${elapsedMysql}ms`);
    }
    finally {
        for (const sock of silentSockets) {
            sock.destroy();
        }
        await new Promise((resolve) => silentServer.close(() => resolve()));
    }
});
