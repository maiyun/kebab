import assert from 'node:assert/strict';
import test from 'node:test';
import { Kv } from '../../lib/kv.js';

/** --- 构造支持 SET(NX/EX) 与 Lua 续期/释放的内存模拟连接 --- */
function createMockLockConn() {
    const store = new Map();
    const ttls = new Map();

    const runScript = (script, options) => {
        const key = options.keys[0];
        const token = options.arguments[0];
        if (script.includes("redis.call('EXPIRE'")) {
            if (store.get(key) === token) {
                ttls.set(key, Number(options.arguments[1]));
                return 1;
            }
            return 0;
        }
        if (script.includes("redis.call('DEL'")) {
            if (store.get(key) === token) {
                store.delete(key);
                ttls.delete(key);
                return 1;
            }
            return 0;
        }
        throw new Error('Unexpected Lua script');
    };

    const conn = {
        store,
        ttls,
        set: async (key, value, options) => {
            if (options?.condition === 'NX' && store.has(key)) {
                return null;
            }
            store.set(key, value);
            if (options?.expiration?.type === 'EX') {
                ttls.set(key, options.expiration.value);
            }
            return 'OK';
        },
        eval: async (script, options) => runScript(script, options),
        evalSha: async (_sha, _options) => {
            throw new Error('NOSCRIPT No matching script');
        },
    };
    return conn;
}

test('Kv.lock / renewLock / unlock enforce ownership, TTL, and prefix', async () => {
    const kv = new Kv({ pre: 'app:' });
    const conn = createMockLockConn();
    kv._getConnection = async () => conn;

    // --- 首次抢锁成功并自动生成 24 位令牌 ---
    const token = await kv.lock('lock:job:1', 45);
    assert.equal(typeof token, 'string');
    assert.equal(token.length, 24);
    assert.equal(conn.store.get('app:lock:job:1'), token);
    assert.equal(conn.ttls.get('app:lock:job:1'), 45);

    // --- 并发争用返回 null，不覆盖现有持有者 ---
    assert.equal(await kv.lock('lock:job:1', 45), null);
    assert.equal(conn.store.get('app:lock:job:1'), token);

    // --- 非持有者令牌无法续期或误删 ---
    assert.equal(await kv.renewLock('lock:job:1', 'wrong-token', 60), 0);
    assert.equal(conn.ttls.get('app:lock:job:1'), 45);
    assert.equal(await kv.unlock('lock:job:1', 'wrong-token'), 0);
    assert.equal(conn.store.get('app:lock:job:1'), token);

    // --- 持有者续期成功并更新 TTL ---
    assert.equal(await kv.renewLock('lock:job:1', token, 90), 1);
    assert.equal(conn.ttls.get('app:lock:job:1'), 90);

    // --- 持有者释放成功；重复释放返回 0 ---
    assert.equal(await kv.unlock('lock:job:1', token), 1);
    assert.equal(conn.store.has('app:lock:job:1'), false);
    assert.equal(await kv.unlock('lock:job:1', token), 0);
    assert.equal(await kv.renewLock('lock:job:1', token, 30), 0);

    // --- 支持自定义 token ---
    assert.equal(await kv.lock('lock:job:1', 30, 'custom-owner-1'), 'custom-owner-1');
    assert.equal(await kv.unlock('lock:job:1', 'custom-owner-1'), 1);
});

test('Kv.lock / renewLock / unlock distinguish invalid input and KV failure as false', async () => {
    const kv = new Kv({ pre: 'app:' });
    const conn = createMockLockConn();
    kv._getConnection = async () => conn;

    // --- 参数校验失败返回 false，不写入无过期锁 ---
    assert.equal(await kv.lock('', 30), false);
    assert.equal(await kv.lock('k', 0), false);
    assert.equal(await kv.lock('k', -5), false);
    assert.equal(await kv.lock('k', 1.5), false);
    assert.equal(await kv.lock('k', 30, ''), false);
    assert.equal(await kv.renewLock('', 't', 30), false);
    assert.equal(await kv.renewLock('k', '', 30), false);
    assert.equal(await kv.renewLock('k', 't', 0), false);
    assert.equal(await kv.unlock('', 't'), false);
    assert.equal(await kv.unlock('k', ''), false);
    assert.equal(conn.store.size, 0);

    // --- 连接不可用或执行异常返回 false（区别于正常争用的 null 和失效的 0） ---
    kv._getConnection = async () => null;
    assert.equal(await kv.lock('lock:job:2', 30), false);
    assert.equal(await kv.renewLock('lock:job:2', 'tok', 30), false);
    assert.equal(await kv.unlock('lock:job:2', 'tok'), false);

    kv._getConnection = async () => ({
        set: async () => {
            throw new Error('redis down');
        },
        eval: async () => {
            throw new Error('redis down');
        },
        evalSha: async () => {
            throw new Error('redis down');
        },
    });
    assert.equal(await kv.lock('lock:job:2', 30), false);
    assert.equal(await kv.renewLock('lock:job:2', 'tok', 30), false);
    assert.equal(await kv.unlock('lock:job:2', 'tok'), false);
});
