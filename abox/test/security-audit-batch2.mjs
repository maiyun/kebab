import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import test from 'node:test';
import vm from 'node:vm';
import jszip from 'jszip';
import { MockAgent } from 'undici';
import ts from 'typescript';
import * as lCookie from '../../lib/cookie.js';
import * as lDb from '../../lib/db.js';
import * as lKv from '../../lib/kv.js';
import * as lS3 from '../../lib/s3.js';
import * as lSession from '../../lib/session.js';
import * as lSql from '../../lib/sql.js';
import { Connection as SftpConnection } from '../../lib/ssh/sftp.js';
import * as lText from '../../lib/text.js';
import * as lUndici from '../../lib/undici.js';
import * as lZip from '../../lib/zip.js';
import { Ctr } from '../../sys/ctr.js';
import Mod from '../../sys/mod.js';
import * as sRoute from '../../sys/route.js';

test('rproxy blocks encoded traversal (%2e%2e) and enforces route prefix segment boundaries', async () => {
    const agent = new MockAgent();
    agent.disableNetConnect();
    const received = [];
    agent.get('http://upstream.example.test').intercept({ path: /.*/, method: 'GET' }).reply(200, opts => {
        received.push(opts.path);
        return 'ok';
    }).persist();

    const send = async (route, reqPath, qs = '') => {
        const req = Readable.from([]);
        req.method = 'GET';
        req.headers = { 'accept-encoding': 'identity' };
        const res = new Writable({ write(_chunk, _enc, cb) { cb(); } });
        res.setHeader = () => {};
        res.writeHead = () => {};
        const ctr = { getPrototype: name => ({ _req: req, _res: res, _config: { const: { path: reqPath, qs } } })[name] };
        return lUndici.rproxy(ctr, route, { reuse: agent });
    };

    try {
        // 1. %2e%2e must not escape upstream base path
        assert.equal(await send({ 'proxy/': 'http://upstream.example.test/public/' }, 'proxy/%2e%2e/admin'), false);
        assert.equal(await send({ 'proxy/': 'http://upstream.example.test/public/' }, 'proxy/%2E%2e/admin'), false);
        assert.equal(await send({ 'proxy/': 'http://upstream.example.test/public' }, 'proxy/%2e%2e/public-admin'), false);
        assert.equal(received.length, 0);

        // 2. Non-slash route prefix must not match sibling prefix
        assert.equal(await send({ 'api/public': 'http://upstream.example.test/public' }, 'api/public-admin/secret'), false);
        assert.equal(received.length, 0);

        // 3. Valid requests inside prefix succeed
        assert.equal(await send({ 'proxy/': 'http://upstream.example.test/public/' }, 'proxy/sub/%2e%2e/ok'), true);
        assert.equal(received.at(-1), '/public/ok');
        assert.equal(await send({ 'api/public': 'http://upstream.example.test/public' }, 'api/public', 'a=1'), true);
        assert.equal(received.at(-1), '/public?a=1');
        assert.equal(await send({ 'api/public': 'http://upstream.example.test/public' }, 'api/public/item'), true);
        assert.equal(received.at(-1), '/public/item');
    }
    finally {
        await agent.close();
    }
});

