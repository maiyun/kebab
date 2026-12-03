/**
 * --- 多端登录授权管理（基于 Redis Lua 原子操作） ---
 */
import * as crypto from 'crypto';
import * as sCtr from '#kebab/sys/ctr.js';
import * as lCrypto from '#kebab/lib/crypto.js';
import type * as lKv from '#kebab/lib/kv.js';
import type { Session } from '../session.js';

// ================
// --- 公开类型 ---
// ================

/** --- 登录附加信息支持的 JSON 值 --- */
export type LoginValue = string | number | boolean | null | LoginValue[] | { [key: string]: LoginValue; };

/** --- 业务验证通过后交给框架保存的登录身份 --- */
export interface ILoginIdentity {
    /** --- 账号标识，非空，最多 256 个字符 --- */
    'subject': string;
    /** --- 账号作用域，如租户或账号体系；默认空字符串，最多 256 个字符 --- */
    'scope'?: string;
    /** --- 授权版本，如密码指纹；默认空字符串，最多 1024 个字符，由业务与当前数据比较 --- */
    'version'?: string;
    /** --- 客户端等附加信息，默认空对象；JSON 编码最多 16 KiB，不保存密码或凭据 --- */
    'data'?: Record<string, LoginValue>;
}

/** --- 已保存的登录授权，不包含 Session 凭据 --- */
export interface ILoginRecord {
    /** --- 本次登录 UID，每次成功登录重新生成 --- */
    'uid': string;
    /** --- 账号标识 --- */
    'subject': string;
    /** --- 账号作用域 --- */
    'scope': string;
    /** --- 业务授权版本，框架不查询业务数据验证此值 --- */
    'version': string;
    /** --- 登录时间，Redis 服务端 UTC Unix 秒，0 表示未记录 --- */
    'timeAdd': number;
    /** --- 最后访问时间，创建及成功 touch 时更新；Redis 服务端 UTC Unix 秒，0 表示未记录 --- */
    'timeLast': number;
    /** --- 登录时保存的附加信息 --- */
    'data': Record<string, LoginValue>;
}

/** --- 登录列表中的记录 --- */
export interface IListLogin extends ILoginRecord {
    /** --- 是否为当前登录 --- */
    'current': boolean;
}

/** --- 创建登录时的选项 --- */
export interface ILoginCreateOptions {
    /** --- 清退同账号、同作用域的其他登录（包含旧版本），默认 false；与创建原子执行 --- */
    'single'?: boolean;
}

/** --- Redis 登录管理选项 --- */
export interface ILoginOptions {
    /** --- Session 名称；传 token 时必填，传控制器时使用已初始化 Session 的实际名称 --- */
    'name'?: string;
    /** --- Session 名称之后的键名前缀，默认 login:；可进一步隔离授权用途 --- */
    'pre'?: string;
    /** --- 有效期秒数，默认 172800；整数 0～2147483647，0 表示永久；与业务 Session 有效期一致 --- */
    'ttl'?: number;
    /** --- 从登录创建起算的强制最长有效期秒数，默认 0 表示不限制；整数 0～2147483647，到期后即使持续 touch 也失效 --- */
    'maxTtl'?: number;
}

// ================
// --- 内部常量 ---
// ================

