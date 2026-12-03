/**
 * --- RPC 命令签名、认证、限速与请求体校验 ---
 */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type * as http from 'http';
import type * as kebab from '#kebab/index.js';
import * as lCrypto from '#kebab/lib/crypto.js';

// ================
// --- 公开类型 ---
// ================

/** --- 经认证的 RPC 命令及请求体摘要 --- */
export interface IMessage {
    'action': string;
    'bodyHash': string;
    [key: string]: kebab.Json;
}

// ================
// --- 内部状态 ---
// ================

/** --- 空请求体的 SHA-256 摘要 --- */
const EMPTY_HASH = crypto.createHash('sha256').digest('hex');

/** --- 已使用的 nonce 防重放记录（值：过期毫秒时间戳） --- */
const nonces = new Map<string, number>();

/** --- 按来源 IP 统计的认证失败限速窗口 --- */
const rates = new Map<string, { 'count': number; 'expires': number; }>();

/** --- 命令时间戳允许的偏差窗口（毫秒） --- */
const WINDOW_MS = 5_000;

// ================
// --- 公开 API ---
// ================

/**
 * --- 校验密钥：至少 32 个字符，去除首尾空白后拒绝占位值及短重复模式 ---
 * @param secret 待校验密钥
 * @returns 密钥是否合格
 */
export function validSecret(secret: unknown): secret is string {
    if (typeof secret !== 'string') {
        return false;
    }
    const trimmed = secret.trim();
    return trimmed.length >= 32
        && !/^(.{1,8})\1+$/s.test(trimmed)
        && !/^(mustchange|changeme|placeholder|your[_ -]?secret)/i.test(trimmed);
}

/**
 * --- 计算内容的 SHA-256 ---
 * @param data 请求体内容
 * @returns 小写十六进制摘要
 */
export function hash(data: string | Buffer): string {
    return lCrypto.hashHmac('sha256', data);
}

/**
 * --- 流式计算文件的 SHA-256 ---
 * @param file 文件路径
 * @returns 小写十六进制摘要；读取失败返回 false
 */
export function hashFile(file: string): Promise<string | false> {
    return lCrypto.hashHmacFile('sha256', file);
}

/**
 * --- 加密认证命令、HTTP 方法和请求体摘要；自动生成时间与 nonce ---
 * @param message 动作及参数
 * @param secret RPC 密钥
 * @param method HTTP 方法，默认 GET
 * @param bodyHash 请求体的 SHA-256，默认空内容摘要
 * @returns URL 中的命令；密钥不合格时返回不可认证标记
 */
export function sign(
    message: Record<string, unknown>, secret: string, method: string = 'GET', bodyHash: string = EMPTY_HASH
): string {
    if (!validSecret(secret)) {
        return 'invalid';
    }
    const iv = crypto.randomBytes(12);
    const key = crypto.createHash('sha256').update(secret).digest();
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const data = Buffer.from(JSON.stringify({
        ...message,
        'time': Date.now(),
        'nonce': crypto.randomBytes(16).toString('hex'),
        'method': method,
        'bodyHash': bodyHash,
    }));
    const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}

/**
 * --- 校验密钥、方法及距当前时间不超过 5 秒的命令，并登记未使用的 nonce ---
 * @param req 请求，使用 URL、方法和 socket IP
 * @param secret RPC 密钥
 * @returns 认证命令；无效或已用 nonce、限速及缓存满时返回 false
 */
export function authenticate(req: http.IncomingMessage, secret: unknown): IMessage | false {
    const now = Date.now();
    const ip = req.socket.remoteAddress ?? 'unknown';
    for (const [key, entry] of rates) {
        if (entry.expires <= now) {
            rates.delete(key);
        }
    }
    const rate = rates.get(ip);
    if ((rate && rate.count >= 120) || (!rate && rates.size >= 4096) || !validSecret(secret)) {
        return false;
    }
    const token = req.url?.slice(1) ?? '';
    if (!/^[A-Za-z0-9_-]+$/.test(token) || token.length > 32768) {
        return false;
    }
    try {
        const raw = Buffer.from(token, 'base64url');
        if (raw.length < 29) {
            return false;
        }
        const key = crypto.createHash('sha256').update(secret).digest();
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
        decipher.setAuthTag(raw.subarray(12, 28));
        const plain = Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString();
        const msg = JSON.parse(plain) as Record<string, any>;
        if (!msg || typeof msg !== 'object' || typeof msg.action !== 'string'
            || !Number.isSafeInteger(msg.time) || Math.abs(now - msg.time) > WINDOW_MS
            || !/^[a-f0-9]{32}$/.test(msg.nonce) || !/^[a-f0-9]{64}$/.test(msg.bodyHash)
            || msg.method !== req.method) {
            return false;
        }
        for (const [nonce, expires] of nonces) {
            if (expires < now) {
                nonces.delete(nonce);
            }
        }
        if (nonces.has(msg.nonce) || nonces.size >= 10000) {
            return false;
        }
        nonces.set(msg.nonce, msg.time + WINDOW_MS);
        return msg as IMessage;
    }
    catch {
        return false;
    }
}

/**
 * --- 记录 socket IP 的失败次数 ---
 * @param req 被拒绝的请求
 * @returns 每个限速窗口仅首次失败返回 true，供审计
 */
export function reject(req: http.IncomingMessage): boolean {
    const now = Date.now();
    const ip = req.socket.remoteAddress ?? 'unknown';
    for (const [key, entry] of rates) {
        if (entry.expires <= now) {
            rates.delete(key);
        }
    }
    const entry = rates.get(ip);
    if (entry) {
        entry.count = Math.min(entry.count + 1, 120);
        return false;
    }
    if (rates.size >= 4096) {
        return false;
    }
    rates.set(ip, { 'count': 1, 'expires': now + 60_000 });
    return true;
}

/**
 * --- 按字节上限读取并校验请求体；上传的临时文件由调用方删除 ---
 * @param req 请求流
 * @param expected 已认证的 SHA-256 摘要
 * @param directory 临时文件目录
 * @param upload 是否将请求体写入临时文件
 * @param limit 允许的最大字节数
 * @returns 内存内容或临时文件；失败返回 false 并清理临时文件
 */
export async function readBody(
    req: http.IncomingMessage, expected: string, directory: string, upload: boolean, limit: number
): Promise<{ 'body'?: Buffer; 'file'?: string; } | false> {
    let file: string | undefined;
    let handle: fs.promises.FileHandle | undefined;
    const chunks: Buffer[] = [];
    let size = 0;
    const digest = crypto.createHash('sha256');
    const cleanup = async (): Promise<void> => {
        await handle?.close().catch(() => {});
        handle = undefined;
        if (file) {
            await fs.promises.unlink(file).catch(() => {});
        }
    };
    try {
        if (upload) {
            file = path.join(directory, `rpc-${crypto.randomBytes(16).toString('hex')}`);
            handle = await fs.promises.open(file, 'wx', 0o600);
        }
        for await (const chunk of req) {
            const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            size += data.length;
            if (size > limit) {
                await cleanup();
                return false;
            }
            digest.update(data);
            if (handle) {
                await handle.writeFile(data);
            }
            else {
                chunks.push(data);
            }
        }
        if (digest.digest('hex') !== expected) {
            await cleanup();
            return false;
        }
        await handle?.close();
        return upload ? { 'file': file } : { 'body': Buffer.concat(chunks, size) };
    }
    catch {
        await cleanup();
        return false;
    }
}