test('undici named reuse pools isolate hosts overrides across cross-origin redirects', async () => {
    const hits = [];
    const srvA = http.createServer((req, res) => {
        hits.push(`A:${req.headers.host}${req.url}`);
        if (req.url === '/redirect') {
            res.statusCode = 302;
            res.setHeader('location', `http://127.0.0.1:${portB}/target`);
            res.end();
            return;
        }
        res.end('from-A');
    });
    const srvB = http.createServer((req, res) => {
        hits.push(`B:${req.headers.host}${req.url}`);
        res.end('from-B');
    });
    await new Promise(resolve => srvA.listen(0, '127.0.0.1', resolve));
    await new Promise(resolve => srvB.listen(0, '127.0.0.1', resolve));
    const portA = srvA.address().port;
    const portB = srvB.address().port;
    try {
        // First request binds named pool with hosts override to 127.0.0.1 (srvA), then redirects to 127.0.0.1:portB.
        // Without pool key isolation, redirecting to another hostname would keep reusing the old hosts override.
        const poolName = `audit-pool-${Date.now()}`;
        const res = await lUndici.request(`http://origin-a.invalid:${portA}/redirect`, undefined, {
            hosts: '127.0.0.1',
            reuse: poolName,
            follow: 2,
        });
        assert.equal(res.error, null);
        assert.equal((await res.getContent())?.toString('utf8'), 'from-B');

        // A second caller using the same named pool with a different hosts map must not reuse srvA's override.
        const res2 = await lUndici.request(`http://origin-b.invalid:${portB}/check`, undefined, {
            hosts: { 'origin-b.invalid': '127.0.0.1' },
            reuse: poolName,
            follow: 0,
        });
        assert.equal(res2.error, null);
        assert.equal((await res2.getContent())?.toString('utf8'), 'from-B');
        assert.ok(hits.some(item => item.startsWith('A:origin-a.invalid')));
        assert.ok(hits.some(item => item.startsWith('B:127.0.0.1')));
    }
    finally {
        srvA.close();
        srvB.close();
    }
});

test('cookie jar rejects single-label TLD and public-suffix supercookies', async () => {
    const jar = {};
    await lCookie.buildCookieObject(jar, [
        'sid=attacker; Domain=com; Path=/',
        'sid2=attacker; Domain=.com; Path=/',
        'sid3=attacker; Domain=cn; Path=/',
        'ok=valid; Domain=example.com; Path=/',
    ], lText.parseUrl('https://sub.example.com/'));

    assert.equal(lCookie.buildCookieQuery(jar, lText.parseUrl('https://victim.com/')), '');
    assert.equal(lCookie.buildCookieQuery(jar, lText.parseUrl('https://victim.cn/')), '');
    assert.equal(lCookie.buildCookieQuery(jar, lText.parseUrl('https://other.example.com/')), 'ok=valid');

    const jarUk = {};
    await lCookie.buildCookieObject(jarUk, [
        'bad=1; Domain=co.uk; Path=/',
        'good=2; Domain=site.co.uk; Path=/',
    ], lText.parseUrl('https://app.site.co.uk/'));
    assert.equal(lCookie.buildCookieQuery(jarUk, lText.parseUrl('https://other.co.uk/')), '');
    assert.equal(lCookie.buildCookieQuery(jarUk, lText.parseUrl('https://www.site.co.uk/')), 'good=2');
});

test('child getVhostByHostname does not skip exact match after wildcard and global match', async t => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'kebab-vhost-match-'));
    t.after(() => fs.rm(base, { recursive: true, force: true }));
    const dirs = ['default', 'wild', 'admin'].map(name => path.join(base, name));
    for (const dir of dirs) {
        await fs.mkdir(dir);
    }

    const childSource = await fs.readFile(new URL('../../sys/child.ts', import.meta.url), 'utf8');
    const ast = ts.createSourceFile('child.ts', childSource, ts.ScriptTarget.Latest, true);
    const getVhostReal = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'getVhostReal');
    const getVhostByHostname = ast.statements.find(n => ts.isFunctionDeclaration(n) && n.name?.text === 'getVhostByHostname');
    const code = ts.transpileModule(
        `${getVhostReal.getText(ast)}\n${getVhostByHostname.getText(ast)}`,
        { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }
    ).outputText;

    const ctx = vm.createContext({
        vhosts: [
            { domains: ['*'], root: dirs[0] },
            { domains: ['*.example.com', 'alias.example.org'], root: dirs[1] },
            { domains: ['admin.example.com'], root: dirs[2] },
        ],
        kebab: { ROOT_PATH: base + '/', WWW_CWD: base + '/' },
        lText,
        lFs: { isDir: async p => (await fs.lstat(p).catch(() => null))?.isDirectory() ? true : false },
    });
    vm.runInContext(code, ctx);

    const exact = await ctx.getVhostByHostname('admin.example.com');
    assert.equal(exact?.real, dirs[2] + '/');
    const upperExact = await ctx.getVhostByHostname('ADMIN.EXAMPLE.COM');
    assert.equal(upperExact?.real, dirs[2] + '/');
    const wild = await ctx.getVhostByHostname('app.example.com');
    assert.equal(wild?.real, dirs[1] + '/');
    const fallback = await ctx.getVhostByHostname('other.net');
    assert.equal(fallback?.real, dirs[0] + '/');
});

