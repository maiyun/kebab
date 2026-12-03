/**
 * Project: Kebab
 * Date: 2026-3-22 00:00:00
 * --- 基于 Redis 的固定窗口和近似滑动窗口限速 ---
 */
import type * as lKv from '#kebab/lib/kv.js';

// ================
// --- 公开类型 ---
// ================

/** --- 限速检查选项 --- */
export interface ICheckOptions {
    /** --- 窗口时间（秒），默认 60 --- */
    'window'?: number;
    /** --- 窗口内最大请求数，默认 60 --- */
    'max'?: number;
    /** --- key 前缀，默认 rl: --- */
    'pre'?: string;
    /** --- Redis 无法检查时是否拒绝请求，默认 false（放行） --- */
    'failClosed'?: boolean;
}

/** --- 限速检查结果 --- */
export interface ICheckResult {
    /** --- 是否允许通过 --- */
    'allowed': boolean;
    /** --- 当前剩余可用次数 --- */
    'remaining': number;
    /** --- 总限额 --- */
    'limit': number;
    /** --- 预计恢复额度的 Unix 秒，滑动窗口按此后没有新请求估算 --- */
    'reset': number;
    /** --- Redis 无法检查限额时为 true --- */
    'unavailable'?: true;
}

// ================
// --- 内部常量 ---
// ================

/** --- 固定窗口计数与过期时间初始化 Lua 脚本 --- */
const FIXED_SCRIPT = `
    local ttl = redis.call('PTTL', KEYS[1])
    local count = 1
    if ttl < 0 then
        if ttl == -1 and not string.match(redis.call('GET', KEYS[1]), '^%d+$') then
            return redis.error_reply('ERR invalid fixed rate limit counter')
        end
        redis.call('SET', KEYS[1], '1', 'PX', ARGV[1])
        ttl = tonumber(ARGV[1])
    else
        count = redis.call('INCR', KEYS[1])
    end
    local time = redis.call('TIME')
    local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
    return { count, math.ceil((now + ttl) / 1000) }
`;

/** --- 近似滑动窗口（6 分段）计数 Lua 脚本 --- */
const SLIDING_SCRIPT = `
    if redis.replicate_commands then
        redis.replicate_commands()
    end
    local window = tonumber(ARGV[1])
    local limit = tonumber(ARGV[2])
    local width = math.floor(window / 6)
    local time = redis.call('TIME')
    local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
    local first = math.floor((now - window) / width)
    local current = math.floor(now / width)
    local stored = redis.call('GET', KEYS[1])
    local previous = {}
    if stored then
        local ok, decoded = pcall(cjson.decode, stored)
        if not ok or type(decoded) ~= 'table' then
            return redis.error_reply('ERR invalid sliding rate limit counter')
        end
        previous = decoded
    end
    local segments = {}
    local total = 0
    for id = first, current do
        local field = tostring(id)
        local count = previous[field] or 0
        if id == current then
            count = count + 1
        end
        if count > 0 then
            segments[field] = count
            total = total + count
        end
    end
    redis.call('SET', KEYS[1], cjson.encode(segments), 'PX', (current + 1) * width + window - now)

    local required = math.max(1, total - limit + 1)
    for id = first, current do
        required = required - (segments[tostring(id)] or 0)
        if required <= 0 then
            return { total, math.ceil(((id + 1) * width + window) / 1000) }
        end
    end
`;

// ================
// --- 公开 API ---
// ================

/**
 * --- 检查指定 key 是否超出近似滑动窗口限额，超限请求同样计入次数 ---
 * @param kv KV 实例
 * @param key 限速标识（如 IP、用户 UID 等）
 * @param opt 限速选项
 * @returns 检查结果；窗口开头最多多计一个时间段，Redis 无法检查时默认放行并标记 unavailable，failClosed 为 true 时拒绝
 */
export function check(kv: lKv.Kv, key: string, opt: ICheckOptions = {}): Promise<ICheckResult> {
    return checkRate(kv, key, opt, 'sliding');
}

/**
 * --- 检查指定 key 是否超出固定窗口限额，窗口从首次请求开始且超限请求同样计入次数 ---
 * @param kv KV 实例
 * @param key 限速标识（如 IP、用户 UID 等）
 * @param opt 限速选项
 * @returns 检查结果；后续请求沿用首次请求设置的过期时间，Redis 无法检查时默认放行并标记 unavailable，failClosed 为 true 时拒绝
 */
export function checkFixed(kv: lKv.Kv, key: string, opt: ICheckOptions = {}): Promise<ICheckResult> {
    return checkRate(kv, key, opt, 'fixed');
}

// ================
// --- 内部辅助 ---
// ================

/**
 * --- 将窗口秒数或限额规范为正安全整数，非法值回退为 60 ---
 * @param value 原始数值
 * @param scale 换算倍率（用于保证乘积仍在安全整数范围内）
 * @returns 规范后的正整数
 */
function normalize(value: number | undefined, scale: number): number {
    const integer = Math.floor(value ?? 60);
    return Number.isSafeInteger(integer * scale) ? Math.max(1, integer) : 60;
}

/**
 * --- 执行固定或滑动窗口限速脚本并整理返回结果 ---
 * @param kv KV 实例
 * @param key 限速标识
 * @param opt 限速选项
 * @param mode 窗口模式
 * @returns 限速检查结果
 */
async function checkRate(kv: lKv.Kv, key: string, opt: ICheckOptions, mode: 'fixed' | 'sliding'): Promise<ICheckResult> {
    const window = normalize(opt.window, 1000);
    const limit = normalize(opt.max, 1);
    const subject = (opt.pre ?? 'rl:') + key;
    const prefix = kv.getPre();
    const milliseconds = String(window * 1000);
    let result: unknown;
    if (mode === 'fixed') {
        result = await kv.eval(FIXED_SCRIPT, [prefix + subject], [milliseconds]);
    }
    else {
        result = await kv.eval(SLIDING_SCRIPT, [`${prefix}${subject}:sliding:${window}`], [milliseconds, String(limit)]);
    }
    if (Array.isArray(result) && result.length === 2 &&
        Number.isSafeInteger(result[0]) && result[0] > 0 && Number.isSafeInteger(result[1]) && result[1] > 0) {
        const [count, reset] = result as [number, number];
        return {
            'allowed': count <= limit,
            'remaining': Math.max(0, limit - count),
            'limit': limit,
            'reset': reset,
        };
    }

    const allowed = !opt.failClosed;
    return {
        'allowed': allowed,
        'remaining': allowed ? limit : 0,
        'limit': limit,
        'reset': Math.ceil(Date.now() / 1000) + window,
        'unavailable': true,
    };
}
