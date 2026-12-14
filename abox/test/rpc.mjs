import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import vm from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

const source = fs.readFileSync(process.env.RPC_SOURCE ?? new URL('../../lib/core.ts', import.meta.url), 'utf8');
const ast = ts.createSourceFile('core.ts', source, ts.ScriptTarget.Latest, true);
const cases = [
    ['sendReload', [], 'reload', 5],
    ['sendRestart', [], 'restart', 30],
    ['sendStop', [], 'stop', 5],
    ['sendPm2', ['service', 'restart'], 'pm2', 5],
    ['sendNpm', ['/fixture/'], 'npm', 330],
    ['setGlobal', ['fixture', { value: 1 }], 'global', 5],
    ['updateCode', ['/fixture.zip', '/app/'], 'code', 180],
    ['sendProject', ['/app/', 'staticVer', 'fixture'], 'project', 5],
    ['sendPackage', ['{"name":"fixture"}'], 'package', 5],
    ['sendVhost', [{ 'default.json': '{"domains":["*"],"root":"default/"}' }], 'vhost', 30],
];
const hosts = ['node-a', 'node-b', 'node-c'];
const addresses = hosts.map(host => `${host}:1234`);
const master = fs.readFileSync(new URL('../../sys/master.js', import.meta.url), 'utf8');

function subject(name, configHosts = hosts, hashFile = async () => 'digest') {
    const functions = ['getRpcAddress', 'getRpcResponseError', name].map(id => {
        const fn = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === id);
        assert.ok(fn, id);
        return fn.getText(ast).replace('export ', '');
    });
    const calls = [];
    const forms = [];
    const ipc = [];
    let now = 1000;
    function request(url, body, options) {
        const parsed = new URL(url);
        const msg = JSON.parse(Buffer.from(parsed.pathname.slice(1), 'base64url').toString());
        const rejected = Math.abs(msg.time - now) > 5 ? 'Timeout' : undefined;
        let finish;
        const pending = new Promise(resolve => { finish = resolve; });
        calls.push({
            host: parsed.hostname, address: parsed.host, msg, body, options, rejected,
            finish: response => finish({ getRawStream: () => null, ...response }),
        });
        // Simulate a delayed dispatch without waiting in real time.
        now += 6;
        return pending;
    }
    const context = vm.createContext({
        globalConfig: { hosts: configHosts, rpcPort: 1234, rpcSecret: 'test-only' },
        net,
        lTime: { stamp: () => now },
        lText: { stringifyJson: JSON.stringify },
        rpc: { sign: value => Buffer.from(JSON.stringify({ ...value, time: now })).toString('base64url'), hash: () => 'digest', hashFile },
        nodeFs: { createReadStream: path => ({ path }) },
        lUndici: {
            get: (url, options) => request(url, undefined, options),
            post: request,
            postJson: request,
            getFormData: () => {
                const form = {
                    fields: {},
                    async putFile(key, path) { this.fields[key] = path; return true; },
                    putString(key, value) { this.fields[key] = value; },
                };
                forms.push(form);
                return form;
            },
        },
        process: { send: value => ipc.push(value) },
        console: { log() {} },
        debug() {},
    });
    vm.runInContext(ts.transpileModule(functions.join('\n'), {
        compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
    }).outputText, context);
    return { run: (...args) => context[name](...args), calls, forms, ipc };
}

