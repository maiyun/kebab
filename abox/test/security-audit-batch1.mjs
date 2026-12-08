import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import test from 'node:test';
import ts from '../../node_modules/typescript/lib/typescript.js';
import * as lSql from '../../lib/sql.js';
import * as lDb from '../../lib/db.js';
import * as lText from '../../lib/text.js';
import * as lCookie from '../../lib/cookie.js';
import * as lUndici from '../../lib/undici.js';
import * as lCore from '../../lib/core.js';
import * as lTime from '../../lib/time.js';
import * as lSession from '../../lib/session.js';
import * as lKv from '../../lib/kv.js';
import { FormData } from '../../lib/undici/formdata.js';
import Mod from '../../sys/mod.js';
import { Ctr } from '../../sys/ctr.js';

function createMockDb(service = lDb.ESERVICE.MYSQL) {
    const executed = [];
    const db = {
        getService: () => service,
        execute: async (sql, data) => {
            executed.push({ sql, data });
            return { packet: { affected: 1, insert: 0 }, error: null };
        },
        query: async (sql, data) => {
            executed.push({ sql, data });
            return { rows: [], error: null };
        },
    };
    return { db, executed };
}

class UserMod extends Mod {
    static _$table = 'users';
    static _$primary = 'id';
}

class PartitionMod extends Mod {
    static _$table = 'orders';
    static _$primary = 'id';
    static _$partition = ['tenant_id'];
}

test('Sql.where and Mod.removeByWhere/updateByWhere/*Sql reject empty or malformed WHERE conditions', async () => {
    const { db, executed } = createMockDb();
    for (const bad of [{}, [], '', 5, { '$or': [] }, { '$and': [] }, { '$or': [{}] }, { '$or': 5 }, { '$evil': [] }]) {
        const directDel = lSql.get({ service: lSql.ESERVICE.MYSQL }).delete('users').where(bad);
        assert.ok(directDel.getError(), `direct delete must reject ${JSON.stringify(bad)}`);
        assert.equal(directDel.getSql(), '');

        const directUpd = lSql.get({ service: lSql.ESERVICE.MYSQL }).update('users', { state: 0 }).where(bad);
        assert.ok(directUpd.getError(), `direct update must reject ${JSON.stringify(bad)}`);
        assert.equal(directUpd.getSql(), '');

        const rmSql = UserMod.removeByWhereSql(db, bad);
        assert.ok(rmSql.getError(), `removeByWhereSql must reject ${JSON.stringify(bad)}`);
        assert.equal(rmSql.getSql(), '');

        const updSql = UserMod.updateByWhereSql(db, { state: 0 }, bad);
        assert.ok(updSql.getError(), `updateByWhereSql must reject ${JSON.stringify(bad)}`);
        assert.equal(updSql.getSql(), '');

        assert.equal(await UserMod.removeByWhere(db, bad), false);
        assert.equal(await UserMod.updateByWhere(db, { state: 0 }, bad), false);
    }
    assert.equal(executed.length, 0);
});

test('Mod.save/remove/refresh use loaded identity snapshot and refuse unloaded new instances', async () => {
    const { db, executed } = createMockDb();
    const u = new UserMod({ db, row: { id: 100, name: 'alice' } });
    u.set({ id: 1, name: 'pwn' });
    assert.equal(await u.save(), true);
    assert.equal(executed.length, 1);
    assert.match(executed[0].sql, /WHERE `id` = \?$/);
    assert.equal(executed[0].data.at(-1), 100);

    const { db: db2, executed: executed2 } = createMockDb();
    const o = new PartitionMod({ db: db2, row: { id: 50, tenant_id: 9, status: 1 } });
    o.set({ id: 1, tenant_id: 2 });
    assert.equal(await o.remove(), true);
    assert.equal(executed2.length, 1);
    assert.deepEqual(executed2[0].data, [50, 9]);

    // Unloaded new instance cannot target arbitrary rows via set({ id }) + save/remove/refresh
    const { db: db3, executed: executed3 } = createMockDb();
    const fresh = new UserMod({ db: db3 });
    fresh.set({ id: 1, name: 'pwn' });
    assert.equal(await fresh.save(), false);
    assert.equal(await fresh.remove(), false);
    assert.equal(await fresh.refresh(), false);
    assert.equal(executed3.length, 0);
});