/** --- 登录记录与索引原子操作 Lua 脚本 --- */
const LOGIN_SCRIPT = `
local base = KEYS[1]
local op = ARGV[1]
local function record(hash) return base .. 'record:' .. hash end
local function index(hash) return base .. 'index:' .. hash end
local function read(hash)
    local data = redis.call('GET', record(hash))
    if not data then return nil end
    return cjson.decode(data)
end
local function indexExpiry(idx)
    local last = redis.call('ZREVRANGE', idx, 0, 0, 'WITHSCORES')
    if #last == 0 then return end
    local score = tonumber(last[2])
    if score == 9007199254740991 then redis.call('PERSIST', idx)
    else redis.call('EXPIREAT', idx, score) end
end
local function erase(hash, r)
    redis.call('DEL', record(hash))
    redis.call('ZREM', index(r.index), hash)
end
local function expiry(hash, r, ttl)
    local idx = index(r.index)
    local score = 9007199254740991
    if ttl > 0 then
        score = tonumber(redis.call('TIME')[1]) + ttl + 1
        redis.call('EXPIRE', record(hash), ttl)
    else redis.call('PERSIST', record(hash)) end
    redis.call('ZREMRANGEBYSCORE', idx, '-inf', redis.call('TIME')[1])
    redis.call('ZADD', idx, score, hash)
    indexExpiry(idx)
end
local function effectiveTtl(now, timeAdd, ttl, maxTtl)
    if maxTtl <= 0 then return ttl end
    local rem = (timeAdd + maxTtl) - now
    if rem <= 0 then return -1 end
    if ttl > 0 and ttl < rem then return ttl end
    return rem
end
if op == 'create' then
    local hash, uid, data, idx, ttl = ARGV[2], ARGV[3], ARGV[4], ARGV[5], tonumber(ARGV[6])
    local maxTtl = tonumber(ARGV[8]) or 0
    local old = read(hash)
    if old and old.uid == uid then return nil end
    local members = redis.call('ZRANGE', index(idx), 0, -1)
    for _, member in ipairs(members) do
        local r = read(member)
        if r and r.index == idx and r.uid == uid then return nil end
    end
    if old then
        erase(hash, old)
        indexExpiry(index(old.index))
    end
    for _, member in ipairs(members) do
        local r = read(member)
        if not r or r.index ~= idx then redis.call('ZREM', index(idx), member)
        elseif ARGV[7] == '1' then erase(member, r) end
    end
    local r = cjson.decode(data)
    local now = tonumber(redis.call('TIME')[1])
    r.timeAdd = now
    r.timeLast = now
    r.index = idx
    redis.call('SET', record(hash), cjson.encode(r))
    expiry(hash, r, effectiveTtl(now, r.timeAdd, ttl, maxTtl))
    r.index = nil
    return cjson.encode(r)
end
local hash = ARGV[2]
local me = read(hash)
if not me then return nil end
if op == 'get' then
    local maxTtl = tonumber(ARGV[3]) or 0
    if maxTtl > 0 then
        local now = tonumber(redis.call('TIME')[1])
        if effectiveTtl(now, me.timeAdd or 0, 0, maxTtl) <= 0 then
            erase(hash, me)
            indexExpiry(index(me.index))
            return nil
        end
    end
    me.index = nil
    return cjson.encode(me)
end
if me.uid ~= ARGV[3] then return nil end
if op == 'touch' then
    local now = tonumber(redis.call('TIME')[1])
    local ttl = tonumber(ARGV[4])
    local maxTtl = tonumber(ARGV[5]) or 0
    local eff = effectiveTtl(now, me.timeAdd or 0, ttl, maxTtl)
    if maxTtl > 0 and eff <= 0 then
        erase(hash, me)
        indexExpiry(index(me.index))
        return nil
    end
    me.timeLast = now
    redis.call('SET', record(hash), cjson.encode(me))
    expiry(hash, me, eff)
    return 1
end
if op == 'remove' then
    erase(hash, me)
    indexExpiry(index(me.index))
    return 1
end
local idx = me.index
redis.call('ZREMRANGEBYSCORE', index(idx), '-inf', redis.call('TIME')[1])
local members = redis.call('ZRANGE', index(idx), 0, -1)
local result = {}
local removed = false
local target = ARGV[4]
for _, member in ipairs(members) do
    local r = read(member)
    if not r or r.index ~= idx then
        redis.call('ZREM', index(idx), member)
    elseif op == 'list' then
        if r.version == me.version then
            r.index = nil
            r.current = member == hash
            table.insert(result, r)
        end
    elseif (target == 'others' and member ~= hash) or r.uid == target then
        erase(member, r)
        removed = true
    end
end
indexExpiry(index(idx))
if op == 'list' then
    if #result == 0 then return '[]' end
    return cjson.encode(result)
end
if target == 'others' or removed then return 1 end
return nil
`;

// ================
// --- 公开 API ---
// ================