for (const [name, args, action, timeout] of cases) {
    test(`${name}: concurrent hosts, fresh signatures, isolated results and stable order`, async () => {
        const target = subject(name);
        const pending = target.run(...args, 'config');
        // updateCode prepares one independent upload stream per host first.
        for (let i = 0; i < 5; ++i) await Promise.resolve();
        assert.deepEqual(target.calls.map(call => call.host), hosts,
            'every host must start while the first request is still pending');
        assert.deepEqual(target.calls.map(call => call.address), addresses);
        assert.deepEqual(target.calls.map(call => call.msg.time), [1000, 1006, 1012]);
        for (const call of target.calls) {
            assert.equal(call.msg.action, action);
            assert.equal(call.options.timeout, timeout);
            assert.equal(call.rejected, undefined, 'each signature must pass the real master timestamp guard');
        }
        assert.notEqual(target.calls[0].options, target.calls[1].options);
        if (name === 'setGlobal') {
            for (const call of target.calls) {
                assert.equal(call.msg.key, 'fixture');
                assert.deepEqual(call.msg.data, { value: 1 });
            }
        }
        if (name === 'updateCode') {
            assert.equal(new Set(target.calls.map(call => call.body)).size, hosts.length);
            for (const call of target.calls) assert.equal(call.body.path, '/fixture.zip');
        }
        if (name === 'sendVhost') {
            for (const call of target.calls) {
                assert.deepEqual(JSON.parse(call.body), args[0]);
                assert.deepEqual(Object.keys(call.msg).sort(), ['action', 'time']);
            }
            assert.equal(target.ipc.length, 0, 'updating vhost files must not trigger a reload');
        }
        target.calls[2].finish({ getContent: async () => Buffer.from('Done') });
        target.calls[1].finish({
            error: Object.assign(new Error('connection failed'), { code: 'ECONNREFUSED' }),
            getContent: async () => null,
        });
        target.calls[0].finish({ getContent: async () => Buffer.from('Done') });
        const result = await pending;
        assert.deepEqual(Object.keys(result), addresses);
        assert.equal(result['node-a:1234'].result, true);
        assert.equal(result['node-b:1234'].result, false);
        assert.equal(result['node-b:1234'].return, 'Connection refused (ECONNREFUSED)');
        assert.equal(result['node-c:1234'].result, true);
        assert.equal(target.calls.length, hosts.length, 'failed commands must not retry');
    });
}

test('updateCode: unreadable source returns failure for every host and sends nothing', async () => {
    const target = subject('updateCode', hosts, async () => false);
    const result = await target.run('/missing.zip', '/app/', 'config');
    assert.deepEqual(Object.keys(result), addresses);
    for (const address of addresses) {
        assert.equal(result[address].result, false);
        assert.equal(result[address].return, 'Failed to read deployment archive');
    }
    assert.equal(target.calls.length, 0);
});

test('updateCode: full directories are sent with the code command', async () => {
    const target = subject('updateCode');
    const fullDirs = ['www/app/ctr/', 'www/app/stc/'];
    const pending = target.run('/fixture.zip', '/', ['node-a', 'node-b'], '1', false, fullDirs);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(target.calls.length, 2);
    for (const call of target.calls) {
        assert.equal(call.msg.action, 'code');
        assert.deepEqual(call.msg.fullDirs, fullDirs);
    }
    target.calls[0].finish({ getContent: async () => Buffer.from('Done') });
    target.calls[1].finish({ getContent: async () => Buffer.from('Invalid code sync directories') });
    const result = await pending;
    assert.equal(result['node-a:1234'].result, true);
    assert.equal(result['node-b:1234'].result, false);
    assert.equal(result['node-b:1234'].return, 'Invalid code sync directories');
    assert.equal(target.calls.length, 2);
});

for (const hosts of [undefined, [], 'config']) {
    test(`sendVhost: empty or omitted hosts use local RPC (${String(hosts)})`, async () => {
        const target = subject('sendVhost', []);
        const pending = target.run({ 'default.json': '{"domains":[],"root":""}' }, hosts);
        assert.deepEqual(target.calls.map(call => call.host), ['127.0.0.1']);
        target.calls[0].finish({ getContent: async () => Buffer.from('Done') });
        const result = await pending;
        assert.equal(result['127.0.0.1:1234'].result, true);
        assert.equal(target.ipc.length, 0);
    });
}

