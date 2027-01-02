import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import cluster from 'node:cluster';
import { EventEmitter, once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { Readable } from 'node:stream';
import { parseCsvLine } from '../../lib/text.js';
import * as fileStorage from '../../lib/fs.js';
import * as zipStorage from '../../lib/zip.js';
import ts from 'typescript';

// Exercise the actual master functions without opening the application's RPC/listening ports.
const source = fs.readFileSync(new URL('../../sys/master.ts', import.meta.url), 'utf8');
const ast = ts.createSourceFile('master.ts', source, ts.ScriptTarget.Latest, true);
const program = ts.transpileModule(ast.statements
    .filter(node => !ts.isImportDeclaration(node) && !ts.isExpressionStatement(node))
    .map(node => node.getText(ast)).join('\n'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText;
let exitHandler;
const run = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'run');
function findExit(node) {
    if (ts.isCallExpression(node) && node.arguments[0]?.text === 'exit') exitHandler = node.arguments[1];
    ts.forEachChild(node, findExit);
}
findExit(run);
assert.ok(exitHandler, 'master exit recovery must be registered');
const exitRegistration = ts.transpileModule(`
    const onWorkerExit = ${exitHandler.getText(ast)};
    cluster.on('exit', onWorkerExit);
`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { promise, resolve };
};
const vhostSource = fs.readFileSync(new URL('../../sys/master/vhost.ts', import.meta.url), 'utf8');
const vhostAst = ts.createSourceFile('vhost.ts', vhostSource, ts.ScriptTarget.Latest, true);
const vhostProgram = ts.transpileModule(vhostAst.statements
    .filter(node => !ts.isImportDeclaration(node))
    .map(node => node.getText(vhostAst).replace(/^export /, '')).join('\n'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText;
function vhostStorage(overrides = {}) {
    const context = vm.createContext({ fs: { ...fs.promises, ...overrides }, path, lText: text });
    vm.runInContext(vhostProgram, context);
    return { replace: context.replace, isFiles: context.isFiles };
}
const routeSource = fs.readFileSync(new URL('../../sys/route.ts', import.meta.url), 'utf8');
const routeAst = ts.createSourceFile('route.ts', routeSource, ts.ScriptTarget.Latest, true);
const getPostSource = routeAst.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'getPost');
const text = {
    parseJson(value) { try { return JSON.parse(value); } catch { return false; } },
    stringifyJson: JSON.stringify,
    trimJson: value => value,
    parseCsvLine,
};
const postContext = vm.createContext({ Buffer, lText: text });
vm.runInContext(ts.transpileModule(getPostSource.getText(routeAst).replace(/^export /, ''), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText, postContext);
let nextPid = 100;

class Worker extends EventEmitter {
    constructor(pid = ++nextPid) {
        super();
        this.id = pid ?? 0;
        this.connected = true;
        this.dead = false;
        this.sent = [];
        this.signals = [];
        this.process = {
            pid,
            kill: signal => {
                this.signals.push(signal);
                queueMicrotask(() => this.exit(null));
                return true;
            },
        };
    }
    isConnected() { return this.connected; }
    isDead() { return this.dead; }
    send(msg, callback) {
        this.sent.push(msg);
        if (this.failure) {
            this.connected = false;
            const error = Object.assign(new Error('Channel closed'), { code: 'ERR_IPC_CHANNEL_CLOSED' });
            if (this.failure === 'sync') throw error;
            process.nextTick(() => callback ? callback(error) : this.emit('error', error));
            return false;
        }
        process.nextTick(() => callback?.(null));
        return !this.backpressure;
    }
    listen() { this.emit('listening', {}); }
    exit(code = 0) {
        if (this.dead) return;
        this.dead = true;
        this.connected = false;
        this.emit('exit', code, null);
    }
}

function subject(runtimeCluster, globals = {}) {
    const planned = [];
    const created = [];
    const logs = [];
    const exitCodes = [];
    const fakeCluster = Object.assign(new EventEmitter(), {
        workers: {},
        fork() {
            const worker = planned.shift();
            assert.ok(worker, 'unexpected worker fork');
            created.push(worker);
            if (worker.process.pid) this.workers[worker.id] = worker;
            worker.on('listening', address => this.emit('listening', worker, address));
            worker.once('exit', (code, signal) => {
                delete this.workers[worker.id];
                this.emit('exit', worker, code, signal);
            });
            return worker;
        },
    });
    const core = {
        global: {},
        display: (...args) => logs.push(args),
        exec: async () => 'bound',
    };
    const fakeOs = { type: () => 'Windows_NT' };
    const context = vm.createContext({
        cluster: runtimeCluster ?? fakeCluster,
        os: fakeOs,
        lCore: core,
        masterVhost: vhostStorage(), fs, path,
        rpc: {
            reject: () => true,
            authenticate: req => { const msg = JSON.parse(req.url.slice(1)); return Math.abs((msg.time ?? 100) - 100) > 5 ? false : msg; },
            readBody: async req => { const chunks = []; if (req[Symbol.asyncIterator]) for await (const chunk of req) chunks.push(chunk); return { body: Buffer.concat(chunks) }; },
        },
        ...globals,
        process: { exit: code => exitCodes.push(code) },
        setTimeout, clearTimeout,
    });
    vm.runInContext(program + exitRegistration, context, { filename: 'master.js' });
    const api = vm.runInContext(`({
        createChildProcess, createRpcListener, resolvePathInside, normalizeArchivePath, startFileWatcher,
        restartWorkers, checkWorkerLost, stopWorker, gracefulStop,
        dispose: () => cluster.removeListener('exit', onWorkerExit),
        get workers() { return workerList; }
    })`, context);
    return {
        ...api,
        workers: api.workers,
        created, logs, core, fakeOs, exitCodes,
        plan: worker => planned.push(worker),
        async create(cpu = 0, worker = new Worker()) {
            planned.push(worker);
            return api.createChildProcess(cpu);
        },
    };
}

function rpcSubject({ format = 'jsonl', chunks = [], readError } = {}) {
    let listener;
    const target = subject(undefined, {
        fs: { promises: { realpath: async value => value } },
        kebab: { LOG_CWD: '/fixture/log' },
        http: { createServer(callback) { listener = callback; return { listen() {} }; } },
        lCrypto: { aesDecrypt: value => value },
        lTime: { stamp: () => 100 },
        lText: {
            parseJson(value) { try { return JSON.parse(value); } catch { return false; } },
            stringifyJson: JSON.stringify,
            parseCsvLine,
        },
        lFs: {
            isFile: async () => true,
            createReadStream: () => Readable.from((async function* () {
                yield* chunks;
                if (readError) throw readError;
            })()),
        },
    });
    target.core.globalConfig = { rpcSecret: 'fixture', logFormat: format };
    target.core.exec = async () => assert.fail('log queries must not invoke shell commands');
    target.createRpcListener();
    target.rpc = async (msg = {}, overrides = {}) => {
        const done = deferred();
        const response = {
            statusCode: 200, headersSent: false, destroyed: false,
            writeHead(status) { this.statusCode = status; this.headersSent = true; },
            end(body) { this.body = body; done.resolve(); },
            destroy() { this.destroyed = true; done.resolve(); },
            ...overrides,
        };
        listener({ socket: {}, url: '/' + JSON.stringify({
            action: 'log', time: 100, hostname: 'fixture', path: '2026/10/21', ...msg,
        }) }, response);
        await done.promise;
        await tick();
        return response;
    };
    return target;
}

async function vhostSubject(t, overrides = {}, secureRpc) {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'kebab-vhost-'));
    const directory = path.join(root, 'vhost');
    await fs.promises.mkdir(directory);
    const old = '{"domains":["old.example"],"root":"old/"}';
    await fs.promises.writeFile(path.join(directory, 'old.json'), old);
    let listener;
    const target = subject(undefined, {
        kebab: { VHOST_CWD: directory + '/' },
        masterVhost: vhostStorage(overrides),
        http: { createServer(callback) { listener = callback; return { listen() {} }; } },
        lCrypto: { aesDecrypt: value => value },
        lTime: { stamp: () => 100 },
        lText: text,
        sRoute: { getPost: postContext.getPost },
        ...(secureRpc ? { rpc: secureRpc } : {}),
    });
    target.core.globalConfig = { rpcSecret: secureRpc ? 'c63f09ad6ddbbd239ba311bd390fec57' : 'fixture' };
    const worker = new Worker();
    await target.create(0, worker);
    target.createRpcListener();
    t.after(async () => {
        target.dispose();
        await fs.promises.rm(root, { recursive: true, force: true });
    });
    return {
        ...target, root, directory, old, worker,
        async rpc(files, options = {}) {
            const request = Readable.from([Buffer.from(options.body ?? JSON.stringify(files))]);
            request.url = '/' + JSON.stringify({ action: 'vhost', time: options.time ?? 100 });
            request.method = options.method ?? 'POST';
            request.socket = { remoteAddress: 'test-client' };
            if (secureRpc) {
                const signedBody = JSON.stringify(files);
                const token = secureRpc.sign({ action: 'vhost' }, target.core.globalConfig.rpcSecret, 'POST', secureRpc.hash(signedBody));
                request.url = '/' + (options.tamper ? (token[0] === 'A' ? 'B' : 'A') + token.slice(1) : token);
            }
            request.headers = { 'content-type': 'application/json' };
            const done = deferred();
            const response = {
                headersSent: false,
                writeHead() { this.headersSent = true; },
                end(body) { this.body = body; done.resolve(); },
                destroy() { done.resolve(); },
            };
            listener(request, response);
            await done.promise;
            request.destroy();
            assert.deepEqual(worker.sent, [], 'vhost updates must not reload or restart workers');
            return response.body;
        },
    };
}

test('vhost authenticates encrypted command, method and complete body before replacing files', async t => {
    const secureRpc = await import(new URL('../../lib/core/rpc.js', import.meta.url).href + '#master-test');
    const target = await vhostSubject(t, {}, secureRpc);
    const files = { 'new.json': '{"domains":["new.example"],"root":"new/"}' };
    assert.equal(await target.rpc(files, { tamper: true }), 'Unauthorized');
    assert.equal(await target.rpc(files, { method: 'GET' }), 'Unauthorized');
    assert.equal(await target.rpc(files, { body: JSON.stringify({ 'new.json': '{}' }) }), 'Unauthorized');
    assert.deepEqual(await fs.promises.readdir(target.directory), ['old.json']);
    assert.equal(await fs.promises.readFile(path.join(target.directory, 'old.json'), 'utf8'), target.old);
    assert.equal(await target.rpc(files), 'Done');
});

const vhostContent = '{"domains":["new.example"],"root":"new/"}';

test('vhost RPC replaces all old files/subdirectories and preserves submitted JSON bytes', async t => {
    const target = await vhostSubject(t);
    await fs.promises.mkdir(path.join(target.directory, 'stale'));
    await fs.promises.writeFile(path.join(target.directory, 'stale', 'ignored.txt'), 'old');
    const files = {
        'new.json': ' \n' + vhostContent + '\n ',
        '站点.json': JSON.stringify([{ domains: ['*.example.com'], root: '${example}', name: '站点', remark: '测试' }]),
    };
    assert.equal(await target.rpc(files), 'Done');
    assert.deepEqual((await fs.promises.readdir(target.directory)).sort(), Object.keys(files).sort());
    for (const [name, content] of Object.entries(files)) {
        assert.equal(await fs.promises.readFile(path.join(target.directory, name), 'utf8'), content);
    }
    assert.deepEqual(await fs.promises.readdir(target.root), ['vhost']);
    assert.equal(await target.rpc(files), 'Done', 'repeating a full update is safe');
});

test('vhost RPC rejects invalid batches before touching the old directory', async t => {
    const target = await vhostSubject(t);
    const invalid = [
        {}, [], null, false, 'not a mapping',
        { '../escape.json': vhostContent },
        { '/absolute.json': vhostContent },
        { 'nested/file.json': vhostContent },
        { 'nested\\file.json': vhostContent },
        { 'drive:file.json': vhostContent },
        { 'null\0.json': vhostContent },
        { 'file.json\n': vhostContent },
        { 'file.txt': vhostContent },
        { 'a.json': vhostContent, 'A.json': vhostContent },
        { 'first.json': vhostContent, 'bad.json': 'not json' },
        { 'bad.json': {} },
        ...['null', 'true', '1', '"text"', '{}', '[null]', '[[{}]]',
            '{"domains":"*","root":"site/"}', '{"domains":[1],"root":"site/"}',
            '{"domains":[],"root":1}', '{"domains":[],"root":"site/","name":1}',
            '{"domains":[],"root":"site/","remark":false}']
            .map(value => ({ 'bad.json': value })),
    ];
    for (const files of invalid) {
        assert.equal(await target.rpc(files), 'Invalid vhost files', JSON.stringify(files));
        assert.equal(await fs.promises.readFile(path.join(target.directory, 'old.json'), 'utf8'), target.old);
        assert.deepEqual(await fs.promises.readdir(target.root), ['vhost']);
    }
    assert.equal(await target.rpc({}, { body: '{broken' }), 'Invalid vhost files');
    assert.equal(await target.rpc({ 'new.json': vhostContent }, { method: 'GET' }), 'Invalid method');
    assert.equal(await target.rpc({ 'new.json': vhostContent }, { time: 90 }), 'Unauthorized');
});

test('vhost RPC can create a missing directory', async t => {
    const target = await vhostSubject(t);
    await fs.promises.rm(target.directory, { recursive: true });
    assert.equal(await target.rpc({ 'new.json': vhostContent }), 'Done');
    assert.equal(await fs.promises.readFile(path.join(target.directory, 'new.json'), 'utf8'), vhostContent);
});

test('vhost RPC rejects a symlink or ordinary file as its target', async t => {
    const target = await vhostSubject(t);
    const outside = path.join(target.root, 'outside');
    await fs.promises.mkdir(outside);
    await fs.promises.writeFile(path.join(outside, 'keep.json'), target.old);
    await fs.promises.rm(target.directory, { recursive: true });
    await fs.promises.symlink(outside, target.directory, 'dir');
    assert.equal(await target.rpc({ 'new.json': vhostContent }), 'Invalid vhost directory');
    assert.deepEqual(await fs.promises.readdir(outside), ['keep.json']);
    await fs.promises.unlink(target.directory);
    await fs.promises.writeFile(target.directory, 'keep');
    assert.equal(await target.rpc({ 'new.json': vhostContent }), 'Invalid vhost directory');
    assert.equal(await fs.promises.readFile(target.directory, 'utf8'), 'keep');
});

test('vhost RPC preserves old files if staging a later file fails', async t => {
    let writes = 0;
    const target = await vhostSubject(t, {
        async writeFile(...args) {
            if (++writes === 2) throw new Error('disk full');
            return fs.promises.writeFile(...args);
        },
    });
    assert.equal(await target.rpc({ 'first.json': vhostContent, 'second.json': vhostContent }), 'Failed to replace vhost directory');
    assert.equal(await fs.promises.readFile(path.join(target.directory, 'old.json'), 'utf8'), target.old);
    assert.deepEqual(await fs.promises.readdir(target.root), ['vhost']);
});

test('vhost RPC restores the old directory after a failed switch and accepts a retry', async t => {
    let renames = 0;
    const target = await vhostSubject(t, {
        async rename(...args) {
            if (++renames === 2) throw new Error('rename failed');
            return fs.promises.rename(...args);
        },
    });
    assert.equal(await target.rpc({ 'new.json': vhostContent }), 'Failed to replace vhost directory');
    assert.equal(await fs.promises.readFile(path.join(target.directory, 'old.json'), 'utf8'), target.old);
    assert.deepEqual(await fs.promises.readdir(target.root), ['vhost']);
    assert.equal(await target.rpc({ 'new.json': vhostContent }), 'Done');
});

test('vhost RPC retains and identifies the backup if restoring the old directory also fails', async t => {
    let renames = 0;
    const target = await vhostSubject(t, {
        async rename(...args) {
            if (++renames > 1) throw new Error('rename failed');
            return fs.promises.rename(...args);
        },
    });
    const response = await target.rpc({ 'new.json': vhostContent });
    assert.ok(response.startsWith('Failed to restore vhost directory; backup: '));
    const backup = response.slice(response.indexOf('; backup: ') + '; backup: '.length);
    assert.equal(await fs.promises.readFile(path.join(backup, 'old.json'), 'utf8'), target.old);
});

test('vhost RPC serializes concurrent updates without mixing batches', async t => {
    const entered = deferred();
    const release = deferred();
    const writes = [];
    const target = await vhostSubject(t, {
        async writeFile(...args) {
            writes.push(path.basename(args[0]));
            if (writes.length === 1) {
                entered.resolve();
                await release.promise;
            }
            return fs.promises.writeFile(...args);
        },
    });
    const first = target.rpc({ 'first.json': vhostContent });
    await entered.promise;
    const second = target.rpc({ 'second.json': vhostContent });
    await tick();
    assert.deepEqual(writes, ['first.json']);
    release.resolve();
    assert.deepEqual(await Promise.all([first, second]), ['Done', 'Done']);
    assert.deepEqual(await fs.promises.readdir(target.directory), ['second.json']);
    assert.deepEqual(await fs.promises.readdir(target.root), ['vhost']);
});

test('CSV parsing preserves commas, escaped quotes, Unicode and empty fields', () => {
    assert.deepEqual(parseCsvLine('"a,b","say ""你好""",,tail,'), ['a,b', 'say "你好"', '', 'tail', '']);
    assert.deepEqual(parseCsvLine(''), ['']);
});

for (const format of ['jsonl', 'csv']) {
    test(`${format} log pagination and literal search share a chunk-safe scan`, async () => {
        const rows = format === 'jsonl'
            ? ['{"id":1,"text":"needle"}', '{"id":2,"text":"needle, quoted"}', '{"id":3,"text":"other"}']
            : ['1,needle', '2,"needle, quoted"', '3,other'];
        const content = (format === 'csv' ? 'id,needle\n' : '') + rows.join('\n') + '\n';
        const target = rpcSubject({ format, chunks: [content.slice(0, 5), content.slice(5, 22), content.slice(22)] });
        const expected = format === 'jsonl'
            ? [{ id: 1, text: 'needle' }, { id: 2, text: 'needle, quoted' }]
            : [['1', 'needle'], ['2', 'needle, quoted']];
        for (const [msg, list, total] of [
            [{ offset: 1, limit: 1 }, [expected[1]], 3],
            [{ search: 'needle', offset: 1, limit: 1 }, [expected[1]], 2],
            [{ search: 'missing' }, [], 0],
            [{ offset: 10 }, [], 3],
            [{ search: 'needle\nother', limit: 0 }, [expected[0]], 3],
            [{ search: 'needle\n', limit: 1 }, [expected[0]], 3],
        ]) {
            const response = await target.rpc(msg);
            assert.equal(response.statusCode, 200);
            assert.deepEqual(JSON.parse(response.body), { result: 1, list, total });
        }
    });

    test(`${format} log includes a final line without a newline`, async () => {
        const target = rpcSubject({ format, chunks: [format === 'csv' ? 'id,text\n1,last' : '{"id":1}'] });
        const response = await target.rpc();
        assert.deepEqual(JSON.parse(response.body), {
            result: 1, list: format === 'csv' ? [['1', 'last']] : [{ id: 1 }], total: 1,
        });
    });
}

test('malformed JSON preserves the existing searched and unsearched page boundaries', async () => {
    const target = rpcSubject({ chunks: ['broken\n{"id":1}\n{"id":2}\n'] });
    assert.deepEqual(JSON.parse((await target.rpc({ limit: 1 })).body), { result: 1, list: [{ id: 1 }], total: 3 });
    assert.deepEqual(JSON.parse((await target.rpc({ search: 'broken\nid', limit: 1 })).body), { result: 1, list: [], total: 3 });
});

test('log validation rejects invalid pagination/search and enforces the result limit', async () => {
    const target = rpcSubject({ chunks: ['{"id":1}\n'.repeat(1002)] });
    assert.equal((await target.rpc({ offset: -1 })).body, 'Invalid offset');
    assert.equal((await target.rpc({ search: 'x'.repeat(501) })).body, 'Invalid search');
    assert.equal((await target.rpc({ search: '\0' })).body, 'Invalid search');
    assert.equal(JSON.parse((await target.rpc()).body).list.length, 100);
    assert.equal(JSON.parse((await target.rpc({ limit: 2000 })).body).list.length, 1000);
});

test('log read failures terminate RPC with 500 instead of reporting an empty success', async () => {
    for (const search of [undefined, 'id']) {
        const error = Object.assign(new Error('disk failure'), { code: 'EIO' });
        const target = rpcSubject({ chunks: ['{"id":1}\n'], readError: error });
        const response = await target.rpc({ search });
        assert.equal(response.statusCode, 500);
        assert.equal(response.body, 'Failed');
        assert.equal(target.logs[0][1], error);
    }
});

test('RPC failure after headers destroys the response without writing another header', async () => {
    const target = rpcSubject({ readError: new Error('disk failure') });
    const response = await target.rpc({}, { headersSent: true, writeHead() { assert.fail('headers already sent'); } });
    assert.equal(response.destroyed, true);
    assert.equal(response.body, undefined);
});

test('ls RPC checks real filesystem boundaries before reading directories', async t => {
    const base = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'kebab-ls-'));
    const root = path.join(base, 'root');
    const outside = path.join(base, 'root-other');
    await fs.promises.mkdir(path.join(root, 'safe'), { recursive: true });
    await fs.promises.mkdir(outside);
    await fs.promises.writeFile(path.join(root, 'safe', 'inside.txt'), 'inside');
    await fs.promises.writeFile(path.join(outside, 'private.txt'), 'outside');
    await fs.promises.symlink(outside, path.join(root, 'escape'), 'dir');
    await fs.promises.symlink(path.join(root, 'safe'), path.join(root, 'alias'), 'dir');
    const rootAlias = path.join(base, 'root-alias');
    await fs.promises.symlink(root, rootAlias, 'dir');
    let listener;
    const reads = [];
    const secureRpc = await import(new URL('../../lib/core/rpc.js', import.meta.url).href + '#ls-test');
    const target = subject(undefined, {
        kebab: { ROOT_CWD: rootAlias + '/' },
        rpc: secureRpc,
        http: { createServer(callback) { listener = callback; return { listen() {} }; } },
        lText: text,
        lFs: { readDir: async (directory, encoding) => {
            reads.push(directory);
            return fs.promises.readdir(directory, { withFileTypes: true, encoding });
        } },
    });
    target.core.globalConfig = { rpcSecret: 'c63f09ad6ddbbd239ba311bd390fec57' };
    target.createRpcListener();
    t.after(async () => {
        target.dispose();
        await fs.promises.rm(base, { recursive: true, force: true });
    });
    async function list(input) {
        const request = Readable.from([]);
        request.url = '/' + secureRpc.sign({ action: 'ls', path: input }, target.core.globalConfig.rpcSecret);
        request.method = 'GET';
        request.socket = { remoteAddress: 'ls-test' };
        const done = deferred();
        const response = {
            end(body) { this.body = body; done.resolve(); },
            writeHead(status) { this.statusCode = status; },
        };
        listener(request, response);
        await done.promise;
        return response.body;
    }
    for (const input of ['..', '../', 'safe/../..', '../root-other', 'escape', 'escape/', 'escape/missing', '..\\root-other', 'C:/outside', 'safe\0']) {
        assert.equal(await list(input), 'Invalid path', input);
    }
    assert.deepEqual(reads, [], 'rejected paths must not reach readDir');
    for (const input of ['safe', '/safe/', 'safe/../safe', 'alias']) {
        const result = JSON.parse(await list(input));
        assert.equal(result.result, 1);
        assert.deepEqual(result.data.map(item => item.name), ['inside.txt']);
    }
    for (const input of ['', '/', '.', 'safe/..']) {
        assert.equal(JSON.parse(await list(input)).result, 1, input);
        assert.equal(reads.at(-1), root);
    }
});