test('route keeps middle and action controller sessions synchronized after regenerate(keepData: false)', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'kebab-sec-sess-'));
    t.after(async () => {
        sRoute.clearKebabConfigs();
        await fs.rm(root, { recursive: true, force: true });
    });
    const ctrUrl = new URL('../../sys/ctr.js', import.meta.url).href;
    const kvUrl = new URL('../../lib/kv.js', import.meta.url).href;
    await fs.mkdir(path.join(root, 'ctr'), { recursive: true });
    await fs.writeFile(path.join(root, 'package.json'), '{"type":"module"}');
    await fs.writeFile(path.join(root, 'kebab.json'), JSON.stringify({
        set: { mustHttps: false, cacheTtl: 0 },
        session: { name: 'SID', ttl: 600, ssl: false },
    }));
    await fs.writeFile(path.join(root, 'ctr', 'middle.js'), `
import { Ctr } from ${JSON.stringify(ctrUrl)};
import * as lKv from ${JSON.stringify(kvUrl)};
export const store = new Map([['SID_oldtoken123', { user: 'alice', role: 'admin' }]]);
class FakeKv extends lKv.Kv {
    constructor() { super({ host: '127.0.0.1' }); }
    async getJson(key) { return store.has(key) ? structuredClone(store.get(key)) : null; }
    async set(key, value, _ttl, mode) {
        if (mode === 'nx' && store.has(key)) return false;
        store.set(key, structuredClone(value));
        return true;
    }
    async del(key) { store.delete(key); return true; }
}
export default class extends Ctr {
    async onLoad() {
        await this._startSession(new FakeKv());
        return true;
    }
}
`);
    await fs.writeFile(path.join(root, 'ctr', 'logout.js'), `
import { Ctr } from ${JSON.stringify(ctrUrl)};
export default class extends Ctr {
    async index() {
        await this._sess.regenerate({ keepData: false });
        const afterClear = { ...this._session };
        this._session.fresh = 'yes';
        return { afterClear, token: this._sess.getToken() };
    }
}
`);

    const middleMod = await import(path.join(root, 'ctr', 'middle.js'));
    let body = '';
    const req = Object.assign(Readable.from([]), {
        method: 'GET',
        url: '/logout',
        headers: { host: 'example.com', cookie: 'SID=oldtoken123' },
        socket: { remoteAddress: '127.0.0.1' },
    });
    const res = {
        headersSent: false,
        writableEnded: false,
        headers: {},
        setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
        getHeader(k) { return this.headers[k.toLowerCase()]; },
        writeHead() { this.headersSent = true; },
        end(chunk) { body += String(chunk ?? ''); this.writableEnded = true; },
    };
    const timer = setTimeout(() => {}, 1000);
    await sRoute.run({
        req,
        res,
        uri: lText.parseUrl('http://example.com/logout'),
        rootPath: `${root}/`,
        urlBase: '/',
        path: 'logout',
        timer: { timer, timeout: 1000, callback: () => {} },
    });
    clearTimeout(timer);
    const result = JSON.parse(body);
    assert.deepEqual(result.afterClear, {}, 'cctr._session must be cleared immediately after regenerate(keepData: false)');
    assert.equal(middleMod.store.has('SID_oldtoken123'), false);
    assert.deepEqual(middleMod.store.get(`SID_${result.token}`), { fresh: 'yes' }, 'new writes on cctr._session must persist');
});