test('parseUrl aligns with WHATWG URL on backslash-at authority confusion and protects Cookie jar', async () => {
    const confusing = 'https://evil.com\\@victim.com/';
    assert.equal(lText.parseUrl(confusing).hostname, 'evil.com');
    assert.equal(new URL(confusing).hostname, 'evil.com');

    const seen = [];
    const server = http.createServer((req, res) => {
        seen.push({ host: req.headers.host, cookie: req.headers.cookie ?? '' });
        res.setHeader('set-cookie', 'SID=attacker; Domain=victim.com; Path=/');
        res.end('ok');
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    try {
        const jar = {};
        lCookie.setCookie(jar, 'SID', 'victim-secret', 'victim.com');
        const res = await lUndici.request(`http://evil.com:${port}\\@victim.com/`, undefined, {
            cookie: jar,
            hosts: '127.0.0.1',
        });
        assert.equal(res.error, null);
        assert.equal(seen.length, 1);
        assert.equal(seen[0].cookie, '', 'victim.com cookie must not leak to evil.com');
        assert.equal(jar['SID-victim.com']?.value, 'victim-secret', 'evil.com must not overwrite victim.com cookie');
    }
    finally {
        server.close();
    }
});

test('Ctr._checkXInput cannot be bypassed by declaring _xsrf in validation rule', () => {
    class TestCtr extends Ctr {
        checkX(input, rule) {
            const rtn = [];
            return this._checkXInput(input, rule, rtn);
        }
    }
    const ctr = new TestCtr({
        const: { rootPath: '/tmp/', urlBase: '/', urlFull: '/', urlStc: '/stc/', https: true },
        set: { cacheTtl: 0, staticPath: '/stc/', staticPathFull: '/stc/', staticVer: '1' },
    }, {});
    ctr.setPrototype('_cookie', { 'XSRF-TOKEN': 'real-token' });
    assert.equal(ctr.checkX({ _xsrf: 'wrong' }, { _xsrf: [] }), false);
    assert.equal(ctr.checkX({}, { _xsrf: [] }), false);
    assert.equal(ctr.checkX({ _xsrf: 'real-token' }, { _xsrf: [] }), true);
});

test('FormData escapes quotes and CRLF in key and filename while keeping Content-Length exact', async () => {
    const fd = new FormData();
    fd.putString('a"\r\nX-Injected: 1', 'val');
    fd.putBuffer('file"\r\n', Buffer.from('hello'), 'evil"\r\nContent-Type: text/html\r\n.txt');
    const chunks = [];
    for await (const chunk of fd) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const body = Buffer.concat(chunks);
    assert.equal(body.byteLength, fd.getLength());
    const text = body.toString('utf8');
    assert.ok(!text.includes('\r\nX-Injected: 1'));
    assert.ok(!text.includes('filename="evil"'));
    assert.ok(text.includes('name="a%22%0D%0AX-Injected: 1"'));
    assert.ok(text.includes('filename="evil%22%0D%0AContent-Type: text/html%0D%0A.txt"'));
});

test('Example onLoad rejects remote clients spoofing Host: localhost', async () => {
    const file = new URL('../../www/example/ctr/test.js', import.meta.url);
    const source = ts.createSourceFile('test.js', await fs.readFile(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const klass = source.statements.find(ts.isClassDeclaration);
    const onLoad = klass.members.find(m => m.name?.getText(source) === 'onLoad');
    const Demo = new Function(`return class { ${onLoad.getText(source)} };`)();

    const remoteDemo = Object.assign(new Demo(), {
        _config: { const: { host: 'localhost', hostname: 'localhost', https: false, urlBase: '/' } },
        _req: { socket: { localAddress: '127.0.0.1', localPort: 8080, remoteAddress: '203.0.113.10' } },
    });
    const res = remoteDemo.onLoad();
    assert.ok(Array.isArray(res) && res[0] === 0);
});

test('lUndici.mproxy preserves server opt.hosts against client query hosts override', async () => {
    const hits = [];
    const server = http.createServer((req, res) => {
        hits.push(req.url);
        res.end('ok');
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    try {
        const fakeReq = Readable.from([]);
        fakeReq.method = 'GET';
        fakeReq.headers = {};
        const fakeRes = new PassThrough();
        fakeRes.setHeader = () => {};
        fakeRes.writeHead = () => {};
        const chunks = [];
        fakeRes.on('data', chunk => chunks.push(chunk));
        const ctr = {
            getPrototype(k) {
                if (k === '_req') return fakeReq;
                if (k === '_res') return fakeRes;
                if (k === '_get') {
                    return {
                        auth: 'secret',
                        url: `http://pinned.invalid:${port}/ping`,
                        // Attacker attempts to override pinned host to an unreachable IP
                        hosts: JSON.stringify({ 'pinned.invalid': '127.0.0.254' }),
                    };
                }
                return {};
            },
        };
        const code = await lUndici.mproxy(ctr, 'secret', { hosts: '127.0.0.1' });
        assert.ok(code > 0);
        assert.equal(Buffer.concat(chunks).toString('utf8'), 'ok');
        assert.deepEqual(hits, ['/ping']);
    }
    finally {
        server.close();
    }
});

test('lCore.log redacts sensitive query parameters and tightens directory/file modes', async () => {
    const src = ts.createSourceFile('core.js', await fs.readFile(new URL('../../lib/core.js', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
    const logNode = src.statements.find(item => ts.isFunctionDeclaration(item) && item.name?.text === 'log');
    const writerSrc = ts.createSourceFile('log.js', await fs.readFile(new URL('../../lib/core/log.js', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
    const writeOnceNode = writerSrc.statements.find(item => ts.isFunctionDeclaration(item) && item.name?.text === 'writeOnce');
    const dirModes = [];
    const fileModes = [];
    const writes = [];
    let finish;
    const done = new Promise(resolve => { finish = resolve; });
    const lFs = {
        async mkdir(_p, mode) { dirModes.push(mode); return true; },
        async isFile() { return false; },
        async putContent(_p, value, options) {
            fileModes.push(options.mode);
            writes.push(value);
            finish();
            return true;
        },
    };
    const writeOnce = new Function('lFs', 'knownDirs', 'knownCsvFiles', 'remember', 'CSV_HEADER',
        `${writeOnceNode.getText(writerSrc)}\nreturn writeOnce;`)(
        lFs, new Set(), new Set(), (cache, value) => cache.add(value), 'TIME,UNIX,URL,USER_AGENT,REALIP,CFIP,XIP,OS,PROCESS,MESSAGE\n'
    );
    const logWriter = {
        enqueue(dir, filePath, line, isCsv) {
            writeOnce(filePath, dir, line, isCsv);
        },
    };
    const log = new Function('sCtr', 'lText', 'lTime', 'logWriter', 'kebab', 'globalConfig', 'os', 'ips',
        `${logNode.getText(src).replace(/^export /, '')}\nreturn log;`)(
        { Ctr }, lText, lTime, logWriter, { LOG_CWD: path.join(os.tmpdir(), 'kebab-log-test/') },
        { logFormat: 'jsonl' }, os, lCore.ips
    );
    log({
        hostname: 'audit.local',
        urlFull: 'http://audit.local',
        path: '/api?_auth=Bearer%20SUPERSECRET&auth=123456&keep=ok&token=abc&pwd=p1&sid=s1&jwt=j1',
        headers: { 'user-agent': 'ua' },
        req: { socket: { remoteAddress: '127.0.0.1' } },
    }, '[UNDICI][MPROXY] timeout, https://upstream.example/call?auth=topsecret&ok=1&ticket=t9#frag', '-visit');
    await done;
    const entry = JSON.parse(writes[0]);
    assert.equal(
        entry.url,
        'http://audit.local/api?_auth=[REDACTED]&auth=[REDACTED]&keep=ok&token=[REDACTED]&pwd=[REDACTED]&sid=[REDACTED]&jwt=[REDACTED]'
    );
    assert.equal(
        entry.message,
        '[UNDICI][MPROXY] timeout, https://upstream.example/call?auth=[REDACTED]&ok=1&ticket=[REDACTED]#frag'
    );
    assert.deepEqual(dirModes, [0o750]);
    assert.deepEqual(fileModes, [0o640]);
});

test('Login constructed with controller automatically rotates Session on create() and remove()', async () => {
    const responseHeaders = new Map();
    const ctr = new Ctr(
        { session: { name: 'sid', ttl: 600 }, set: { cacheTtl: 0 } },
        { headers: {} },
        {
            getHeader: name => responseHeaders.get(name),
            setHeader: (name, value) => responseHeaders.set(name, value),
        }
    );
    ctr.setPrototype('_headers', {});
    ctr.setPrototype('_get', {});
    ctr.setPrototype('_post', {});
    ctr.setPrototype('_cookie', { sid: 'initial-token' });

    const kvRecords = new Map([['sid_initial-token', { draft: 'keep-me' }]]);
    const loginByHash = new Map();
    const kv = Object.create(lKv.Kv.prototype);
    kv.getPre = () => 'test:';
    kv.getJson = async key => structuredClone(kvRecords.get(key) ?? null);
    kv.set = async (key, value, _ttl, mode) => {
        if (mode === 'nx' && kvRecords.has(key)) return false;
        kvRecords.set(key, structuredClone(value));
        return true;
    };
    kv.del = async key => {
        kvRecords.delete(key);
        return true;
    };
    // Minimal Lua eval stub matching abox/session-login.ts operations (get/create/remove)
    kv.eval = async (_script, _keys, args) => {
        const [op, tokenHash] = args;
        if (op === 'get') {
            const cur = loginByHash.get(tokenHash);
            return cur ? JSON.stringify(cur) : null;
        }
        if (op === 'remove') {
            const uid = args[2];
            const cur = loginByHash.get(tokenHash);
            if (!cur || cur.uid !== uid) return null;
            loginByHash.delete(tokenHash);
            return 1;
        }
        if (op === 'create') {
            const input = JSON.parse(args[3]);
            const record = { ...input, timeAdd: 100, timeLast: 100 };
            loginByHash.set(tokenHash, record);
            return JSON.stringify(record);
        }
        return null;
    };

    assert.equal(await ctr._startSession(kv), true);
    const sess = ctr.getPrototype('_sess');
    const logins = new lSession.Login(kv, ctr, { ttl: 600 });

    // 1. create() rotates token, removes old session, keeps session data, and binds new token
    const first = await logins.create({ subject: 'alice' });
    assert.ok(first && first.subject === 'alice');
    const token1 = sess.getToken();
    assert.notEqual(token1, 'initial-token');
    assert.equal(kvRecords.has('sid_initial-token'), false);
    assert.equal(ctr.getPrototype('_session').draft, 'keep-me');
    assert.equal((await logins.get())?.uid, first.uid);

    // 2. second create() cleans old login binding and rotates again
    const second = await logins.create({ subject: 'bob' });
    assert.ok(second && second.subject === 'bob');
    const token2 = sess.getToken();
    assert.notEqual(token2, token1);
    assert.equal(loginByHash.size, 1);
    assert.equal((await logins.get())?.uid, second.uid);

    // 3. remove() with stale UID returns null and must NOT rotate session
    assert.equal(await logins.remove(first.uid), null);
    assert.equal(sess.getToken(), token2);

    // 4. remove() with active UID clears login, clears session data, and rotates token
    assert.equal(await logins.remove(second.uid), true);
    const token3 = sess.getToken();
    assert.notEqual(token3, token2);
    assert.equal(kvRecords.has(`sid_${token2}`), false);
    assert.deepEqual(ctr.getPrototype('_session'), {});
    assert.equal(await logins.get(), null);
});