test('path resolution allows missing descendants but rejects traversal and symlink escape', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kebab-master-path-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.mkdirSync(path.join(root, 'safe'));
    fs.symlinkSync(os.tmpdir(), path.join(root, 'outside'));
    const target = subject();
    assert.equal(await target.resolvePathInside(root, 'safe/new/file'), path.join(root, 'safe/new/file'));
    assert.equal(await target.resolvePathInside(root, '../escape'), null);
    assert.equal(await target.resolvePathInside(root, 'outside/new/file'), null);
});

test('path resolution only treats ENOENT as a missing path and rejects dangling symlinks', async t => {
    for (const code of ['ENOENT', 'EACCES', 'EIO', 'ENOTDIR']) {
        const error = Object.assign(new Error(code), { code });
        const target = subject(undefined, { fs: { promises: {
            realpath: async value => {
                if (value === '/fixture') return value;
                throw error;
            },
            lstat: async () => { throw error; },
        } } });
        assert.equal(await target.resolvePathInside('/fixture', 'new/file'), code === 'ENOENT' ? '/fixture/new/file' : null);
        assert.equal(target.logs.length, code === 'ENOENT' ? 0 : 1);
    }
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kebab-master-dangling-'));
    const root = path.join(base, 'root');
    const outsideTarget = path.join(base, 'outside-new.js');
    fs.mkdirSync(path.join(root, 'app'), { recursive: true });
    fs.symlinkSync(outsideTarget, path.join(root, 'app', 'dangling.js'));
    t.after(() => fs.rmSync(base, { recursive: true, force: true }));
    const target = subject();
    assert.equal(await target.resolvePathInside(root, 'app/dangling.js'), null);
});