test('route stcPaths does not treat non-static suffixes or unescaped favicon prefixes as static passthrough', async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'kebab-sec-stc-'));
    t.after(async () => {
        sRoute.clearKebabConfigs();
        await fs.rm(root, { recursive: true, force: true });
    });
    const ctrUrl = new URL('../../sys/ctr.js', import.meta.url).href;
    await fs.mkdir(path.join(root, 'ctr'), { recursive: true });
    await fs.writeFile(path.join(root, 'package.json'), '{"type":"module"}');
    await fs.writeFile(path.join(root, 'kebab.json'), JSON.stringify({ set: { mustHttps: false, cacheTtl: 0 } }));
    await fs.writeFile(path.join(root, 'ctr', 'middle.js'), `import { Ctr } from ${JSON.stringify(ctrUrl)}; export default class extends Ctr {}`);

    const runPath = async reqPath => {
        const req = Object.assign(Readable.from([]), {
            method: 'GET',
            url: '/' + reqPath,
            headers: { host: 'example.com' },
            socket: { remoteAddress: '127.0.0.1' },
        });
        const res = {
            headersSent: false,
            writableEnded: false,
            setHeader() {},
            writeHead() { this.headersSent = true; },
            end() { this.writableEnded = true; },
        };
        const timer = setTimeout(() => {}, 1000);
        const handled = await sRoute.run({
            req,
            res,
            uri: lText.parseUrl('http://example.com/' + reqPath),
            rootPath: `${root}/`,
            urlBase: '/',
            path: reqPath,
            timer: { timer, timeout: 1000, callback: () => {} },
        });
        clearTimeout(timer);
        return handled;
    };

    assert.equal(await runPath('stc/app.js'), false);
    assert.equal(await runPath('favicon.ico'), false);
    assert.equal(await runPath('robots.txt'), false);
    assert.equal(await runPath('favicon_secret.json'), true);
    assert.equal(await runPath('robots.txt.bak'), true);
    assert.equal(await runPath('index.html/secret'), true);
});

test('Mod.set blocks overwriting internal state and Mod rejects invalid shard indexes', async () => {
    const executed = [];
    const db = {
        getService: () => lDb.ESERVICE.MYSQL,
        execute: async (sql, data) => { executed.push({ sql, data }); return { packet: { affected: 1, insert: 0 }, error: null }; },
        query: async (sql, data) => { executed.push({ sql, data }); return { rows: [], error: null }; },
    };
    class UserMod extends Mod {
        static _$table = 'users';
        static _$primary = 'id';
    }

    const u = new UserMod({ db, row: { id: 100, name: 'alice' } });
    u.set({ _identity: { id: 1 }, _updates: { name: true }, _index: ['evil'], __proto__: { polluted: true }, name: 'bob' });
    assert.equal(({}).polluted, undefined);
    assert.equal(await u.save(), true);
    assert.equal(executed.length, 1);
    assert.match(executed[0].sql, /^UPDATE `users` SET `name` = \? WHERE `id` = \?$/);
    assert.deepEqual(executed[0].data, ['bob', 100]);

    executed.length = 0;
    const badShard = new UserMod({ db, index: ['202601', '202601` UNION SELECT 1 -- '] });
    assert.ok(badShard.getError());
    assert.equal(await badShard.all(), false);
    assert.equal(await badShard.allArray(), false);
    assert.equal(await UserMod.removeByWhere(db, { id: 1 }, { index: 'bad`shard' }), false);
    assert.equal(await UserMod.updateByWhere(db, { name: 'x' }, { id: 1 }, { index: 'bad`shard' }), false);
    assert.equal(await UserMod.insert(db, { name: 'x' }, undefined, { index: 'bad`shard' }), false);
    assert.equal(executed.length, 0);
});