test('sendVhost: a failed response stream does not reject other node results', async () => {
    const target = subject('sendVhost');
    const pending = target.run({ 'default.json': '{}' }, 'config');
    target.calls[0].finish({ getContent: async () => { throw new Error('connection reset'); } });
    target.calls[1].finish({ getContent: async () => Buffer.from('Not command: vhost') });
    target.calls[2].finish({ getContent: async () => Buffer.from('Done') });
    const result = await pending;
    assert.equal(result['node-a:1234'].return, 'Network error');
    assert.equal(result['node-b:1234'].result, false);
    assert.equal(result['node-b:1234'].return, 'Not command: vhost');
    assert.equal(result['node-c:1234'].result, true);
});

test('sendReload: reports response timeouts and an empty response separately', async () => {
    const target = subject('sendReload');
    const pending = target.run(['node-a', 'node-b', '::1']);
    target.calls[0].finish({
        error: Object.assign(new Error('headers timeout'), { code: 'UND_ERR_HEADERS_TIMEOUT' }),
        getContent: async () => null,
    });
    target.calls[1].finish({
        getRawStream: () => ({ errored: Object.assign(new Error('body timeout'), { code: 'UND_ERR_BODY_TIMEOUT' }) }),
        getContent: async () => null,
    });
    target.calls[2].finish({ getContent: async () => Buffer.alloc(0) });

    const result = await pending;
    assert.equal(target.calls[2].address, '[::1]:1234');
    assert.equal(result['node-a:1234'].return, 'Response headers timeout (UND_ERR_HEADERS_TIMEOUT)');
    assert.equal(result['node-b:1234'].return, 'Response body timeout (UND_ERR_BODY_TIMEOUT)');
    assert.equal(result['[::1]:1234'].return, 'Empty response');
});

for (const name of ['sendReload', 'sendRestart', 'sendStop']) {
    for (const localHosts of [undefined, [], 'config']) {
        test(`${name}: omitted or empty hosts use local RPC (${String(localHosts)})`, async () => {
            const target = subject(name, []);
            const pending = target.run(localHosts);
            assert.deepEqual(target.calls.map(call => call.host), ['127.0.0.1']);
            target.calls[0].finish({ getContent: async () => Buffer.from('Done') });
            const result = await pending;
            assert.equal(result['127.0.0.1:1234'].result, true);
            assert.equal(target.ipc.length, 0);
        });
    }
}

const npmBegin = master.indexOf("case 'npm': {");
const npmEnd = master.indexOf("case 'project': {", npmBegin);
assert.ok(npmBegin > 0 && npmEnd > npmBegin);
const npmCase = `async function run() {
    switch (msg.action) { ${master.slice(npmBegin, npmEnd)} }
}`;

for (const [label, duration, success, expected] of [
    ['success', 1000, true, [300000]],
    ['peer dependency fallback', 120000, false, [300000, 180000]],
    ['exhausted budget', 300000, false, [300000]],
]) {
    test(`npm execution budget: ${label}`, async () => {
        let now = 0;
        const calls = [];
        const context = vm.createContext({
            kebab: { ROOT_CWD: '/fixture/' },
            resolveDirInside: async (_root, input) => input,
            msg: { action: 'npm', path: '/fixture/' },
            Date: { now: () => now },
            lFs: { isDir: async () => true },
            lCore: { exec: async (command, options) => {
                calls.push({ command, options });
                if (calls.length === 1) {
                    now += duration;
                    return success ? 'Done' : false;
                }
                return 'Done';
            } },
            res: { end() {} },
        });
        vm.runInContext(npmCase, context);
        await context.run();
        assert.deepEqual(calls.map(call => call.options.timeout), expected);
        assert.equal(calls[0].command, 'npm update --omit=dev');
        if (expected.length === 2) {
            assert.equal(calls[1].command, 'npm update --omit=dev --legacy-peer-deps');
        }
    });
}