test('archive normalization has one validation boundary for safe relative paths', () => {
    const target = subject();
    for (const value of ['foo/bar.txt', '/foo/bar.txt', '\\foo\\bar.txt']) {
        assert.equal(target.normalizeArchivePath(value), '/foo/bar.txt');
    }
    for (const value of ['', '/', 'a//b', 'a/', './a', 'a/../b', '../a', 'C:/a', 'a\0b']) {
        assert.equal(target.normalizeArchivePath(value), null, value);
    }
});

test('HMR reports directory scan and outer setup failures', async () => {
    const dirs = { WWW_CWD: '/www', IND_CWD: '/ind', LIB_CWD: '/lib', MOD_CWD: '/mod' };
    const error = Object.assign(new Error('disk failure'), { code: 'EIO' });
    const target = subject(undefined, {
        kebab: dirs,
        lFs: { isDir: async () => true },
        fs: { promises: { readdir: async () => { throw error; } }, watch: () => new EventEmitter() },
    });
    target.core.globalConfig = { debug: true };
    target.startFileWatcher();
    await tick();
    assert.equal(target.logs.filter(([message]) => message.startsWith('[HMR] Cannot scan directory:')).length, 4);
    const failed = subject(undefined, {
        kebab: dirs,
        lFs: { isDir: async () => { throw error; } },
    });
    failed.core.globalConfig = { debug: true };
    failed.startFileWatcher();
    await tick();
    assert.equal(failed.logs.filter(([message]) => message.startsWith('[HMR] Cannot watch directory:')).length, 4);
});