test('S3 putObject and putObjects preserve explicit bucket parameter', async () => {
    const sentBuckets = [];
    const s3Client = Object.create(lS3.S3.prototype);
    s3Client._bucket = 'default-public-bucket';
    s3Client._ctr = {};
    s3Client._link = {
        config: {},
        async send(command) {
            sentBuckets.push(command.input.Bucket);
            return { Location: `https://s3.invalid/${command.input.Bucket}/${command.input.Key}`, Bucket: command.input.Bucket, Key: command.input.Key };
        },
    };

    await s3Client.putObject('a.txt', Buffer.from('a'), undefined, 'private-bucket');
    await s3Client.putObject('b.txt', Buffer.from('b'), { type: 'text/plain' }, 'private-bucket-2');
    await s3Client.putObjects([
        { key: 'c.txt', content: Buffer.from('c') },
        { key: 'd.txt', content: Buffer.from('d'), bucket: 'item-bucket' },
    ], { bucket: 'shared-private-bucket' });

    assert.deepEqual(sentBuckets, [
        'private-bucket',
        'private-bucket-2',
        'shared-private-bucket',
        'item-bucket',
    ]);
});

test('SFTP rmdirDeep does not follow directory symlinks and stats full child paths', async () => {
    const calls = [];
    const makeStat = (type) => ({
        isDirectory: () => type === 'dir',
        isFile: () => type === 'file',
        isSymbolicLink: () => type === 'link',
    });
    const fakeEntries = {
        '/work/link': makeStat('link'),
        '/work/dir': makeStat('dir'),
        '/work/dir/file.txt': makeStat('file'),
        '/work/dir/sublink': makeStat('link'),
        '/work/sublink': makeStat('dir'),
    };
    const fakeClient = {
        lstat(p, cb) {
            calls.push(`lstat:${p}`);
            const s = fakeEntries[p];
            cb(s ? null : new Error('ENOENT'), s);
        },
        readdir(p, cb) {
            calls.push(`readdir:${p}`);
            if (p === '/work/dir/') {
                cb(null, [{ filename: 'file.txt' }, { filename: 'sublink' }]);
                return;
            }
            cb(new Error('unexpected readdir'));
        },
        unlink(p, cb) {
            calls.push(`unlink:${p}`);
            cb(null);
        },
        rmdir(p, cb) {
            calls.push(`rmdir:${p}`);
            cb(null);
        },
    };
    const sftp = new SftpConnection(fakeClient, '/work/');

    // 1. Directory symlink must NOT be traversed or unlinked via readdir
    assert.equal(await sftp.rmdirDeep('link'), true);
    assert.ok(!calls.some(c => c.startsWith('readdir:/work/link')));
    assert.ok(!calls.some(c => c.startsWith('unlink:')));

    // 2. Real directory must stat full child path (/work/dir/sublink), not cwd-relative /work/sublink
    calls.length = 0;
    assert.equal(await sftp.rmdirDeep('dir'), true);
    assert.ok(calls.includes('lstat:/work/dir/sublink'));
    assert.ok(!calls.includes('lstat:/work/sublink'));
    assert.ok(calls.includes('unlink:/work/dir/file.txt'));
    assert.ok(calls.includes('unlink:/work/dir/sublink'));
    assert.ok(calls.includes('rmdir:/work/dir'));
});

test('Zip filters backslash traversal and drive-letter entries while normalizing Windows separators', async () => {
    const rawZip = jszip();
    rawZip.file('..\\..\\outside.txt', 'escape');
    rawZip.file('sub\\..\\..\\outside2.txt', 'escape2');
    rawZip.file('C:\\windows.txt', 'drive');
    rawZip.file('safe\\nested.txt', 'ok');
    const buf = await rawZip.generateAsync({ type: 'nodebuffer' });

    const z = await lZip.get(buf);
    assert.ok(z);
    const list = await z.getList();
    assert.deepEqual(Object.keys(list), ['/safe/nested.txt']);
    assert.equal(list['/safe/nested.txt'], 'ok');
    assert.equal(await z.getContent('/safe/nested.txt'), 'ok');

    const items = z.readDir('/', { hasChildren: true });
    for (const item of items) {
        assert.ok(!item.name.includes('\\'), item.name);
        assert.ok(!item.name.includes('/'), item.name);
        assert.notEqual(item.name, '..');
    }
});

