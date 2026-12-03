/**
 * --- 基于 Argon2id 的密码散列与校验 ---
 */
import * as crypto from 'crypto';
import * as util from 'util';
import { base64Encode, type IPasswordOptions } from '#kebab/lib/crypto.js';

/** --- Node.js 内置 argon2 异步包装（低版本运行时为 undefined） --- */
const argon2 = typeof crypto.argon2 === 'function' ? util.promisify(crypto.argon2) : undefined;

// ================
// --- 公开 API ---
// ================

/**
 * --- 使用 Argon2id 生成 PHC 格式密码散列 ---
 * @param password 明文密码
 * @param options 内存、迭代与并行度参数
 * @returns PHC 编码串；运行时不支持或参数非法时返回 false
 */
export async function hash(password: string, options: IPasswordOptions): Promise<string | false> {
    try {
        const { memory = 65536, passes = 3, parallelism = 1 } = options;
        if (!argon2 || !isValidParams(memory, passes, parallelism)) {
            return false;
        }
        const salt = crypto.randomBytes(16);
        const tag = await argon2('argon2id', {
            'message': password,
            'nonce': salt,
            'tagLength': 32,
            'memory': memory,
            'passes': passes,
            'parallelism': parallelism,
        });
        return `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$${base64Encode(salt, false)}$${base64Encode(tag, false)}`;
    }
    catch {
        return false;
    }
}

/**
 * --- 校验明文密码与 PHC 格式 Argon2id 散列是否匹配 ---
 * @param password 明文密码
 * @param encoded 已存储的 PHC 编码串
 * @returns true 匹配，false 不匹配或格式非法，null 运行时不支持或计算异常
 */
export async function verify(password: string, encoded: string): Promise<boolean | null> {
    if (typeof encoded !== 'string' || encoded.length > 256) {
        return false;
    }
    const match =
        /^\$argon2id\$v=19\$m=([1-9]\d*),t=([1-9]\d*),p=([1-9]\d*)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(encoded);
    if (match?.[0] !== encoded) {
        return false;
    }
    const memory = Number(match[1]);
    const passes = Number(match[2]);
    const parallelism = Number(match[3]);
    if (!isValidParams(memory, passes, parallelism)) {
        return false;
    }
    const salt = Buffer.from(match[4], 'base64');
    const expected = Buffer.from(match[5], 'base64');
    if (salt.length < 8 || salt.length > 64 || expected.length < 16 || expected.length > 64 ||
        base64Encode(salt, false) !== match[4] || base64Encode(expected, false) !== match[5]) {
        return false;
    }
    if (!argon2) {
        return null;
    }
    try {
        const actual = await argon2('argon2id', {
            'message': password,
            'nonce': salt,
            'tagLength': expected.length,
            'memory': memory,
            'passes': passes,
            'parallelism': parallelism,
        });
        return crypto.timingSafeEqual(actual, expected);
    }
    catch {
        return null;
    }
}

// ================
// --- 内部辅助 ---
// ================

/**
 * --- 校验 Argon2id 参数是否在安全范围内 ---
 * @param memory 内存开销（KiB）
 * @param passes 迭代次数
 * @param parallelism 并行度
 * @returns 参数是否合法
 */
function isValidParams(memory: number, passes: number, parallelism: number): boolean {
    return Number.isInteger(memory) && Number.isInteger(passes) && Number.isInteger(parallelism) &&
        parallelism >= 1 && parallelism <= 8 && memory >= 8 * parallelism && memory <= 262144 &&
        passes >= 1 && passes <= 10;
}