test('concurrent restart requests share one replacement and stop the old worker only after readiness', async () => {
    const target = subject();
    const old = await target.create();
    const replacement = new Worker();
    target.plan(replacement);
    const first = target.restartWorkers();
    const second = target.restartWorkers();
    assert.equal(first, second);
    await tick();
    assert.equal(target.created.length, 2);
    assert.equal(old.sent.length, 0);
    replacement.listen();
    await Promise.all([first, second]);
    assert.equal(old.sent.filter(msg => msg.action === 'stop').length, 1);
    assert.deepEqual(Object.keys(target.workers), [String(replacement.process.pid)]);
    old.exit(1);
    await tick();
    assert.equal(target.created.length, 2, 'retired-worker exit must not fork an extra replacement');
});

test('an old worker exiting during replacement neither crashes nor duplicates its CPU slot', async () => {
    const target = subject();
    const old = await target.create();
    const replacement = new Worker();
    target.plan(replacement);
    const pending = target.restartWorkers();
    await tick();
    old.exit(1);
    replacement.listen();
    await pending;
    await tick();
    assert.equal(target.created.length, 2);
    assert.equal(old.sent.length, 0, 'closed IPC must not be used');
    assert.deepEqual(Object.keys(target.workers), [String(replacement.process.pid)]);
});