test('RPC authenticate is not locked out when 4096 distinct unauthenticated IPs saturate failure table', async () => {
    const rpc = await import(new URL('../../lib/core/rpc.js', import.meta.url).href + '#rate-lockout');
    const secret = 'c63f09ad6ddbbd239ba311bd390fec57';
    for (let i = 0; i < 4100; ++i) {
        const badReq = Readable.from([]);
        badReq.url = '/invalid';
        badReq.method = 'GET';
        badReq.socket = { remoteAddress: `2001:db8::${i}` };
        assert.equal(rpc.authenticate(badReq, secret), false);
        rpc.reject(badReq);
    }

    const legitReq = Readable.from([]);
    legitReq.url = '/' + rpc.sign({ action: 'reload' }, secret);
    legitReq.method = 'GET';
    legitReq.socket = { remoteAddress: '127.0.0.1' };
    const msg = rpc.authenticate(legitReq, secret);
    assert.ok(msg && msg.action === 'reload');
});

test('Mod.all and Mod.allArray contain follow-up preserves WHERE scope, drops LIMIT, and honors explicit contain.where', async () => {
    for (const service of [lDb.ESERVICE.MYSQL, lDb.ESERVICE.PGSQL]) {
        const queries = [];
        const db = {
            getService: () => service,
            query: async (sql, data) => {
                queries.push({ sql, data });
                if (queries.length === 1) {
                    return { rows: [{ uid: 'u1', team_uid: 't1' }], error: null };
                }
                return { rows: [{ uid: 'u2', team_uid: 't1' }], error: null };
            },
        };
        class ShopMod extends Mod {
            static _$table = 'shop';
            static _$primary = 'id';
        }

        // 1. Default mode: preserves full WHERE (wrapped in parens) and removes LIMIT/OFFSET
        const q1 = ShopMod.select(db, ['uid', 'team_uid'], {
            contain: { key: 'uid', list: ['u1', 'u2'] },
        }).where({ team_uid: 't1', time_remove: 0, '$or': [{ name: 'a' }, { name: 'b' }] }).page(10, 2);
        const rows1 = await q1.allArray();
        assert.equal(rows1.length, 2);
        assert.equal(queries.length, 2);
        assert.ok(!queries[1].sql.includes('LIMIT'), 'contain follow-up must drop LIMIT/OFFSET');
        assert.ok(queries[1].sql.includes('team_uid') && queries[1].sql.includes('time_remove'));
        assert.deepEqual(queries[1].data, ['t1', 0, 'a', 'b', 'u2']);
        if (service === lDb.ESERVICE.PGSQL) {
            assert.match(queries[1].sql, /WHERE \(\("team_uid" = \$1 AND "time_remove" = \$2 AND \("name" = \$3 OR "name" = \$4\)\)\) AND \("uid" IN \(\$5\)\)$|WHERE \("team_uid" = \$1 AND "time_remove" = \$2 AND \("name" = \$3 OR "name" = \$4\)\) AND \("uid" IN \(\$5\)\)$/);
        }

        // 2. Explicit contain.where overrides search/avail while enforcing caller's explicit scope
        queries.length = 0;
        const q2 = ShopMod.select(db, ['uid', 'team_uid'], {
            contain: { key: 'uid', list: ['u1', 'u2'], where: { team_uid: 't1', time_remove: 0 } },
        }).where({ team_uid: 't1', time_remove: 0, avail: 1 }).page(10, 1);
        await q2.all();
        assert.equal(queries.length, 2);
        assert.ok(!queries[1].sql.includes('avail'));
        assert.ok(queries[1].sql.includes('team_uid') && queries[1].sql.includes('time_remove'));
        assert.deepEqual(queries[1].data, ['t1', 0, 'u2']);

        // 3. Empty contain.where fails closed and skips follow-up query
        queries.length = 0;
        const q3 = ShopMod.select(db, ['uid', 'team_uid'], {
            contain: { key: 'uid', list: ['u1', 'u2'], where: {} },
        }).where({ team_uid: 't1' });
        const rows3 = await q3.allArray();
        assert.equal(rows3.length, 1);
        assert.equal(queries.length, 1);
    }
});