/**
 * --- 管理一个账号在多个客户端的登录授权 ---
 * 基于单节点 Redis；业务每次请求须验证账号、权限和授权版本。
 * 通过控制器构造时，create 和 remove 会自动轮换 Session ID 并同步更新本实例绑定凭据；
 * 通过原始 token 字符串构造时仅操作 Redis，不修改 Session 或 Cookie。
 * 失败返回 false；通信失败不能证明写操作未执行，调用方应重新读取后判断。
 */
export class Login {

    /** --- KV 实例 --- */
    private readonly _kv: lKv.Kv;

    /** --- 当前绑定的 Session 凭据；仅在自身调用 create/remove 触发轮换时同步更新 --- */
    private _token: string;

    /** --- 通过控制器构造时持有的 Session 实例，用于在登录和退出时自动轮换凭据 --- */
    private readonly _sess: Session | null = null;

    /** --- Redis 键名前缀 --- */
    private readonly _pre: string;

    /** --- 单次滑动有效期（秒） --- */
    private readonly _ttl: number;

    /** --- 从登录创建起算的强制最长有效期（秒） --- */
    private readonly _maxTtl: number;

    /** --- 构造选项是否有效 --- */
    private readonly _valid: boolean;

    /**
     * --- 创建可复用的登录管理器 ---
     * @param kv 项目 Kv，自动使用其配置前缀
     * @param ctrToken 已初始化 Session 的控制器或服务端验证过的 Session token；未初始化时操作返回 false
     * @param options 命名空间和有效期；无效选项使操作返回 false
     */
    public constructor(kv: lKv.Kv, ctrToken: sCtr.Ctr | string, options: ILoginOptions = {}) {
        this._kv = kv;
        let resolved: ILoginOptions = options;
        if (ctrToken instanceof sCtr.Ctr) {
            const session = ctrToken.getPrototype('_sess');
            this._sess = session ?? null;
            this._token = session?.getToken() ?? '';
            resolved = { ...options, 'name': session?.getName() };
        }
        else {
            this._token = ctrToken;
        }
        this._pre = kv.getPre() + (resolved.name ?? '') + ':' + (resolved.pre ?? 'login:');
        this._ttl = resolved.ttl ?? 172800;
        this._maxTtl = resolved.maxTtl ?? 0;
        this._valid = typeof resolved.name === 'string' && resolved.name.length > 0 &&
            Number.isInteger(this._ttl) && this._ttl >= 0 && this._ttl <= 2147483647 &&
            Number.isInteger(this._maxTtl) && this._maxTtl >= 0 && this._maxTtl <= 2147483647 &&
            (resolved.pre === undefined || typeof resolved.pre === 'string') && this._pre.length <= 1024;
    }

    /**
     * --- 创建登录授权；通过控制器构造时自动清理旧绑定并轮换 Session ID，防会话固定 ---
     * 每次创建生成新 UID，包括同一账号在同一 Session 重复登录；旧 UID 随即失效。
     * single 开启时，同账号同作用域以最后执行成功的创建为准；所有登录入口须采用同一策略。
     * @param identity 已由业务验证的账号和附加信息
     * @param options 是否仅保留本次登录
     * @returns 新授权；输入无效、轮换失败或存储失败返回 false
     */
    public async create(identity: ILoginIdentity, options: ILoginCreateOptions = {}): Promise<ILoginRecord | false> {
        if (this._sess && typeof this._sess.regenerate === 'function') {
            const existing = await this._get(this._token);
            if (existing === false) {
                return false;
            }
            if (existing !== null) {
                const removed = await this._change('remove', this._token, existing.uid);
                if (removed === false) {
                    return false;
                }
            }
            if (!await this._sess.regenerate()) {
                return false;
            }
            this._token = this._sess.getToken();
        }
        return this._create(this._token, identity, options);
    }

    /**
     * --- 读取凭据当前绑定的登录授权，不延长有效期 ---
     * @returns 登录记录；null 表示未登录或已失效，false 表示输入无效或存储失败
     */
    public get(): Promise<ILoginRecord | null | false> {
        return this._get(this._token);
    }