test('heartbeat checks skip a running restart', async () => {
    const target = subject();
    const old = await target.create();
    target.workers[old.process.pid].hbtime -= 60_000;
    const replacement = new Worker();
    target.plan(replacement);
    const pending = target.restartWorkers();
    await tick();
    await target.checkWorkerLost();
    assert.equal(target.created.length, 2);
    assert.equal(old.sent.length, 0);
    replacement.listen();
    await pending;
});

test('restart waits for an in-flight heartbeat recovery and snapshots its replacement', async () => {
    const target = subject();
    const old = await target.create();
    target.workers[old.process.pid].hbtime -= 60_000;
    const recovered = new Worker();
    const replacement = new Worker();
    const gate = deferred();
    target.fakeOs.type = () => 'Linux';
    target.core.exec = () => gate.promise;
    target.plan(recovered);
    target.plan(replacement);
    const recovery = target.checkWorkerLost();
    const repeatedRecovery = target.checkWorkerLost();
    const restart = target.restartWorkers();
    await tick();
    assert.equal(target.created.length, 2);
    old.exit(1);
    recovered.listen();
    gate.resolve('bound');
    await Promise.all([recovery, repeatedRecovery]);
    await tick();
    assert.equal(target.created.length, 3);
    replacement.listen();
    await restart;
    await tick();
    assert.equal(old.sent.length, 1);
    assert.equal(recovered.sent.length, 1);
    assert.deepEqual(Object.keys(target.workers), [String(replacement.process.pid)]);
});

test('worker error listener is installed before CPU binding finishes', async () => {
    const target = subject();
    const gate = deferred();
    target.fakeOs.type = () => 'Linux';
    target.core.exec = () => gate.promise;
    const worker = new Worker();
    const pending = target.create(0, worker);
    assert.doesNotThrow(() => worker.emit('error', new Error('fixture IPC error')));
    gate.resolve('bound');
    await pending;
    assert.equal(target.logs.filter(args => String(args[0]).endsWith('error.')).length, 1);
});

test('full stop also waits for retired workers that are still draining', async () => {
    const target = subject();
    const old = await target.create();
    const replacement = new Worker();
    target.plan(replacement);
    const restart = target.restartWorkers();
    await tick();
    replacement.listen();
    await restart;
    assert.equal(target.workers[old.process.pid], undefined);
    let stopped = false;
    const stop = target.gracefulStop().then(() => { stopped = true; });
    assert.equal(old.sent.at(-1).waitForever, true);
    replacement.exit(0);
    await tick();
    assert.equal(stopped, false, 'master must wait for the retired worker too');
    old.exit(0);
    await stop;
    assert.deepEqual(target.exitCodes, [0]);
});

for (const failure of ['async', 'sync']) {
    test(`IPC ${failure} failure during stop is contained and falls back to SIGTERM`, async () => {
        const target = subject();
        const worker = new Worker();
        worker.failure = failure;
        await target.stopWorker(worker);
        assert.deepEqual(worker.signals, ['SIGTERM']);
        assert.equal(target.logs.length, 1);
    });
}

test('disconnected and dead workers are skipped; backpressure is not mistaken for send failure', async () => {
    const target = subject();
    const disconnected = new Worker();
    disconnected.connected = false;
    await target.stopWorker(disconnected);
    assert.equal(disconnected.sent.length, 0);
    assert.deepEqual(disconnected.signals, ['SIGTERM']);
    const dead = new Worker();
    dead.exit(0);
    await target.stopWorker(dead);
    assert.equal(dead.sent.length, 0);
    assert.equal(dead.signals.length, 0);
    const buffered = new Worker();
    buffered.backpressure = true;
    const stop = target.stopWorker(buffered);
    await tick();
    assert.equal(buffered.sent.length, 1);
    assert.equal(buffered.signals.length, 0);
    buffered.exit(0);
    await stop;
});

for (const msg of [
    { action: 'global', key: 'fixture', data: 1 },
    { action: 'ws-broadcast', channel: 'fixture', data: 1 },
]) {
    test(`${msg.action} forwarding contains asynchronous recipient IPC failures`, async () => {
        const target = subject();
        const sender = await target.create(0);
        const recipient = await target.create(1);
        recipient.failure = 'async';
        sender.emit('message', msg);
        await tick();
        assert.equal(recipient.sent.length, 1);
        assert.equal(target.logs.length, 1);
        assert.equal(recipient.signals.length, 0);
    });
}