test('Sql rejects plain-array raw SQL and field/alias/object-key injection while keeping legitimate expressions', () => {
    for (const service of [lDb.ESERVICE.MYSQL, lDb.ESERVICE.PGSQL]) {
        // 1. Plain arrays in where/select/field are rejected
        for (const bad of [
            lSql.get({ service }).select('*', 'users').where([['1=1']]),
            lSql.get({ service }).select('*', 'users').where({ '$or': [['1=1']] }),
            lSql.get({ service }).select([['1=1', []]], 'users'),
            lSql.get({ service }).select('*', 'users').where({ 'id = 1 OR 1=1 -- ': 'x' }),
            lSql.get({ service }).select('*', 'users').where({ 'id` OR 1=1 --': 'x' }),
            lSql.get({ service }).select('id as "a" OR 1=1 -- ', 'users'),
            lSql.get({ service }).select('id as `a` OR 1=1 -- ', 'users'),
            lSql.get({ service }).select('t.a" OR 1=1', 'users'),
            lSql.get({ service }).select('*', 'users').by('id ASC, (CASE WHEN (1=1) THEN id ELSE name END)'),
            lSql.get({ service }).update('users', { 'role = 1 -- ': 'user' }).where({ id: 1 }),
        ]) {
            assert.ok(bad.getError(), `expected error for ${bad.getSql()}`);
            assert.equal(bad.getSql(), '');
        }

        // 2. Legitimate aggregate/arithmetic/IFNULL/COALESCE expressions and explicit raw() continue working
        const okAgg = lSql.get({ service })
            .select([
                'COUNT(c.uid) AS total',
                'MAX(s.time_add) max_t',
                `IFNULL(c.name_sc, '') category_name`,
                'COALESCE(a.realname, \'\') account_name',
                'COUNT(*) OVER()::int total_cnt',
                ...(service === lDb.ESERVICE.MYSQL ? ['IFNULL(w.name, "") ware_name', 'GROUP_CONCAT(`uid` SEPARATOR ",") uids'] : []),
                lSql.raw('CASE WHEN id > ? THEN 1 ELSE 0 END AS flag', [5]),
            ], 'orders o')
            .where([['o.time_out + r.time_clean * 60', '>', 100], lSql.raw('JSON_LENGTH(cls_uid) = 0')])
            .by(['MAX(s.time_add)', 'COUNT(s.uid)'], 'DESC');
        assert.equal(okAgg.getError(), '');
        assert.ok(okAgg.getSql().includes('IFNULL('));
        assert.ok(okAgg.getSql().includes('COALESCE('));
        assert.deepEqual(okAgg.getData(), [5, 100]);

        // Unclosed quote injection in field expression is still rejected
        const badQuote = lSql.get({ service }).select(`IFNULL(c.name, '' OR 1=1)`, 'orders');
        assert.ok(badQuote.getError());
        assert.equal(badQuote.getSql(), '');
    }
});

test('Mod.total with table alias and prefix does not re-prefix registered join aliases', async () => {
    const queries = [];
    const db = {
        getService: () => lDb.ESERVICE.MYSQL,
        query: async (sql, data) => {
            queries.push({ sql, data });
            return { rows: [{ count: 3 }], error: null };
        },
    };
    class SkuMod extends Mod {
        static _$table = 'sku';
        static _$primary = 'id';
        static _$pre = 'ocs_';
    }
    const total = await SkuMod.select(db, ['m.uid'], { alias: 's' })
        .innerJoin('sku m', { 'm.uid': SkuMod.column('s.bind') })
        .where({ 's.time_remove': 0 })
        .total('DISTINCT(m.uid)');
    assert.equal(total, 3);
    assert.equal(queries.length, 1);
    assert.ok(!queries[0].sql.includes('ocs_m'), `unexpected prefixed alias in ${queries[0].sql}`);
    assert.ok(queries[0].sql.includes('COUNT(DISTINCT(`m`.`uid`))'));
});