    /**
     * --- 更新仍与本次请求读取的登录 UID 匹配的授权访问时间，并延长有效期 ---
     * @param uid get 返回的登录 UID
     * @returns true 成功，null 已失效或被替换，false 输入无效或存储失败
     */
    public async touch(uid: string): Promise<true | null | false> {
        if (!isTokenValid(this._token) || !isUidValid(uid)) {
            return false;
        }
        const args = ['touch', lCrypto.hashHmac('sha256', this._token), uid, String(this._ttl)];
        if (this._maxTtl > 0) {
            args.push(String(this._maxTtl));
        }
        const result = await this._run(args);
        if (result === 1) {
            return true;
        }
        return result === null ? null : false;
    }

    /**
     * --- 退出凭据仍绑定的指定登录；通过控制器构造且退出成功时自动清空并轮换 Session ID ---
     * @param uid get 返回的登录 UID
     * @returns true 已退出，null 已失效或被替换，false 输入无效、轮换失败或存储失败
     */
    public async remove(uid: string): Promise<true | null | false> {
        const removed = await this._change('remove', this._token, uid);
        if (removed === true && this._sess && typeof this._sess.regenerate === 'function') {
            if (!await this._sess.regenerate({ 'keepData': false })) {
                return false;
            }
            this._token = this._sess.getToken();
        }
        return removed;
    }

    /**
     * --- 列出当前账号、作用域及授权版本一致的有效登录 ---
     * 返回登录附加信息，业务响应前须筛选可展示字段；适合交互式账号的登录列表，不用于全站会话统计。
     * @param uid get 返回的当前登录 UID
     * @returns 登录列表；null 当前登录失效或被替换，false 输入无效或存储失败
     */
    public async list(uid: string): Promise<IListLogin[] | null | false> {
        if (!isTokenValid(this._token) || !isUidValid(uid)) {
            return false;
        }
        return parseResult(await this._run(['list', lCrypto.hashHmac('sha256', this._token), uid])) as IListLogin[] | null | false;
    }

    /**
     * --- 清退当前账号和作用域内的指定登录或其他全部登录 ---
     * 清退覆盖所有授权版本；可指定当前登录，不能撤销其他账号或作用域的登录。
     * @param uid get 返回的当前登录 UID
     * @param target 目标登录 UID，默认 others 表示除当前登录以外的全部登录
     * @returns true 已清退，null 当前或目标登录失效，false 输入无效或存储失败
     */
    public revoke(uid: string, target: string = 'others'): Promise<true | null | false> {
        if (target !== 'others' && !isUidValid(target)) {
            return Promise.resolve(false);
        }
        return this._change('revoke', this._token, uid, target);
    }

    /**
     * --- 执行登录 Lua 脚本 ---
     * @param args 脚本参数数组
     * @returns Redis 返回值；配置非法返回 false
     */
    private async _run(args: string[]): Promise<unknown> {
        if (!this._valid) {
            return false;
        }
        return this._kv.eval(LOGIN_SCRIPT, [this._pre], args);
    }