test('real Node IPC closing between connection check and send does not crash the master', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kebab-master-ipc-'));
    const filename = path.join(dir, 'worker.cjs');
    fs.writeFileSync(filename, "setInterval(() => {}, 1000); process.send('ready');");
    const cp = fork(filename, [], { execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
    t.after(() => {
        if (cp.exitCode === null && cp.signalCode === null) cp.kill();
        fs.rmSync(dir, { recursive: true, force: true });
    });
    await once(cp, 'message');
    const worker = new cluster.Worker({ id: 1, process: cp });
    cp.once('exit', (code, signal) => worker.emit('exit', code, signal));
    const send = worker.send.bind(worker);
    worker.send = (message, callback) => {
        cp.disconnect();
        return send(message, callback);
    };
    const exited = once(cp, 'exit');
    const target = subject();
    await target.stopWorker(worker);
    assert.deepEqual(await exited, [null, 'SIGTERM']);
    assert.equal(target.logs.length, 1);
    assert.equal(target.logs[0][1].code, 'ERR_IPC_CHANNEL_CLOSED');
});

test('real cluster coalesces restarts and drains an active HTTP request before retiring its worker', { timeout: 5000 }, async t => {
    // Fail before starting supervised workers when the sandbox forbids listening.
    await new Promise((resolve, reject) => {
        const probe = http.createServer();
        probe.once('error', reject);
        probe.listen(0, '127.0.0.1', () => probe.close(resolve));
    });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kebab-master-cluster-'));
    const filename = path.join(dir, 'worker.cjs');
    fs.writeFileSync(filename, `
        const http = require('node:http');
        const server = http.createServer((req, res) => {
            if (req.url === '/slow') {
                process.send({ action: 'request-started' });
                setTimeout(() => res.end(String(process.pid)), 150);
                return;
            }
            res.end(String(process.pid));
        });
        process.on('message', msg => {
            if (msg.action === 'stop') server.close(() => process.exit(0));
        });
        server.listen(0, '127.0.0.1');
    `);
    const previous = { ...cluster.settings };
    const forked = [];
    const onFork = worker => forked.push(worker);
    cluster.on('fork', onFork);
    cluster.setupPrimary({ exec: filename, execArgv: [], args: [] });
    const target = subject(cluster);
    t.after(async () => {
        const stop = target.gracefulStop();
        for (const worker of Object.values(cluster.workers)) {
            if (worker && !worker.isDead()) worker.process.kill('SIGKILL');
        }
        await stop;
        target.dispose();
        cluster.removeListener('fork', onFork);
        cluster.setupPrimary({ ...previous, exec: previous.exec ?? process.argv[1] });
        fs.rmSync(dir, { recursive: true, force: true });
    });
    const listening = once(cluster, 'listening');
    const old = await target.createChildProcess(0);
    const [, address] = await listening;
    const request = route => new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port: address.port, path: route, agent: false }, res => {
            let body = '';
            res.setEncoding('utf8');
            res.on('data', chunk => { body += chunk; });
            res.on('end', () => resolve(body));
            res.on('error', reject);
        }).on('error', reject);
    });
    const started = once(old, 'message');
    const inFlight = request('/slow');
    await started;
    const retired = once(old, 'exit');
    await Promise.all([target.restartWorkers(), target.restartWorkers()]);
    assert.equal(forked.length, 2);
    const [entry] = Object.values(target.workers);
    assert.notEqual(entry.worker.process.pid, old.process.pid);
    assert.equal(await inFlight, String(old.process.pid));
    assert.deepEqual(await retired, [0, null]);
    assert.equal(await request('/'), String(entry.worker.process.pid));
    await target.gracefulStop();
    assert.equal(Object.keys(cluster.workers).length, 0);
    assert.deepEqual(target.exitCodes, [0]);
});

async function codeSubject(t, { failWrite, failDir, config = '0', readConfig = true } = {}) {
    let listener;
    const writes = [];
    const removed = [];
    const entries = { '/ctr/first.js': 'first', '/ctr/second.js': 'second' };
    const target = subject(undefined, {
        Buffer,
        fs: { promises: {
            realpath: async value => value,
            unlink: async value => removed.push(value),
        } },
        kebab: { ROOT_CWD: '/fixture/', CONF_CWD: '/fixture/conf/', FTMP_CWD: '/fixture/tmp/' },
        http: { createServer(callback) { listener = callback; return { listen() {} }; } },
        rpc: {
            authenticate: () => ({ action: 'code', path: 'app', strict: '0', config }),
            readBody: async () => ({ file: '/fixture/tmp/upload.zip' }),
        },
        lTime: { format: () => '20261116170000' },
        lText: text,
        lZip: { get: async () => ({
            readDir: () => Object.keys(entries).map(() => ({ uncompressedSize: 5 })),
            getList: async () => entries,
        }) },
        lFs: {
            isDir: async value => value !== failDir,
            mkdir: async () => false,
            isFile: async value => value === '/fixture/app/kebab.json',
            getContent: async value => value.endsWith('.zip') ? Buffer.from('zip')
                : readConfig ? '{"set":{"staticVer": "old"},"staticVer": "old"}' : false,
            putContent: async (value, content) => {
                writes.push({ path: value, content });
                return value !== failWrite;
            },
        },
    });
    target.core.globalConfig = {};
    target.createRpcListener();
    t.after(() => target.dispose());
    const done = deferred();
    listener({ method: 'POST' }, {
        headersSent: false,
        writeHead() {},
        end: body => done.resolve(body),
    });
    const result = await done.promise;
    await tick();
    assert.deepEqual(target.logs, [], 'expected failures must not throw');
    assert.deepEqual(removed, ['/fixture/tmp/upload.zip']);
    return { result, writes };
}

test('code write failure stops deployment and returns the failed path', async t => {
    const target = await codeSubject(t, { failWrite: '/fixture/app/ctr/first.js', config: '1' });
    assert.equal(target.result, 'Failed to write file: /fixture/app/ctr/first.js');
    assert.deepEqual(target.writes.map(item => item.path), ['/fixture/app/ctr/first.js']);
});

for (const failDir of ['/fixture/app/', '/fixture/app/ctr']) {
    test(`code directory failure stops deployment: ${failDir}`, async t => {
        const target = await codeSubject(t, { failDir });
        assert.equal(target.result, `Failed to create directory: ${failDir}`);
        assert.equal(target.writes.length, 0);
    });
}

for (const [config, file] of [['1', '/fixture/app/kebab.json'], ['2', '/fixture/conf/config.json']]) {
    test(`code config write failure is reported: ${config}`, async t => {
        const target = await codeSubject(t, { config, failWrite: file });
        assert.equal(target.result, `Failed to write file: ${file}`);
        assert.equal(target.writes.length, 3);
    });
    test(`code config read failure is reported: ${config}`, async t => {
        const target = await codeSubject(t, { config, readConfig: false });
        assert.equal(target.result, `Failed to read file: ${file}`);
    });
    test(`code returns Done only after files and config are written: ${config}`, async t => {
        const target = await codeSubject(t, { config });
        assert.equal(target.result, 'Done');
        assert.equal(target.writes.length, 3);
        assert.match(target.writes[2].content, /20261116170000/);
    });
}

async function codeSyncSubject(t, overrides = {}) {
    const temporary = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'kebab-code-sync-'));
    t.after(() => fs.promises.rm(temporary, { recursive: true, force: true }));
    const root = await fs.promises.realpath(temporary);
    let listener;
    let id = 0;
    const target = subject(undefined, {
        Buffer,
        kebab: { ROOT_CWD: root + '/', FTMP_CWD: root + '/' },
        http: { createServer(callback) { listener = callback; return { listen() {} }; } },
        rpc: {
            authenticate: req => req.command,
            readBody: async (req, _hash, _dir, upload) => {
                assert.equal(upload, true);
                req.received?.();
                return { file: req.file };
            },
        },
        lText: text,
        lZip: zipStorage,
        lFs: { ...fileStorage, ...overrides },
    });
    target.core.globalConfig = {};
    target.createRpcListener();
    t.after(() => target.dispose());
    return {
        root,
        async put(file, contents = 'old') {
            const target = path.join(root, file);
            await fs.promises.mkdir(path.dirname(target), { recursive: true });
            await fs.promises.writeFile(target, contents);
        },
        async deploy(files, fullDirs, target = '', received) {
            const zip = await zipStorage.get();
            for (const name of files) {
                if (name.endsWith('/')) {
                    zip.putContent(name + 'placeholder', 'new');
                    zip.unlink(name + 'placeholder');
                }
                else {
                    zip.putContent(name, 'new');
                }
            }
            const file = path.join(root, `upload-${++id}.zip`);
            await fs.promises.writeFile(file, await zip.generate({ type: 'nodebuffer' }));
            const done = deferred();
            listener({
                method: 'POST', file, received,
                command: { action: 'code', path: target, strict: '0', config: '0', fullDirs },
            }, {
                headersSent: false,
                writeHead() {},
                end: value => done.resolve(value),
            });
            return done.promise;
        },
        async read(file) {
            try {
                return await fs.promises.readFile(path.join(root, file), 'utf8');
            }
            catch (error) {
                if (error.code !== 'ENOENT') throw error;
                return null;
            }
        },
    };
}

test('code sync clears stale files only in the selected publish directories', async t => {
    const target = await codeSyncSubject(t);
    const development = ['local.ts', 'ui.tsx', 'style.scss', 'main.js.map', 'AGENTS.md', '.gitignore', '.DS_Store']
        .map(name => 'app/ctr/' + name);
    const removed = [
        'app/ctr/old.js', 'app/ctr/nested/old.js', 'app/stc/old.js',
        'app/ctr/abox/example.js', 'app/ctr/packed/index.js',
        'app/ctr/.vscode/settings.json', 'app/ctr/coverage/lcov.info',
        ...development,
    ];
    const kept = [
        'app/ctr/config.json', 'app/ctr/abox/config.json', 'app/ctr/abox/node_modules/local.js',
        'app/lib/old.js', 'app-other/ctr/old.js', 'external/old.js',
    ];
    for (const file of [...removed, ...kept]) await target.put(file);
    const aboxLink = path.join(target.root, 'app/ctr/abox/link');
    await fs.promises.symlink(path.join(target.root, 'external'), aboxLink);
    await fs.promises.symlink(path.join(target.root, 'external'), path.join(target.root, 'app/ctr/link'));
    const files = ['app/ctr/main.js', 'app/ctr/packed.cga', 'app/stc/main.js', 'app/lib/main.js'];
    const archive = [...files, ...development, 'app/ctr/packed/source.js', 'app/ctr/.vscode/incoming.json'];
    assert.equal(await target.deploy(archive, undefined), 'Done');
    for (const file of development) assert.equal(await target.read(file), 'old', file);
    assert.equal(await target.read('app/ctr/packed/source.js'), null);
    assert.equal(await target.read('app/ctr/.vscode/incoming.json'), null);
    const result = await target.deploy(archive, ['app/ctr/', 'app/ctr/nested/', 'app/stc/']);
    assert.equal(result, 'Done');
    for (const file of removed) assert.equal(await target.read(file), null, file);
    for (const file of kept) assert.equal(await target.read(file), 'old', file);
    assert.equal((await fs.promises.lstat(aboxLink)).isSymbolicLink(), true);
    for (const file of files) assert.equal(await target.read(file), 'new', file);
    assert.equal(await target.deploy(files, ['app/ctr/', 'app/stc/']), 'Done');
});

test('WhoRU full sync clears old abox contents even if the ZIP includes filtered entries', async t => {
    const target = await codeSyncSubject(t);
    const project = 'www/brc-app.com/whoru/';
    await target.put(project + 'kebab.json', '{}');
    await target.put(project + 'abox/test/old.ts');
    await target.put(project + 'ctr/ABOX/old.sql');
    await target.put(project + 'node_modules/abox/keep.js');
    await target.put(project + 'backup/old.js');
    await target.put(project + 'backup/legacy/old.js');
    await target.put(project + 'backup/abox/old.sql');
    await target.put(project + 'legacy/config.json');
    await target.put(project + 'legacy/old.ts');
    await target.put('sibling/abox/keep.js');
    const files = ['ctr/index.js', 'ws/tr.js', 'mod/item.js', 'abox/test/incoming.js', 'abox/test.cga', 'backup/legacy.cga']
        .map(file => project + file);
    assert.equal(await target.deploy(files, undefined, '/'), 'Done');
    assert.equal(await target.read(project + 'ws/tr.js'), 'new');
    assert.equal(await target.read(project + 'mod/item.js'), 'new');
    assert.equal(await target.read(project + 'abox/test/incoming.js'), null);
    assert.equal(await target.read(project + 'abox/test/old.ts'), 'old');
    assert.equal(await target.deploy(files, [project], '/'), 'Done');
    for (const dir of ['abox', 'ctr/ABOX', 'backup']) {
        await assert.rejects(fs.promises.lstat(path.join(target.root, project, dir)), { code: 'ENOENT' });
    }
    assert.equal(await target.read(project + 'legacy/old.ts'), null);
    for (const file of [project + 'node_modules/abox/keep.js', project + 'legacy/config.json', 'sibling/abox/keep.js']) {
        assert.equal(await target.read(file), 'old');
    }
    for (const file of [project + 'ctr/index.js', project + 'ws/tr.js', project + 'mod/item.js']) {
        assert.equal(await target.read(file), 'new');
    }
    await target.put(project + 'abox/old.sql');
    assert.equal(await target.deploy([files[0]], [project], '/'), 'Done');
    await assert.rejects(fs.promises.lstat(path.join(target.root, project, 'abox')), { code: 'ENOENT' });
});

test('code sync accepts a non-root target itself and keeps overlay as the default', async t => {
    const target = await codeSyncSubject(t);
    await target.put('aa/bb/obsolete.js');
    await target.put('aa/sibling/obsolete.js');
    assert.equal(await target.deploy(['index.js'], undefined, 'aa/bb'), 'Done');
    assert.equal(await target.read('aa/bb/obsolete.js'), 'old');
    assert.equal(await target.deploy(['index.js'], ['.'], 'aa/bb'), 'Done');
    assert.equal(await target.read('aa/bb/obsolete.js'), null);
    assert.equal(await target.read('aa/sibling/obsolete.js'), 'old');
});

test('code sync removes omitted empty subdirectories from the inside out', async t => {
    const target = await codeSyncSubject(t);
    const pathInFixture = name => path.join(target.root, 'app/ctr', name);
    for (const directory of ['x/nested', 'keep', 'abox']) {
        await fs.promises.mkdir(pathInFixture(directory), { recursive: true });
    }
    await target.put('app/ctr/old/nested/unused.js');
    await target.put('app/ctr/local/config.json');
    await fs.promises.symlink(pathInFixture('keep'), pathInFixture('link'));
    const result = await target.deploy(['app/ctr/index.js', 'app/ctr/keep/'], ['app/ctr']);
    assert.equal(result, 'Done');
    for (const directory of ['x', 'old', 'abox']) {
        await assert.rejects(fs.promises.lstat(pathInFixture(directory)), { code: 'ENOENT' });
    }
    for (const directory of ['', 'keep', 'local']) {
        assert.equal((await fs.promises.lstat(pathInFixture(directory))).isDirectory(), true, directory);
    }
    assert.equal((await fs.promises.lstat(pathInFixture('link'))).isSymbolicLink(), true);
});