    /**
     * --- 在 Redis 中写入新的登录记录 ---
     * @param token Session 凭据
     * @param identity 账号身份信息
     * @param options 创建选项
     * @returns 新授权记录；失败返回 false
     */
    private async _create(
        token: string, identity: ILoginIdentity, options: ILoginCreateOptions
    ): Promise<ILoginRecord | false> {
        if (!this._valid || !isTokenValid(token)) {
            return false;
        }
        try {
            if (!options || (options.single !== undefined && typeof options.single !== 'boolean')) {
                return false;
            }
            const { subject, scope = '', version = '', data = {} } = identity;
            if (typeof subject !== 'string' || !subject || subject.length > 256 ||
                typeof scope !== 'string' || scope.length > 256 || typeof version !== 'string' || version.length > 1024 ||
                !data || typeof data !== 'object' || Array.isArray(data)) {
                return false;
            }
            let invalidValue = false;
            const encoded = JSON.stringify(data, (_key, value: unknown) => {
                if (value === undefined || typeof value === 'function' || typeof value === 'symbol' ||
                    typeof value === 'bigint' || (typeof value === 'number' && !Number.isFinite(value))) {
                    invalidValue = true;
                    return null;
                }
                return value;
            });
            if (invalidValue || Buffer.byteLength(encoded) > 16384) {
                return false;
            }
            const decoded: unknown = JSON.parse(encoded);
            if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) {
                return false;
            }
            const index = lCrypto.hashHmac('sha256', JSON.stringify([scope, subject]));
            for (let attempt = 0; attempt < 3; ++attempt) {
                const uid = crypto.randomBytes(16).toString('hex');
                const input = JSON.stringify({
                    'uid': uid,
                    'subject': subject,
                    'scope': scope,
                    'version': version,
                    'data': encoded,
                });
                const args = [
                    'create', lCrypto.hashHmac('sha256', token), uid, input, index,
                    String(this._ttl), options.single === true ? '1' : '0',
                ];
                if (this._maxTtl > 0) {
                    args.push(String(this._maxTtl));
                }
                const result = parseResult(await this._run(args));
                if (result !== null) {
                    return result as ILoginRecord | false;
                }
            }
            return false;
        }
        catch {
            return false;
        }
    }

    /**
     * --- 按凭据读取登录记录 ---
     * @param token Session 凭据
     * @returns 登录记录、null 或 false
     */
    private async _get(token: string): Promise<ILoginRecord | null | false> {
        if (!isTokenValid(token)) {
            return false;
        }
        const args = ['get', lCrypto.hashHmac('sha256', token)];
        if (this._maxTtl > 0) {
            args.push(String(this._maxTtl));
        }
        return parseResult(await this._run(args)) as ILoginRecord | null | false;
    }

    /**
     * --- 执行 remove 或 revoke 状态变更 ---
     * @param op 操作名
     * @param token Session 凭据
     * @param uid 登录 UID
     * @param extra 附加参数（如 revoke 目标）
     * @returns true 成功，null 不存在或已替换，false 失败
     */
    private async _change(op: string, token: string, uid: string, extra: string = ''): Promise<true | null | false> {
        if (!isTokenValid(token) || !isUidValid(uid)) {
            return false;
        }
        const result = await this._run([op, lCrypto.hashHmac('sha256', token), uid, extra]);
        if (result === 1) {
            return true;
        }
        return result === null ? null : false;
    }
}

// ================
// --- 内部辅助 ---
// ================

/**
 * --- 校验 Session token 长度是否合法 ---
 * @param token Session 凭据
 * @returns 是否合法
 */
function isTokenValid(token: string): boolean {
    return typeof token === 'string' && token.length > 0 && token.length <= 4096;
}

/**
 * --- 校验登录 UID 是否为 32 位小写十六进制 ---
 * @param uid 登录 UID
 * @returns 是否合法
 */
function isUidValid(uid: string): boolean {
    return typeof uid === 'string' && /^[a-f0-9]{32}$/.test(uid);
}

/**
 * --- 将 Redis 返回的原始记录反序列化 data 字段 ---
 * @param value 已解析的 JSON 行对象
 * @returns 标准登录记录
 */
function normalizeRecord(value: unknown): ILoginRecord {
    const row = value as ILoginRecord & { 'data': string; };
    return {
        ...row,
        'timeAdd': row.timeAdd ?? 0,
        'timeLast': row.timeLast ?? 0,
        'data': JSON.parse(row.data) as ILoginRecord['data'],
    };
}

/**
 * --- 解析 Lua 脚本返回的单条或列表 JSON 结果 ---
 * @param value Lua 返回值
 * @returns 登录记录、登录列表、null 或 false
 */
function parseResult(value: unknown): ILoginRecord | IListLogin[] | null | false {
    if (value === null || value === false) {
        return value;
    }
    try {
        if (Buffer.isBuffer(value)) {
            value = value.toString('utf8');
        }
        if (typeof value !== 'string') {
            return false;
        }
        const data: unknown = JSON.parse(value);
        return Array.isArray(data) ? data.map(row => normalizeRecord(row) as IListLogin) : normalizeRecord(data);
    }
    catch {
        return false;
    }
}