test('code sync rejects root, protected, invalid, linked and empty scopes before writing', async t => {
    const target = await codeSyncSubject(t);
    await target.put('app/ctr/obsolete.js');
    await fs.promises.symlink(path.join(target.root, 'app'), path.join(target.root, 'alias'));
    for (const scope of ['.', '/', 'conf/', 'app/../app/', 'alias/ctr/']) {
        assert.equal(await target.deploy(['app/ctr/index.js'], [scope]), 'Invalid code sync directories', scope);
    }
    assert.equal(await target.deploy(['ctr/index.js'], ['ctr'], 'alias'), 'Invalid code sync target');
    assert.equal(await target.deploy(['app/ctr/index.ts', 'app/ctr/config.json'], ['app/ctr']),
        'No deployable files in code sync directory: app/ctr/');
    assert.equal(await target.read('app/ctr/obsolete.js'), 'old');
    assert.equal(await target.read('app/ctr/index.js'), null);
    assert.equal(await target.read('app/ctr/config.json'), null);
});

test('code sync keeps stale files on write failure and reports failed cleanup paths', async t => {
    let failWrite = true;
    let failRemove = true;
    const target = await codeSyncSubject(t, {
        putContent: (file, value) => file.endsWith('/last.js') && failWrite ? false : fileStorage.putContent(file, value),
        unlink: file => failRemove ? false : fileStorage.unlink(file),
    });
    await target.put('app/ctr/old.js');
    await target.put('app/ctr/abox/obsolete.ts');
    const files = ['app/ctr/first.js', 'app/ctr/last.js'];
    assert.equal(await target.deploy(files, ['app/ctr']), `Failed to write file: ${target.root}/app/ctr/last.js`);
    assert.equal(await target.read('app/ctr/first.js'), 'new');
    assert.equal(await target.read('app/ctr/old.js'), 'old');
    assert.equal(await target.read('app/ctr/abox/obsolete.ts'), 'old');
    failWrite = false;
    assert.equal(await target.deploy(files, ['app/ctr']), `Failed to remove stale code file: ${target.root}/app/ctr/old.js`);
    assert.equal(await target.read('app/ctr/last.js'), 'new');
    assert.equal(await target.read('app/ctr/old.js'), 'old');
    failRemove = false;
    assert.equal(await target.deploy(files, ['app/ctr']), 'Done');
    assert.equal(await target.read('app/ctr/abox/obsolete.ts'), null);
    assert.equal(await target.read('app/ctr/old.js'), null);
});

test('code sync finishes cleanup before a concurrent overlay writes into the same directory', async t => {
    const syncStarted = deferred();
    const resumeSync = deferred();
    const overlayReceived = deferred();
    const target = await codeSyncSubject(t, {
        async putContent(file, content) {
            if (file.endsWith('/sync.js')) {
                syncStarted.resolve();
                await resumeSync.promise;
            }
            return fileStorage.putContent(file, content);
        },
    });
    await target.put('app/ctr/stale.js');
    const sync = target.deploy(['app/ctr/sync.js'], ['app/ctr']);
    await syncStarted.promise;
    const overlay = target.deploy(['app/ctr/stale.js'], undefined, '', overlayReceived.resolve);
    await overlayReceived.promise;
    try {
        await tick();
        assert.equal(await target.read('app/ctr/stale.js'), 'old');
    }
    finally {
        resumeSync.resolve();
    }
    assert.equal(await sync, 'Done');
    assert.equal(await overlay, 'Done');
    assert.equal(await target.read('app/ctr/stale.js'), 'new');
});

test('code sync blocks symlinks inside sync directories while keeping overlay behavior outside', async t => {
    const target = await codeSyncSubject(t);
    await target.put('shared/keep.js');
    await target.put('app/ctr/old.js');
    await fs.promises.symlink(path.join(target.root, 'shared'), path.join(target.root, 'app/ctr/link'));
    await fs.promises.symlink(path.join(target.root, 'shared'), path.join(target.root, 'other-link'));
    assert.equal(
        await target.deploy(['app/ctr/main.js', 'app/ctr/link/a.js'], ['app/ctr']),
        'Invalid archive directory'
    );
    assert.equal(
        await target.deploy(['app/ctr/main.js', 'other-link/extra.js'], ['app/ctr']),
        'Done'
    );
    assert.equal(await target.read('app/ctr/old.js'), null);
    assert.equal(await target.read('app/ctr/main.js'), 'new');
    assert.equal(await target.read('shared/extra.js'), 'new');
    assert.equal(await target.read('shared/keep.js'), 'old');
});

test('code upload enforces root-relative exclusion, conf protection, and project whitelist across subdirectory targets', async t => {
    const target = await codeSyncSubject(t);
    await target.put('conf/config.json', '{"rpcSecret":"keep"}');
    await target.put('www/app/kebab.json', '{}');

    // 1. Subdirectory target "conf" must not overwrite conf/config.json
    assert.equal(await target.deploy(['config.json'], undefined, 'conf'), 'Done');
    assert.equal(await target.read('conf/config.json'), '{"rpcSecret":"keep"}');

    // 2. Subdirectory target inside excluded directory (.git/hooks, www/app/abox) must not write files
    assert.equal(await target.deploy(['pre-commit'], undefined, '.git/hooks'), 'Done');
    assert.equal(await target.read('.git/hooks/pre-commit'), null);
    assert.equal(await target.deploy(['evil.js'], undefined, 'www/app/abox'), 'Done');
    assert.equal(await target.read('www/app/abox/evil.js'), null);

    // 3. Subdirectory target inside a Kebab project must still respect ancestor kebab.json whitelist
    assert.equal(await target.deploy(['evil.js'], undefined, 'www/app/unlisted'), 'Done');
    assert.equal(await target.read('www/app/unlisted/evil.js'), null);
    assert.equal(await target.deploy(['ok.js'], undefined, 'www/app/ctr'), 'Done');
    assert.equal(await target.read('www/app/ctr/ok.js'), 'new');

    // 4. Dangling symlink pointing outside ROOT_CWD must be rejected
    const outsideBase = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'kebab-code-outside-'));
    const outsideFile = path.join(outsideBase, 'escaped.js');
    t.after(() => fs.promises.rm(outsideBase, { recursive: true, force: true }));
    await fs.promises.symlink(outsideFile, path.join(target.root, 'www/app/ctr/dangling.js'));
    assert.equal(await target.deploy(['dangling.js'], undefined, 'www/app/ctr'), 'Invalid archive file');
    await assert.rejects(fs.promises.lstat(outsideFile), { code: 'ENOENT' });
});
