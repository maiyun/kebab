/**
 * Project: Kebab, User: JianSuoQiYue
 * Date: 2019-5-3 23:54
 * Last: 2020-4-11 22:34:58, 2022-10-2 14:13:06, 2022-12-28 20:33:24, 2023-12-15 11:49:02, 2024-7-2 15:23:35, 2025-6-13 19:45:53, 2026-05-20 09:50:00, 2026-8-22
 */
// --- 系统 ---
import * as cp from 'child_process';
import * as http from 'http';
import * as http2 from 'http2';
import * as stream from 'stream';
import * as os from 'os';
import * as net from 'net';
import * as crypto from 'crypto';
import * as nodeFs from 'node:fs';
// --- 第三方 ---
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import * as valibot from 'valibot';
// --- 库和定义 ---
import * as kebab from '#kebab/index.js';
import * as lTime from '#kebab/lib/time.js';
import * as lFs from '#kebab/lib/fs.js';
import * as lText from '#kebab/lib/text.js';
import * as lUndici from '#kebab/lib/undici.js';
import * as lCrypto from '#kebab/lib/crypto.js';
import * as lNetResponse from '#kebab/lib/net/response.js';
import * as lUndiciResponse from '#kebab/lib/undici/response.js';
import * as sCtr from '#kebab/sys/ctr.js';
import * as rpc from '#kebab/lib/core/rpc.js';
import * as logWriter from '#kebab/lib/core/log.js';

/** --- Valibot 数据校验工具，业务侧可通过 lCore.v 使用 --- */
export { valibot as v };

/** --- Master 定时日志清理策略 --- */
export interface ILogRetentionConfig {
    /** --- *-visit 访问日志保留天数，默认 14，0 表示不清理 --- */
    'visitDays'?: number;
    /** --- 其他日志（-error/-warning/-slow/system-* 等）保留天数，默认 30，0 表示不清理 --- */
    'defaultDays'?: number;
    /** --- log/monitor 诊断目录保留天数，默认 14，0 表示不按天清理 --- */
    'monitorDays'?: number;
    /** --- log/monitor 总容量上限（MB），默认 1024，0 表示不按容量清理 --- */
    'monitorMaxMb'?: number;
    /** --- 清理巡检周期（小时），默认 12 --- */
    'intervalHours'?: number;
}

/** --- 随 Kebab 自动启动的 ind 运行模式：node 为单机托管，cluster 为同 KV 全集群单例 --- */
export type TIndMode = 'node' | 'cluster';

/** --- 托管 ind 的控制动作 --- */
export type TIndAction = 'start' | 'stop' | 'restart';

/** --- 托管 ind 的运行状态 --- */
export type TIndState = 'running' | 'standby' | 'stopped' | 'backoff' | 'error';

/** --- 单条 ind 托管配置 --- */
export interface IIndConfig {
    /** --- ind 目录名（对应 ind/<name>/index.js），仅允许字母、数字、下划线和短横线 --- */
    'name': string;
    /** --- 运行模式，默认 node --- */
    'mode'?: TIndMode;
    /** --- node 模式下的单机实例数，默认 1；cluster 模式固定为 1 --- */
    'instances'?: number;
    /** --- cluster 模式下的 KV 分布式锁租约过期秒数，默认 30，最小 5 --- */
    'ttl'?: number;
    /** --- 是否跟随 Web 的 restart 命令一起重启，默认 false --- */
    'restartWithWeb'?: boolean;
    /** --- 异常退出后是否自动拉起，默认 true --- */
    'autoRestart'?: boolean;
    /** --- 优雅退出等待上限（毫秒），超时强杀，默认 10000 --- */
    'stopTimeoutMs'?: number;
}

/** --- conf/config.json 的 ind 配置项；字符串简写等价于 { name, mode: 'node' } --- */
export type TIndEntry = string | IIndConfig;

/** --- 单个托管 ind 的运行状态快照 --- */
export interface IIndStatus {
    /** --- ind 目录名 --- */
    'name': string;
    /** --- 运行模式 --- */
    'mode': TIndMode;
    /** --- 当前状态 --- */
    'state': TIndState;
    /** --- 目标实例数 --- */
    'instances': number;
    /** --- cluster 模式下当前节点是否持有主锁，node 模式恒为 false --- */
    'leader': boolean;
    /** --- 当前存活的子进程 PID 列表 --- */
    'pids': number[];
    /** --- 累计自动拉起次数 --- */
    'restarts': number;
    /** --- 最近一次启动时间戳（毫秒），未启动时为 0 --- */
    'startedAt': number;
    /** --- 最近一次错误信息，无错误时为空字符串 --- */
    'lastError': string;
}

/** --- 传入 ind/<name>/index.js 可选 start(ctx) 的运行上下文 --- */
export interface IIndContext {
    /** --- ind 目录名 --- */
    'name': string;
    /** --- 运行模式，独立命令行启动时为 standalone --- */
    'mode': TIndMode | 'standalone';
    /** --- 单机实例槽位编号（从 0 起） --- */
    'slot': number;
    /** --- 收到停机指令或终止信号时自动触发中断 --- */
    'signal': AbortSignal;
}

/** --- 全局参数 --- */
export const globalConfig: kebab.IConfig & {
    'httpPort': number;
    'httpsPort': number;
    'rpcPort': number;
    'rpcSecret': string;
    'debug': boolean;
    'max': number;
    'hosts': string[];
    'ind': TIndEntry[];
    /** --- 日志格式，csv 或 jsonl，默认 jsonl --- */
    'logFormat': 'csv' | 'jsonl';
    /** --- 日志自动清理策略，设为 false 关闭自动清理 --- */
    'logRetention'?: ILogRetentionConfig | false;
    /** --- 慢接口日志阈值（ms），默认 1000，0 表示关闭 --- */
    'slowRequestMs'?: number;
    /** --- 慢 SQL 告警阈值（ms），默认 200，0 表示关闭 --- */
    'slowSqlMs'?: number;
} = {} as kebab.Json;

/** --- JSON Schema 校验器 --- */
const ajv = new Ajv({
    'allErrors': true,
    'strict': false
});
addFormats(ajv);

/** --- Cookie 设置的选项 --- */
export interface ICookieOptions {
    /** --- 有效期秒数，不设或 undefined 表示关闭浏览器失效 --- */
    'ttl'?: number;
    /** --- 生效路径，默认 / --- */
    'path'?: string;
    /** --- 生效域名 --- */
    'domain'?: string;
    /** --- 是否仅 HTTPS 发送 --- */
    'ssl'?: boolean;
    /** --- 是否禁止前端脚本读取 --- */
    'httponly'?: boolean;
    /** --- 跨站发送策略 --- */
    'samesite'?: 'None' | 'Lax' | 'Strict';
}

/**
 * --- 设置 cookie ---
 * @param ctr ctr 实例
 * @param name 名
 * @param value 值
 * @param opt 选项，ttl, 默认和 undefined 为关闭浏览器失效
 */
export function setCookie(ctr: sCtr.Ctr, name: string, value: string, opt: ICookieOptions = {}): void {
    const res = ctr.getPrototype('_res');
    if (!res) {
        return;
    }
    if (!name || /[;\r\n\u0000-\u001f\u007f=]/.test(name)) {
        return;
    }
    const cleanPath = opt.path ?? '/';
    if (/[;\r\n\u0000-\u001f\u007f]/.test(cleanPath)) {
        return;
    }
    if (opt.domain && /[;\r\n\u0000-\u001f\u007f]/.test(opt.domain)) {
        return;
    }

    const maxAge = (opt.ttl !== undefined && Number.isFinite(opt.ttl)) ? `; Max-Age=${Math.trunc(opt.ttl)}` : '';
    const path = `; path=${cleanPath}`;
    const domain = opt.domain ? `; domain=${opt.domain}` : '';
    const secure = opt.ssl ? '; secure' : '';
    const httpOnly = opt.httponly ? '; HttpOnly' : '';
    const sameSite = opt.samesite ? '; SameSite=' + opt.samesite : '';
    const existing = res.getHeader('set-cookie');
    const cookies: string[] = Array.isArray(existing)
        ? existing.map(String)
        : (existing !== undefined ? [String(existing)] : []);
    cookies.push(`${name}=${encodeURIComponent(value)}${maxAge}${path}${domain}${secure}${httpOnly}${sameSite}`);
    res.setHeader('set-cookie', cookies);
}

/**
 * --- 生成基础的范围随机数 ---
 * @param min >= 最小值
 * @param max <= 最大值
 * @param prec 保留几位小数
 */
export function rand(min: number, max: number, prec: number = 0): number {
    if (prec < 0) {
        prec = 0;
    }
    if (prec === 0) {
        return Math.floor(Math.random() * (max - min + 1)) + min;
    }
    const p = Math.pow(10, prec);
    return Math.round((Math.random() * (max - min) + min) * p) / p;
}

// --- 随机 ---
/** --- 数字字符集 --- */
export const RANDOM_N = '0123456789';
/** --- 大写字母字符集 --- */
export const RANDOM_U = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** --- 小写字母字符集 --- */
export const RANDOM_L = 'abcdefghijklmnopqrstuvwxyz';

/** --- 大写字母 + 数字字符集 --- */
export const RANDOM_UN = RANDOM_U + RANDOM_N;
/** --- 小写字母 + 数字字符集 --- */
export const RANDOM_LN = RANDOM_L + RANDOM_N;
/** --- 小写字母 + 大写字母字符集 --- */
export const RANDOM_LU = RANDOM_L + RANDOM_U;
/** --- 小写字母 + 大写字母 + 数字字符集 --- */
export const RANDOM_LUN = RANDOM_L + RANDOM_U + RANDOM_N;
/** --- 验证码字符集 --- */
export const RANDOM_V = 'ACEFGHJKLMNPRSTWXY34567';
/** --- 小写字母 + 大写字母 + 数字字符集 + 特殊字符字符集 --- */
export const RANDOM_LUNS = RANDOM_LUN + '()`~!@#$%^&*-+=_|{}[]:;"<>,.?/]"';

/**
 * --- 生成随机字符串 ---
 * @param length 长度
 * @param source 采样值
 * @param block 排除的字符
 */
export function random(length: number = 8, source: string = RANDOM_LN, block: string = ''): string {
    // --- 剔除 block 字符 ---
    let len = block.length;
    if (len > 0) {
        for (let i = 0; i < len; ++i) {
            source = source.replace(block[i], '');
        }
    }
    len = source.length;
    if (len === 0) {
        return '';
    }
    let temp = '';
    for (let i = 0; i < length; ++i) {
        temp += source[crypto.randomInt(len)];
    }
    return temp;
}

/** --- 62 进制编码字符表 --- */
const CONVERT62_CHAR = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * --- 将 10 进制转换为 62 进制 ---
 * @param n 10 进制数字最大 9223372036854775807n
 */
export function convert62(n: bigint | number | string): string {
    if (typeof n !== 'bigint') {
        n = BigInt(n);
    }
    let res = '';
    while (n > 0) {
        res = CONVERT62_CHAR[Number(n % 62n)] + res;
        n = n / 62n;
    }
    return res;
}

/**
 * --- 将 62 进制转换为 10 进制 ---
 * @param n 62 进制数字最大 aZl8N0y58M7
 */
export function unconvert62(n: string): bigint {
    let res = 0n;
    const nl = n.length;
    for (let i = 1; i <= nl; ++i) {
        res += BigInt(CONVERT62_CHAR.indexOf(n[i - 1])) * (62n ** BigInt(nl - i));
    }
    return res;
}

/**
 * --- 去除 html 的空白符、换行以及注释 ---
 * @param text 要纯净的字符串
 */
export function purify(text: string): string {
    text = '>' + text + '<';
    const keepScripts: string[] = [];
    const keepPres: string[] = [];
    let nums: number = -1;
    let nump: number = -1;
    text = text.replace(/<!--([\s\S]*?)-->/g, '').replace(/<script[\s\S]+?<\/script>/g, function(t: string): string {
        keepScripts.push(t);
        return '[SCRIPT]';
    }).replace(/<pre[\s\S]+?<\/pre>/g, function(t: string): string {
        keepPres.push(t);
        return '[PRE]';
    }).replace(/>([\s\S]*?)</g, function(t: string, t1: string): string {
        return '>' + t1.replace(/\t|\r\n| {2}/g, '').replace(/\n|\r/g, '') + '<';
    }).replace(/\[SCRIPT\]/g, function(): string {
        ++nums;
        return keepScripts[nums];
    }).replace(/\[PRE\]/g, function(): string {
        ++nump;
        return keepPres[nump];
    });
    return text.slice(1, -1);
}

/**
 * --- 判断一个对象是否符合示例组，返回空字符串代表校验通过，返回：应该的类型:位置:传入的类型 ---
 * @param val 对象
 * @param type 示例组
 * @param tree 当前树，无需传入
 */
export function checkType(val: any, type: any, tree: string = 'root'): string {
    /** --- 要校验的对象类型 --- */
    const vtype = typeof val;
    if (Array.isArray(type)) {
        // --- 数组的话 ---
        if (!Array.isArray(val)) {
            return 'array:' + tree + ':' + vtype;
        }
        for (let i = 0; i < val.length; ++i) {
            const res = checkType(val[i], type[0], tree + '.' + i.toString());
            if (res) {
                return res;
            }
        }
        return '';
    }
    /** --- 要符合的类型 --- */
    const ttype = typeof type;
    if (type instanceof RegExp) {
        // --- 正则 ---
        if (vtype !== 'string') {
            return 'regexp:' + tree + ':' + vtype;
        }
        return type.test(val) ? '' : 'regexp:' + tree + ':' + vtype;
    }
    if (ttype === 'string') {
        // --- 示例组在是字符串的前提下，判断是否是必填项 ---
        if (vtype !== 'string' && val !== undefined && val !== null) {
            // --- 用户值不是字符串，也不是未填，那直接失败 ---
            return 'string:' + tree + ':' + vtype;
        }
        // --- 是字符串 或 undefined 或 null ---
        if (type) {
            // --- 示例组有值，必然必填 ---
            return val ?
                '' :    // --- 有值，直接成功 ---
                'string:' + tree + ':' + vtype;
        }
        // --- 示例组无值，用户值有没有值都成功 ---
        return '';
    }
    if (val === undefined || val === null) {
        return ttype + ':' + tree + ':' + (val === undefined ? 'undefined' : 'null');
    }
    if (ttype === 'object') {
        if (vtype !== 'object') {
            return 'object:' + tree + ':' + vtype;
        }
        if (Array.isArray(val)) {
            return 'object:' + tree + ':array';
        }
        if (!Object.keys(type).length) {
            return '';
        }
        // --- 先判断每个值是否相等 ---
        for (const key in type) {
            // --- 先判断是否是可选值 ---
            /** --- 示例组的 key 可能是 x? --- */
            let k = key;
            if (key.endsWith('?')) {
                k = key.slice(0, -1);
                if (val[k] === undefined || val[k] === null) {
                    // --- 示例允许为空且用户值为空，则跳过 ---
                    continue;
                }
            }
            const res = checkType(val[k], type[key], tree + '.' + k);
            if (res) {
                return res;
            }
        }
        // --- 再判断是否传了类型限定中没有的值 ---
        for (const key in val) {
            if (type[key] !== undefined || type[key + '?'] !== undefined) {
                continue;
            }
            return `undefined:${tree}.${key}:${typeof val[key]}`;
        }
        return '';
    }
    return vtype === ttype ? '' : ttype + ':' + tree + ':' + vtype;
}

/**
 * --- 判断一个对象是否符合 JSON Schema ---
 * @param val 对象
 * @param schema JSON Schema
 */
export function checkSchema(val: any, schema: any): string {
    const validate = ajv.compile(schema);
    if (validate(val)) {
        return '';
    }
    const err = validate.errors?.[0];
    if (!err) {
        return 'schema error';
    }
    return `${lText.logicalOr(err.instancePath, 'root')}${err.message ? ': ' + err.message : ''}`;
}

/**
 * --- 获取 MUID ---
 * @param ctr Ctr 对象
 * @param opt 参数
 */
export function muid(ctr: sCtr.Ctr, opt: {
    /** --- 8 - 32, 默认 8 --- */
    'len'?: number;
    /** --- 是否含有大小写, 默认 true --- */
    'bin'?: boolean;
    /** --- 多样性混合, 默认空 --- */
    'key'?: string;
    /** --- 插入指定字符, 最好不超过 2 字符，默认空 --- */
    'insert'?: string;
    /** --- 是否含有数字, 默认 true --- */
    'num'?: boolean;
} = {}): string {
    const len = opt.len ?? 8;
    const bin = opt.bin ?? true;
    const key = opt.key ?? '';
    const insert = opt.insert ?? '';
    const ilen = insert.length;
    const num = opt.num ?? true;

    const headers = ctr.getPrototype('_headers');
    const req = ctr.getPrototype('_req');
    const char = lCrypto.hashHmac('sha1', (headers['user-agent'] ?? '') +
    (headers['referer'] ?? '') +
    (headers['accept-language'] ?? '') +
    (req.socket.remoteAddress ?? '') +
    ((headers['x-forwarded-for'] as string | undefined) ?? '') +
    ((headers['cf-connecting-ip'] as string | undefined) ?? '') + 'muid' + key + rand(0, 1000000000).toString(), 'muid');
    if (!char) {
        return '';
    }

    // --- 生成随机数 ---
    const over = random(len - 1 - ilen, bin ? (num ? RANDOM_LUN : RANDOM_LU) : (num ? RANDOM_LN : RANDOM_L)) + char[20];
    return over[0] + insert + over.slice(1);
}

/**
 * --- 获取 IP（非安全 IP）---
 * @param ctr
 */
export function ip(
    ctr: sCtr.Ctr | http.IncomingHttpHeaders,
    req?: http2.Http2ServerRequest | http.IncomingMessage
): string {
    const headers: http.IncomingHttpHeaders = ctr instanceof sCtr.Ctr ? ctr.getPrototype('_headers') : ctr;
    if (typeof headers['cf-connecting-ip'] === 'string') {
        return normalizeIP(headers['cf-connecting-ip']);
    }
    else if (typeof headers['x-forwarded-for'] === 'string') {
        // --- X-Forwarded-For 可能为逗号分隔的多个 IP，取第一个即客户端 IP ---
        return normalizeIP(headers['x-forwarded-for'].split(',')[0].trim());
    }
    else {
        if (!req) {
            if (ctr instanceof sCtr.Ctr) {
                req = ctr.getPrototype('_req');
            }
            else {
                return '';
            }
        }
        return normalizeIP(req.socket.remoteAddress ?? '');
    }
}

/** --- 获取 CF 和 X 的 IP --- */
export function ips(
    ctr: sCtr.Ctr | http.IncomingHttpHeaders
): {
        'cf': string;
        'x': string;
    } {
    const headers: http.IncomingHttpHeaders = ctr instanceof sCtr.Ctr ? ctr.getPrototype('_headers') : ctr;
    return {
        'cf': typeof headers['cf-connecting-ip'] === 'string' ? normalizeIP(headers['cf-connecting-ip']) : '',
        'x': typeof headers['x-forwarded-for'] === 'string' ? normalizeIP(headers['x-forwarded-for'].split(',')[0].trim()) : ''
    };
}

/** --- 使用 X-Forwarded-For 的 CDN 厂商 --- */
export const REAL_IP_X = 'x-forwarded-for';
/** --- 使用的是 Cloudflare --- */
export const REAL_IP_CF = 'cf-connecting-ip';
/** --- 使用的是 EO --- */
export const REAL_IP_EO = 'eo-connecting-ip';

/**
 * --- 规范化 IP 地址 ---
 * --- 将 IPv4-mapped IPv6（如 ::ffff:127.0.0.1）转换为纯 IPv4，原生 IPv6 保持不变 ---
 * @param ip 原始 IP 地址
 */
function normalizeIP(ip: string): string {
    if (!ip) {
        return '';
    }
    const value = ip.trim();
    const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(value);
    if (mapped) {
        return mapped[1];
    }
    return value;
}

/**
 * --- 获取直连 IP（安全 IP） ---
 * @param ctr
 * @param name 输入安全的 header
 */
export function realIP(ctr: sCtr.Ctr, name: string = ''): string {
    const headers: http.IncomingHttpHeaders = ctr.getPrototype('_headers');
    if (name !== '') {
        const value = headers[name];
        if (typeof value === 'string') {
            return normalizeIP(value);
        }
    }
    const req: http2.Http2ServerRequest | http.IncomingMessage = ctr.getPrototype('_req');
    return normalizeIP(req.socket.remoteAddress ?? '');
}

/**
 * --- 截取 IP 的限速段 ---
 * --- IPv4 原样返回；IPv6 截取前 mask 位（默认 /64），防止同一人使用大量 IPv6 地址绕过限速 ---
 * @param ip IP 地址
 * @param mask IPv6 前缀长度，0-128 的整数，默认 64
 * @returns 限速段，如 192.168.1.1、2001:db8:1234:5678::
 */
export function ipLimit(ip: string, mask: number = 64): string {
    if (!ip) {
        return '';
    }
    const value = ip.trim();
    if (net.isIP(value) === 6) {
        return ipv6Segment(value, mask);
    }
    // --- IPv4 或无法识别的字符串原样返回 ---
    return value;
}

/**
 * --- 获取安全 IP 的限速段（用于 ratelimit 库的 key） ---
 * --- IPv4 原样返回；IPv6 截取前 mask 位（默认 /64） ---
 * @param ctr Ctr 实例
 * @param name 输入安全的 header
 * @param mask IPv6 前缀长度，0-128 的整数，默认 64
 * @returns 限速段，如 192.168.1.1、2001:db8:1234:5678::
 */
export function realIPLimit(ctr: sCtr.Ctr, name: string = '', mask: number = 64): string {
    return ipLimit(realIP(ctr, name), mask);
}

/**
 * --- 截取 IPv6 地址的前缀段 ---
 * @param ip IPv6 地址
 * @param mask 前缀长度，0-128
 */
function ipv6Segment(ip: string, mask: number): string {
    if (mask >= 128) {
        return ip;
    }
    if (mask <= 0) {
        return '::';
    }
    // --- 展开为 8 组 16 进制字符串 ---
    const groups = expandIPv6(ip);
    if (!groups) {
        return ip;
    }
    /** --- 完整保留的组数 --- */
    const full = Math.floor(mask / 16);
    /** --- 下一组需保留的位数 --- */
    const bits = mask % 16;
    const parts = groups.slice(0, full);
    if (bits > 0) {
        // --- 保留下一组的高 bits 位，其余位清零 ---
        const next = parseInt(groups[full], 16);
        parts.push((next & (0xFFFF << (16 - bits))).toString(16));
    }
    // --- 补零到 8 组后按标准压缩 ---
    while (parts.length < 8) {
        parts.push('0');
    }
    return compressIPv6(parts);
}

/**
 * --- 将 8 组 IPv6 分组压缩为标准 RFC 5952 表示（最长连续零段压缩为 ::） ---
 * @param groups 8 组 16 进制字符串
 */
function compressIPv6(groups: string[]): string {
    /** --- 最长连续零组的起始位置与长度 --- */
    let bestStart = -1;
    let bestLen = 1;
    let curStart = -1;
    let curLen = 0;
    for (let i = 0; i < groups.length; ++i) {
        if (parseInt(groups[i], 16) === 0) {
            if (curStart === -1) {
                curStart = i;
                curLen = 0;
            }
            ++curLen;
            if (curLen > bestLen) {
                bestLen = curLen;
                bestStart = curStart;
            }
        }
        else {
            curStart = -1;
            curLen = 0;
        }
    }
    /** --- 统一为小写无前导零 --- */
    const norm = (g: string): string => parseInt(g, 16).toString(16);
    if (bestLen < 2) {
        // --- 无连续零段，直接拼接 ---
        return groups.map(norm).join(':');
    }
    const left = groups.slice(0, bestStart).map(norm);
    const right = groups.slice(bestStart + bestLen).map(norm);
    return (left.length ? left.join(':') : '') + '::' + (right.length ? right.join(':') : '');
}

/**
 * --- 将 IPv6 地址展开为 8 组 16 进制字符串数组 ---
 * @param ip IPv6 地址
 * @returns 8 组字符串数组，解析失败返回 null
 */
function expandIPv6(ip: string): string[] | null {
    // --- 处理内嵌 IPv4（如 ::ffff:1.2.3.4、1:2:3:4:5:6:1.2.3.4） ---
    let value = ip;
    const ipv4Match = /^(.*:)(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(value);
    if (ipv4Match) {
        const v4 = ipv4Match[2].split('.').map((n) => parseInt(n, 10).toString(16).padStart(2, '0'));
        value = ipv4Match[1] + v4[0] + v4[1] + ':' + v4[2] + v4[3];
    }
    // --- 处理 :: 压缩 ---
    const dc = value.indexOf('::');
    let groups: string[];
    if (dc !== -1) {
        const left = value.slice(0, dc);
        const right = value.slice(dc + 2);
        const leftGroups = left ? left.split(':') : [];
        const rightGroups = right ? right.split(':') : [];
        const missing = 8 - leftGroups.length - rightGroups.length;
        if (missing < 1) {
            return null;
        }
        groups = leftGroups.concat(new Array<string>(missing).fill('0'), rightGroups);
    }
    else {
        groups = value.split(':');
    }
    if (groups.length !== 8) {
        return null;
    }
    for (const group of groups) {
        if (!/^[\da-f]{1,4}$/i.test(group)) {
            return null;
        }
    }
    return groups;
}

/**
 * --- 间隔一段时间 ---
 * @param ms 间隔毫秒
 */
export function sleep(ms: number): Promise<void> {
    return new Promise(function(resolve) {
        setTimeout(function() {
            resolve();
        }, ms);
    });
}

/**
 * --- 将对象进行升序排列 ---
 * @param o 要重排的对象
 */
export function objectSort<T extends Record<string, any>>(o: T): T {
    const ordered: kebab.Json = {};
    const list = Object.keys(o).sort();
    for (const key of list) {
        if ((typeof o[key] === 'object') && (!Array.isArray(o[key]))) {
            ordered[key] = objectSort(o[key]);
        }
        else {
            ordered[key] = o[key];
        }
    }
    return ordered;
}

/**
 * --- 将对象的所有属性清除包括键，不会破坏引用关系，对象变量依然保证是引用状态 ---
 * @param obj 要清除的对象
 * @param deep 也将子项都清空，如果子项有独立引用的话也要清空的话则要设置为 true
 */
export function emptyObject(obj: Record<string, any>, deep: boolean = false): void {
    const keys = Object.keys(obj);
    for (const key of keys) {
        if (deep) {
            const value = obj[key];
            if (typeof value === 'object') {
                emptyObject(value);
            }
        }
        delete obj[key];
    }
}

/**
 * --- 调用前自行创建 passThrough，并且调用 pipe 绑定到应该绑定的对象，然后再调用本函数 ---
 * @param passThrough passThrough 对象
 * @param data 数组
 * @param end 是否关闭写入，默认是，关闭后 passThrough 不能被写入，但仍然可读
 */
export async function passThroughAppend(
    passThrough: stream.PassThrough,
    data: Array<stream.Readable | lNetResponse.Response | lUndiciResponse.Response | string | Buffer>,
    end: boolean = true
): Promise<void> {
    for (const item of data) {
        if (
            item instanceof stream.Readable ||
            item instanceof lNetResponse.Response ||
            item instanceof lUndiciResponse.Response
        ) {
            const stm = item instanceof stream.Readable ? item : item.getStream();
            if (!stm) {
                continue;
            }
            // --- 读取流、Net 库 Response 对象 ---
            stm.pipe(passThrough, {
                'end': false
            });
            await new Promise<void>((resolve) => {
                stm.on('end', () => {
                    resolve();
                });
            });
        }
        else {
            // --- 字符串、Buffer ---
            await new Promise<void>((resolve) => {
                passThrough.write(item, () => {
                    resolve();
                });
            });
        }
    }
    if (end) {
        passThrough.end();
    }
}

/**
 * --- 执行命令行 ---
 * @param command 命令字符串
 */
export function exec(command: string, options: {
    'cwd'?: string;
    /**
     * --- 命令超时毫秒数，超时后终止命令并以失败返回 ---
     * --- 默认无超时限制：不传时命令可一直运行直至完成，与 cp.exec 默认行为一致 ---
     */
    'timeout'?: number;
} = {}): Promise<string | false> {
    return new Promise(function(resolve) {
        cp.exec(command, {
            'cwd': options.cwd,
            'timeout': options.timeout,
        }, function(err, stdout) {
            if (err) {
                resolve(false);
                return;
            }
            resolve(stdout);
        });
    });
}

/**
 * --- 组合 HTTP RPC 使用的目标地址及端口 ---
 * @param host 目标主机，IPv6 地址在 URL 中需要方括号
 * @returns 适用于请求 URL 和结果键的地址
 */
function getRpcAddress(host: string): string {
    const hostname = net.isIPv6(host) ? `[${host}]` : host;
    return `${hostname}:${globalConfig.rpcPort}`;
}

/**
 * --- 区分 RPC 连接失败、等待超时和空响应 ---
 * @param response 未能读到响应正文的 HTTP 结果
 * @returns 可返回给调用方的错误说明
 */
function getRpcResponseError(response: lUndiciResponse.Response): string {
    // --- 读取正文失败时，错误可能只留在原始响应流上 ---
    const error = response.error ?? response.getRawStream()?.errored;
    if (!error) {
        return 'Empty response';
    }
    const code = 'code' in error ? error.code : undefined;
    switch (code) {
        case 'ECONNREFUSED':
            return 'Connection refused (ECONNREFUSED)';
        case 'ETIMEDOUT':
            return 'Connection timeout (ETIMEDOUT)';
        case 'UND_ERR_CONNECT_TIMEOUT':
            return 'Connection timeout (UND_ERR_CONNECT_TIMEOUT)';
        case 'UND_ERR_HEADERS_TIMEOUT':
            return 'Response headers timeout (UND_ERR_HEADERS_TIMEOUT)';
        case 'UND_ERR_BODY_TIMEOUT':
            return 'Response body timeout (UND_ERR_BODY_TIMEOUT)';
        default:
            return 'Network error';
    }
}

/**
 * --- 向本机或局域网主进程 RPC 发送 reload 操作，等待回传 ---
 * --- 主要作用除代码热更新以外的其他情况 ---
 * @param hosts 局域网主机列表，config 表示使用全局配置；省略或为空时发送到本机 RPC
 * @returns 各主机发送结果
 */
export async function sendReload(hosts?: string[] | 'config'): Promise<Record<string, {
    'result': boolean;
    'return': string;
}>> {
    if (hosts === 'config') {
        hosts = globalConfig.hosts;
    }
    // --- 未传或 config 展开后为空数组，均回退到本机 ---
    if (!hosts?.length) {
        hosts = ['127.0.0.1'];
    }
    /** --- 并行发送，各主机独立等待，结果保持输入顺序 --- */
    const results = await Promise.all(hosts.map(async (host) => {
        const address = getRpcAddress(host);
        const res = await lUndici.get(`http://${address}/` + rpc.sign({
            'action': 'reload',
            'time': lTime.stamp()
        }, globalConfig.rpcSecret), {
            'timeout': 5
        });
        const content = await res.getContent();
        if (!content?.length) {
            return [address, { 'result': false, 'return': getRpcResponseError(res) }] as const;
        }
        const str = content.toString();
        return [address, { 'result': str === 'Done', 'return': str }] as const;
    }));
    return Object.fromEntries(results);
}

/**
 * --- 向本机或局域网主进程 RPC 发送 restart 操作，停止监听并启动新进程，老进程在连接全部断开后自行销毁 ---
 * --- 主要用作不间断的代码热更新 ---
 * @param hosts 局域网主机列表，config 表示使用全局配置；省略或为空时发送到本机 RPC
 * @returns 各主机发送结果
 */
export async function sendRestart(hosts?: string[] | 'config'): Promise<Record<string, {
    'result': boolean;
    'return': string;
}>> {
    if (hosts === 'config') {
        hosts = globalConfig.hosts;
    }
    // --- 未传或 config 展开后为空数组，均回退到本机 ---
    if (!hosts?.length) {
        hosts = ['127.0.0.1'];
    }
    /** --- 并行发送，各主机独立等待，结果保持输入顺序 --- */
    const results = await Promise.all(hosts.map(async (host) => {
        const address = getRpcAddress(host);
        const res = await lUndici.get(`http://${address}/` + rpc.sign({
            'action': 'restart',
            'time': lTime.stamp()
        }, globalConfig.rpcSecret), {
            'timeout': 30
        });
        const content = await res.getContent();
        if (!content?.length) {
            return [address, { 'result': false, 'return': getRpcResponseError(res) }] as const;
        }
        const str = content.toString();
        return [address, { 'result': str === 'Done', 'return': str }] as const;
    }));
    return Object.fromEntries(results);
}

/**
 * --- 向本机或局域网主进程 RPC 发送 stop 操作，停止接收新连接并在现有连接全部结束后退出 ---
 * @param hosts 局域网主机列表，config 表示使用全局配置；省略或为空时发送到本机 RPC
 * @returns 各主机发送结果
 */
export async function sendStop(hosts?: string[] | 'config'): Promise<Record<string, {
    'result': boolean;
    'return': string;
}>> {
    if (hosts === 'config') {
        hosts = globalConfig.hosts;
    }
    // --- 未传或 config 展开后为空数组，均回退到本机 ---
    if (!hosts?.length) {
        hosts = ['127.0.0.1'];
    }
    /** --- 并行发送，各主机独立等待，结果保持输入顺序 --- */
    const results = await Promise.all(hosts.map(async (host) => {
        const address = getRpcAddress(host);
        const res = await lUndici.get(`http://${address}/` + rpc.sign({
            'action': 'stop',
            'time': lTime.stamp()
        }, globalConfig.rpcSecret), {
            'timeout': 5
        });
        const content = await res.getContent();
        if (!content?.length) {
            return [address, { 'result': false, 'return': getRpcResponseError(res) }] as const;
        }
        const str = content.toString();
        return [address, { 'result': str === 'Done', 'return': str }] as const;
    }));
    return Object.fromEntries(results);
}

/** --- PM2 操作类型 --- */
export type TPm2Action = 'start' | 'stop' | 'restart';

/**
 * --- 向本机或局域网 RPC 发送 PM2 操作 ---
 * @param name PM2 进程名称
 * @param action PM2 操作类型
 * @param hosts 局域网列表
 * @returns 各主机是否已接收并排队，不代表 PM2 操作最终执行成功
 */
export async function sendPm2(
    name: string, action: TPm2Action = 'restart', hosts?: string[] | 'config'
): Promise<Record<string, {
        'result': boolean;
        'return': string;
    }>> {
    if (hosts === 'config') {
        hosts = globalConfig.hosts;
    }
    // --- 未传或 config 展开后为空数组，均回退到本机 ---
    if (!hosts?.length) {
        hosts = ['127.0.0.1'];
    }
    /** --- 并行发送，各主机独立等待，结果保持输入顺序 --- */
    const results = await Promise.all(hosts.map(async (host) => {
        const address = getRpcAddress(host);
        const res = await lUndici.get(`http://${address}/` + rpc.sign({
            'action': 'pm2',
            'time': lTime.stamp(),
            'name': name,
            'pm2Action': action
        }, globalConfig.rpcSecret), {
            'timeout': 5
        });
        const content = await res.getContent();
        if (!content?.length) {
            return [address, { 'result': false, 'return': getRpcResponseError(res) }] as const;
        }
        const str = content.toString();
        if (str !== 'Done') {
            debug('[CORE][sendPm2] rpc server content error:', str);
        }
        return [address, { 'result': str === 'Done', 'return': str }] as const;
    }));
    return Object.fromEntries(results);
}

/**
 * --- 向本机或局域网主进程 RPC 发送托管 ind 控制命令（start / stop / restart） ---
 * @param name ind 目录名
 * @param action 控制动作，默认 restart
 * @param hosts 局域网主机列表，config 表示使用全局配置；省略或为空时发送到本机 RPC
 * @returns 各主机执行结果
 */
export async function sendInd(
    name: string, action: TIndAction = 'restart', hosts?: string[] | 'config'
): Promise<Record<string, {
        'result': boolean;
        'return': string;
    }>> {
    if (hosts === 'config') {
        hosts = globalConfig.hosts;
    }
    // --- 未传或 config 展开后为空数组，均回退到本机 ---
    if (!hosts?.length) {
        hosts = ['127.0.0.1'];
    }
    /** --- 并行发送，各主机独立等待，结果保持输入顺序 --- */
    const results = await Promise.all(hosts.map(async (host) => {
        const address = getRpcAddress(host);
        const res = await lUndici.get(`http://${address}/` + rpc.sign({
            'action': 'ind',
            'time': lTime.stamp(),
            'name': name,
            'indAction': action
        }, globalConfig.rpcSecret), {
            'timeout': 30
        });
        const content = await res.getContent();
        if (!content?.length) {
            return [address, { 'result': false, 'return': getRpcResponseError(res) }] as const;
        }
        const str = content.toString();
        if (str !== 'Done') {
            debug('[CORE][sendInd] rpc server content error:', str);
        }
        return [address, { 'result': str === 'Done', 'return': str }] as const;
    }));
    return Object.fromEntries(results);
}

/**
 * --- 向本机或局域网主进程 RPC 查询托管 ind 的实时运行状态 ---
 * @param hosts 局域网主机列表，config 表示使用全局配置；省略或为空时查询本机 RPC
 * @returns 各主机返回的托管 ind 状态列表
 */
export async function getIndStatus(hosts?: string[] | 'config'): Promise<Record<string, {
    'result': boolean;
    'list': IIndStatus[];
    'error'?: string;
}>> {
    if (hosts === 'config') {
        hosts = globalConfig.hosts;
    }
    // --- 未传或 config 展开后为空数组，均回退到本机 ---
    if (!hosts?.length) {
        hosts = ['127.0.0.1'];
    }
    /** --- 并行查询，各主机独立返回状态 --- */
    const results = await Promise.all(hosts.map(async (host) => {
        const address = getRpcAddress(host);
        const res = await lUndici.get(`http://${address}/` + rpc.sign({
            'action': 'ind-status',
            'time': lTime.stamp()
        }, globalConfig.rpcSecret), {
            'timeout': 10
        });
        const content = await res.getContent();
        if (!content?.length) {
            return [address, {
                'result': false,
                'list': [],
                'error': getRpcResponseError(res),
            }] as const;
        }
        const parsed = lText.parseJson<{ 'result'?: number; 'list'?: IIndStatus[]; }>(content.toString());
        if (!parsed || parsed.result !== 1 || !Array.isArray(parsed.list)) {
            return [address, {
                'result': false,
                'list': [],
                'error': content.toString(),
            }] as const;
        }
        return [address, {
            'result': true,
            'list': parsed.list,
        }] as const;
    }));
    return Object.fromEntries(results);
}

/**
 * --- 向本机或局域网 RPC 发送 npm update 操作 ---
 * @param path 路径，如 /home/kebab/
 * @param hosts 局域网列表，不填则代表本机
 */
export async function sendNpm(
    path: string, hosts?: string[] | 'config'
): Promise<Record<string, {
        'result': boolean;
        'return': string;
    }>> {
    if (hosts === 'config') {
        hosts = globalConfig.hosts;
    }
    // --- 未传或 config 展开后为空数组，均回退到本机 ---
    if (!hosts?.length) {
        hosts = ['127.0.0.1'];
    }
    /** --- 并行发送，各主机独立等待，结果保持输入顺序 --- */
    const results = await Promise.all(hosts.map(async (host) => {
        const address = getRpcAddress(host);
        const res = await lUndici.get(`http://${address}/` + rpc.sign({
            'action': 'npm',
            'time': lTime.stamp(),
            'path': path
        }, globalConfig.rpcSecret), {
            'timeout': 330,
        });
        const content = await res.getContent();
        if (!content?.length) {
            return [address, { 'result': false, 'return': getRpcResponseError(res) }] as const;
        }
        const str = content.toString();
        if (str !== 'Done') {
            debug('[CORE][sendNpmInstall] rpc server content error:', str);
        }
        return [address, { 'result': str === 'Done', 'return': str }] as const;
    }));
    return Object.fromEntries(results);
}

/** --- 跨进程全局变量 --- */
export const global: Record<string, any> = {};

/**
 * --- 设置跨线程/指定的局域网主机的全局变量 ---
 * @param key 变量名
 * @param data 变量值
 * @param hosts 局域网列表
 */
export async function setGlobal(key: string, data: any, hosts?: string[] | 'config'): Promise<Record<string, {
    'result': boolean;
    'return': string;
}>> {
    if (!hosts) {
        // --- 本地模式 ---
        process.send!({
            'action': 'global',
            'key': key,
            'data': data
        });
        return {
            '127.0.0.1': { 'result': true, 'return': 'Done' }
        };
    }
    if (hosts === 'config') {
        hosts = globalConfig.hosts;
    }
    /** --- 并行发送，各主机独立等待，结果保持输入顺序 --- */
    const results = await Promise.all(hosts.map(async (host) => {
        const address = getRpcAddress(host);
        const res = await lUndici.get(`http://${address}/` + rpc.sign({
            'action': 'global',
            'time': lTime.stamp(),
            'key': key,
            'data': data
        }, globalConfig.rpcSecret), {
            'timeout': 5
        });
        const content = await res.getContent();
        if (!content?.length) {
            return [address, { 'result': false, 'return': getRpcResponseError(res) }] as const;
        }
        const str = content.toString();
        return [address, { 'result': str === 'Done', 'return': str }] as const;
    }));
    return Object.fromEntries(results);
}

/**
 * --- 移除某个跨线程/跨内网服务器全局变量 ---
 * @param key 变量名
 * @param hosts 局域网列表
 */
export async function removeGlobal(key: string, hosts?: string[] | 'config'): Promise<Record<string, {
    'result': boolean;
    'return': string;
}>> {
    return setGlobal(key, null, hosts);
}

/**
 * --- 上传并覆盖代码文件，写入成功后清理 fullDirs 内本次未发布的旧文件 ---
 * 上传时跳过 ZIP 内的 conf/config.json、含 pwd 或 skey 的 kebab.json、.js.map、.ts/.tsx/.scss、
 * .gitignore、AGENTS.md 及 abox/ 等非发布目录。全量清理时保留目标目录里的 config.json 和 kebab.json。
 * @param sourcePath zip 文件
 * @param path 要更新的目标路径，无所谓是否 / 开头 / 结尾，是对方 kebab 的根据路径开始算起
 * @param hosts 局域网多机部署，不设置默认本机部署
 * @param config 是否自动更新 config 的 set.staticVer 为最新，默认更新，'0'|false-不更新,'1'|true-更新kebab.json若有,'2'|true-更新全局
 * @param strict 严格模式，只有存在的文件才会被覆盖，不存在则中途直接报错，默认为 true
 * @param fullDirs 要全量同步的目录列表，每项相对 path。
 * path 为 '/aa/bb/' 时，['ctr/'] 同步 '/aa/bb/ctr/'，['.'] 同步 '/aa/bb/'。
 * 部署到 Kebab 运行根目录时只能指定子目录。省略 fullDirs 或传 [] 时只覆盖文件。
 * @returns 逐节点部署结果；文件写入、旧文件清理或配置更新失败时，该节点返回失败
 */
export async function updateCode(
    sourcePath: string, path: string, hosts?: string[] | 'config', config: boolean | string = true,
    strict: boolean = true, fullDirs: readonly string[] = []
): Promise<Record<string, {
        'result': boolean;
        'return': string;
    }>> {
    if (typeof config === 'boolean') {
        config = config ? '2' : '0';
    }
    if (hosts === 'config') {
        hosts = globalConfig.hosts;
    }
    // --- 未传或 config 展开后为空数组，均回退到本机 ---
    if (!hosts?.length) {
        hosts = ['127.0.0.1'];
    }
    const bodyHash = await rpc.hashFile(sourcePath);
    if (bodyHash === false) {
        return Object.fromEntries(hosts.map(host => [getRpcAddress(host), {
            'result': false,
            'return': 'Failed to read deployment archive',
        }]));
    }
    /** --- 各主机使用独立上传流并行部署，结果保持输入顺序 --- */
    const results = await Promise.all(hosts.map(async (host) => {
        const address = getRpcAddress(host);
        const payload: Record<string, unknown> = {
            'action': 'code',
            'path': path,
            'config': config,
            'strict': strict ? '1' : '0',
        };
        if (fullDirs.length) {
            payload['fullDirs'] = fullDirs;
        }
        const command = rpc.sign(payload, globalConfig.rpcSecret, 'POST', bodyHash);
        const res = await lUndici.post(`http://${address}/${command}`, nodeFs.createReadStream(sourcePath), {
            'timeout': 180,
        });
        const content = await res.getContent();
        if (!content?.length) {
            return [address, { 'result': false, 'return': getRpcResponseError(res) }] as const;
        }
        const str = content.toString();
        return [address, { 'result': str === 'Done', 'return': str }] as const;
    }));
    return Object.fromEntries(results.filter(result => result !== undefined));
}

/**
 * --- 向本机或局域网 RPC 发送项目配置更新操作 ---
 * @param path 项目路径，相对 Kebab 根
 * @param key 要更新的键名（目前仅支持 staticVer）
 * @param value 要更新的值
 * @param hosts 局域网列表
 */
export async function sendProject(
    path: string, key: string, value: string, hosts?: string[] | 'config'
): Promise<Record<string, {
        'result': boolean;
        'return': string;
    }>> {
    if (hosts === 'config') {
        hosts = globalConfig.hosts;
    }
    // --- 未传或 config 展开后为空数组，均回退到本机 ---
    if (!hosts?.length) {
        hosts = ['127.0.0.1'];
    }
    /** --- 并行发送，各主机独立等待，结果保持输入顺序 --- */
    const results = await Promise.all(hosts.map(async (host) => {
        const address = getRpcAddress(host);
        const res = await lUndici.get(`http://${address}/` + rpc.sign({
            'action': 'project',
            'time': lTime.stamp(),
            'path': path,
            [key]: value
        }, globalConfig.rpcSecret), {
            'timeout': 5
        });
        const content = await res.getContent();
        if (!content?.length) {
            return [address, { 'result': false, 'return': getRpcResponseError(res) }] as const;
        }
        const str = content.toString();
        if (str !== 'Done') {
            debug('[CORE][sendProject] rpc server content error:', str);
        }
        return [address, { 'result': str === 'Done', 'return': str }] as const;
    }));
    return Object.fromEntries(results);
}

/**
 * --- 向本机或局域网 RPC 发送 package.json 更新操作 ---
 * @param content package.json 文件内容
 * @param hosts 局域网列表
 */
export async function sendPackage(
    content: string, hosts?: string[] | 'config'
): Promise<Record<string, {
        'result': boolean;
        'return': string;
    }>> {
    if (hosts === 'config') {
        hosts = globalConfig.hosts;
    }
    // --- 未传或 config 展开后为空数组，均回退到本机 ---
    if (!hosts?.length) {
        hosts = ['127.0.0.1'];
    }
    /** --- 并行发送，各主机独立等待，结果保持输入顺序 --- */
    const results = await Promise.all(hosts.map(async (host) => {
        const address = getRpcAddress(host);
        const res = await lUndici.get(`http://${address}/` + rpc.sign({
            'action': 'package',
            'time': lTime.stamp(),
            'content': content
        }, globalConfig.rpcSecret), {
            'timeout': 5
        });
        const resContent = await res.getContent();
        if (!resContent?.length) {
            return [address, { 'result': false, 'return': getRpcResponseError(res) }] as const;
        }
        const str = resContent.toString();
        if (str !== 'Done') {
            debug('[CORE][sendPackage] rpc server content error:', str);
        }
        return [address, { 'result': str === 'Done', 'return': str }] as const;
    }));
    return Object.fromEntries(results);
}

/**
 * --- 全量替换各节点 conf/vhost/ 中的文件，不自动 reload ---
 * @param files 文件名与 JSON 原文的非空集合；仅允许直接 .json 文件名，内容为 IVhost 或 IVhost[]
 * @param hosts 节点列表，config 使用全局 hosts；省略或列表为空时更新本机
 * @returns 各节点的写入结果；成功表示目录替换完成，需自行调用 sendReload 生效
 */
export async function sendVhost(
    files: Record<string, string>, hosts?: string[] | 'config'
): Promise<Record<string, {
        'result': boolean;
        'return': string;
    }>> {
    if (hosts === 'config') {
        hosts = globalConfig.hosts;
    }
    if (!hosts?.length) {
        hosts = ['127.0.0.1'];
    }
    // --- 每个节点独立发送和返回，失败节点可单独重试 ---
    const results = await Promise.all(hosts.map(async (host) => {
        const address = getRpcAddress(host);
        try {
            const body = lText.stringifyJson(files);
            const command = rpc.sign({ 'action': 'vhost' }, globalConfig.rpcSecret, 'POST', rpc.hash(body));
            const res = await lUndici.post(`http://${address}/${command}`, body, {
                'timeout': 30,
            });
            const content = await res.getContent();
            if (!content?.length) {
                return [address, { 'result': false, 'return': getRpcResponseError(res) }] as const;
            }
            const str = content.toString();
            return [address, { 'result': str === 'Done', 'return': str }] as const;
        }
        catch {
            return [address, { 'result': false, 'return': 'Network error' }] as const;
        }
    }));
    return Object.fromEntries(results);
}

/** --- log 设置的选项 --- */
export interface ILogOptions {
    /** --- 当前请求路径 --- */
    'path'?: string;
    /** --- 站点完整基础 URL --- */
    'urlFull'?: string;
    /** --- 主机名，用于日志分目录，默认 system --- */
    'hostname'?: string;
    /** --- 原始 HTTP 请求对象 --- */
    'req'?: http2.Http2ServerRequest | http.IncomingMessage | null;
    /** --- GET 查询参数 --- */
    'get'?: Record<string, any>;
    /** --- 请求头 --- */
    'headers'?: http.IncomingHttpHeaders;
    /** --- HTTP 请求方法，如 GET、POST --- */
    'method'?: string;
    /** --- HTTP 响应状态码 --- */
    'status'?: number;
    /** --- 响应耗时（ms，不含 _asyncTask 后台等待） --- */
    'costMs'?: number;
    /** --- _asyncTask 等响应后收尾耗时（ms） --- */
    'asyncMs'?: number;
    /** --- 客户端是否中途断开 --- */
    'aborted'?: boolean;
    /** --- 是否经过反向代理 --- */
    'rproxy'?: boolean;
}

logWriter.setErrorReporter((msg: string, err: unknown) => {
    display(msg, err);
});

/**
 * --- 立即将缓冲中的文件日志全部刷盘 ---
 * @returns 已入队日志全部落盘后完成
 */
export function flushLog(): Promise<void> {
    return logWriter.flush();
}

/**
 * --- 写入文件日志，不采集 Cookie、Session 或请求体 ---
 * 通过缓冲队列聚合写盘以降低高频目录检查与文件开关开销，必要时可调用 flushLog 等待落盘。
 * @param opt 选项
 * @param msg 自定义内容
 * @param fend 文件名追加
 * @returns 无返回值
 */
export function log(opt: sCtr.Ctr | ILogOptions, msg: string, fend: string = ''): void {
    // --- 解析请求上下文 ---
    let req: http2.Http2ServerRequest | http.IncomingMessage | null;
    let headers: http.IncomingHttpHeaders;
    let get: Record<string, kebab.Json>;
    let wpath: string;
    let urlFull: string;
    let hostname: string;
    let method: string | undefined;
    let status: number | undefined;
    let costMs: number | undefined;
    let asyncMs: number | undefined;
    let aborted: boolean | undefined;
    let rproxy: boolean | undefined;
    if (opt instanceof sCtr.Ctr) {
        req = opt.getPrototype('_req') ?? null;
        headers = opt.getPrototype('_headers') ?? {};
        get = opt.getPrototype('_get') ?? {};
        const config = opt.getPrototype('_config');
        wpath = config?.const?.path ?? '';
        urlFull = config?.const?.urlFull ?? '';
        hostname = config?.const?.hostname ?? '';
    }
    else {
        req = opt.req ?? null;
        headers = opt.headers ?? {};
        get = opt.get ?? {};
        wpath = opt.path ?? '';
        urlFull = opt.urlFull ?? '';
        hostname = opt.hostname ?? '';
        method = opt.method;
        status = opt.status;
        costMs = opt.costMs;
        asyncMs = opt.asyncMs;
        aborted = opt.aborted;
        rproxy = opt.rproxy;
    }
    if (hostname === '') {
        hostname = 'system';
    }
    hostname = hostname.replace(/:/g, '_');

    // --- 提取客户端 IP 与构建日志目录 ---
    const realIp = req?.socket?.remoteAddress ?? '';
    const ipss = req ? ips(headers) : {
        'cf': '',
        'x': ''
    };
    /** --- 文件和内容统一使用同一时间点 --- */
    const now = new Date();
    const [y, m, d, h] = lTime.format(null, 'Y-m-d-H', now).split('-');
    const dir = kebab.LOG_CWD + hostname + fend + '/' + y + '/' + m + '/' + d + '/';

    // --- 拼接日志 URL 并对 URL 及消息中的敏感查询参数脱敏，避免凭据明文落盘 ---
    const sensitive = new RegExp(
        '^(_auth|auth|token|access_token|refresh_token|password|passwd|pwd|secret|' +
        'rpcsecret|api_key|apikey|skey|akey|private_key|code|sid|session|jwt|ticket)$',
        'i'
    );
    const redactQuery = (queryStr: string): string => queryStr.split('&').map(part => {
        const eq = part.indexOf('=');
        if (eq === -1) {
            return part;
        }
        const key = part.slice(0, eq);
        let decodedKey = key;
        try {
            decodedKey = decodeURIComponent(key);
        }
        catch {
            // --- 非法编码保留原键名判断 ---
        }
        return sensitive.test(decodedKey) ? `${key}=[REDACTED]` : part;
    }).join('&');
    const rawUrl = urlFull + wpath + (Object.keys(get).length ? '?' + lText.queryStringify(get) : '');
    const qIndex = rawUrl.indexOf('?');
    const safeUrl = qIndex === -1
        ? rawUrl
        : rawUrl.slice(0, qIndex + 1) + redactQuery(rawUrl.slice(qIndex + 1));
    const safeMsg = msg.includes('?')
        ? msg.replace(/https?:\/\/[^\s"'<>]+/gi, (matched) => {
            const idx = matched.indexOf('?');
            if (idx === -1) {
                return matched;
            }
            const hashIdx = matched.indexOf('#', idx + 1);
            const queryPart = hashIdx === -1 ? matched.slice(idx + 1) : matched.slice(idx + 1, hashIdx);
            const hashPart = hashIdx === -1 ? '' : matched.slice(hashIdx);
            return matched.slice(0, idx + 1) + redactQuery(queryPart) + hashPart;
        })
        : msg;

    // --- 按配置的日志格式加入缓冲队列 ---
    const format = globalConfig.logFormat ?? 'jsonl';
    if (format === 'jsonl') {
        const record: Record<string, unknown> = {
            'time': lTime.format(null, 'H:i:s', now),
            'unix': lTime.stamp(now),
            'url': safeUrl,
            'userAgent': headers['user-agent'] ?? '',
            'realIp': realIp,
            'cfIp': ipss.cf,
            'xIp': ipss.x,
            'osMem': lText.sizeFormat(os.totalmem() - os.freemem(), ''),
            'procMem': lText.sizeFormat(process.memoryUsage().rss, ''),
            'message': safeMsg,
        };
        if (method !== undefined) {
            record.method = method;
        }
        if (status !== undefined) {
            record.status = status;
        }
        if (costMs !== undefined) {
            record.costMs = costMs;
        }
        if (asyncMs !== undefined) {
            record.asyncMs = asyncMs;
        }
        if (aborted !== undefined) {
            record.aborted = aborted;
        }
        if (rproxy !== undefined) {
            record.rproxy = rproxy;
        }
        const entry = lText.stringifyJson(record) + '\n';
        logWriter.enqueue(dir, dir + h + '.jsonl', entry, false);
        return;
    }
    const line = '"' +
        lText.csvescape(lTime.format(null, 'H:i:s', now)) + '","' +
        lText.csvescape(lTime.stamp(now).toString()) + '","' +
        lText.csvescape(safeUrl) + '","' +
        lText.csvescape(headers['user-agent'] ?? 'No HTTP_USER_AGENT') + '","' +
        lText.csvescape(realIp) + '","' +
        lText.csvescape(ipss.cf) + '","' +
        lText.csvescape(ipss.x) + '","' +
        lText.csvescape(lText.sizeFormat(os.totalmem() - os.freemem(), '')) + '","' +
        lText.csvescape(lText.sizeFormat(process.memoryUsage().rss, '')) + '","' +
        lText.csvescape(safeMsg) + '"\n';
    logWriter.enqueue(dir, dir + h + '.csv', line, true);
}

/**
 * --- 获取日志内容为一个数组 ---
 * @param opt 参数
 */
export async function getLog(opt: {
    /** --- 要查询的头，如 127.0.0.1、system、www.maiyun.net 等 --- */
    'hostname': string;
    /** --- 如 2024/08/01/22 --- */
    'path': string;
    /** --- 如 -error --- */
    'fend'?: string;
    /** --- 仅显示被搜索到的行 --- */
    'search'?: string;
    /** --- 跳过条数 --- */
    'offset'?: number;
    /** --- 最大限制，默认 100 --- */
    'limit'?: number;
    /** --- 获取局域网服务器的日志，为空代表获取本机的 --- */
    'host'?: string;
}): Promise<{
    'list': string[][] | kebab.Json[];
    'total': number;
} | false> {
    opt.host ??= '127.0.0.1';
    // --- 局域网模式 ---
    const time = lTime.stamp();
    const res = await lUndici.getResponseJson('http://' + opt.host + ':' + globalConfig.rpcPort.toString() + '/' + rpc.sign({
        'action': 'log',
        'time': time,
        'hostname': opt.hostname,
        'path': opt.path,
        'fend': opt.fend,
        'search': opt.search,
        'offset': opt.offset,
        'limit': opt.limit,
    }, globalConfig.rpcSecret), {
        'timeout': 5
    });
    if (!res) {
        // --- 解析失败，系统错误 ---
        debug('[CORE][getLog] rpc server content error');
        return false;
    }
    return {
        'list': res.list,
        'total': res.total,
    };
}

/** --- 已保存监控事件的简短摘要，path 相对于 log/monitor/ --- */
export interface IMonitorEventSummary {
    /** --- 事件目录相对路径 --- */
    'path': string;
    /** --- 触发事件的进程 PID --- */
    'pid': number;
    /** --- 事件确认时间戳，单位 ms --- */
    'time': number;
    /** --- 事件来源：主线程监控或看门狗线程 --- */
    'source': 'main' | 'watchdog';
    /** --- 事件当前状态或结束原因 --- */
    'status': string;
    /** --- 触发告警的指标原因列表 --- */
    'reasons': string[];
}

/** --- 监控文件元数据；复杂格式或超过 1 MiB 的文件不提供预览 --- */
export interface IMonitorFile {
    /** --- 文件相对路径 --- */
    'path': string;
    /** --- 文件名 --- */
    'name': string;
    /** --- 文件字节数 --- */
    'size': number;
    /** --- 最后修改时间，单位 ms --- */
    'mtime': number;
    /** --- 支持的在线预览格式，不可预览时为 null --- */
    'preview': 'json' | 'text' | null;
}

/** --- 事件原始数据与可读取的文件；data 为 null 时可下载原始记录复盘 --- */
export interface IMonitorEvent {
    /** --- 事件摘要 --- */
    'summary': IMonitorEventSummary;
    /** --- 事件记录 JSON 数据，未成功加载时为 null --- */
    'data': Record<string, unknown> | null;
    /** --- 事件记录文件的读取状态 --- */
    'recordStatus': 'loaded' | 'missing' | 'too-large' | 'invalid' | 'unreadable';
    /** --- 关联的可下载诊断文件清单 --- */
    'files': IMonitorFile[];
}

/**
 * --- 通过 master RPC 读取已保存的监控数据，不依赖目标 HTTP 子进程 ---
 * @param action 要读取的监控资源
 * @param opt 读取参数，host 默认本机
 * @returns 响应对象；配置或网络错误时返回 false
 */
async function requestMonitor(action: 'monitor-events' | 'monitor-event' | 'monitor-file', opt: {
    'path'?: string;
    'offset'?: number;
    'limit'?: number;
    'preview'?: boolean;
    'host'?: string;
}): Promise<lUndiciResponse.Response | false> {
    if (!Number.isInteger(globalConfig.rpcPort) || typeof globalConfig.rpcSecret !== 'string') {
        return false;
    }
    const command = rpc.sign({
        'action': action,
        'time': lTime.stamp(),
        'path': opt.path,
        'offset': opt.offset,
        'limit': opt.limit,
        'preview': opt.preview,
    }, globalConfig.rpcSecret);
    const res = await lUndici.get(`http://${opt.host ?? '127.0.0.1'}:${globalConfig.rpcPort}/${command}`, {
        'timeout': action === 'monitor-file' ? 300 : 5,
        'follow': 0,
    });
    if (res.error || !res.headers) {
        await res.getRawStream()?.dump({ 'limit': 4096 });
        return false;
    }
    return res;
}

/**
 * --- 获取某天已保存的监控事件，按目录时间倒序分页 ---
 * @param opt path 为 YYYY/MM/DD，默认目标服务器的当天；offset 默认 0，limit 默认 20、最多 100
 * @returns 事件列表和总数；无事件时返回空列表，参数、配置或读取错误时返回 false
 */
export async function getMonitorEvents(opt: {
    'path'?: string;
    'offset'?: number;
    'limit'?: number;
    /** --- 与 getLog 相同，使用目标服务器的 RPC 端口和密钥 --- */
    'host'?: string;
} = {}): Promise<{ 'list': IMonitorEventSummary[]; 'total': number; } | false> {
    const res = await requestMonitor('monitor-events', opt);
    if (res === false) {
        return false;
    }
    const text = await res.getText();
    if (text === null) {
        return false;
    }
    const result = lText.parseJson<{ 'result': number; 'list': IMonitorEventSummary[]; 'total': number; }>(text);
    if (!result || result.result !== 1 || !Array.isArray(result.list) || !Number.isSafeInteger(result.total)) {
        return false;
    }
    return { 'list': result.list, 'total': result.total };
}

/**
 * --- 读取事件详情和文件清单；只解析事件记录，不解析 Profile 或堆快照 ---
 * @param opt path 使用 getMonitorEvents 返回的事件路径；host 默认本机
 * @returns 事件详情；不存在时返回 null，参数、配置或读取错误时返回 false
 */
export async function getMonitorEvent(opt: {
    'path': string;
    'host'?: string;
}): Promise<IMonitorEvent | null | false> {
    const res = await requestMonitor('monitor-event', opt);
    if (res === false) {
        return false;
    }
    const text = await res.getText();
    if (text === null) {
        return false;
    }
    const result = lText.parseJson<{ 'result': number; 'data': IMonitorEvent | null; }>(text);
    if (!result || result.result !== 1 || result.data === undefined) {
        return false;
    }
    return result.data;
}

/**
 * --- 获取监控原始文件的响应，可使用 getStream() 下载；小文件可用 getText()/getJson() 预览 ---
 * @param opt path 使用事件 files 中的文件路径；preview=true 只允许 1 MiB 内的 JSON/调用栈文本；host 默认本机
 * @returns 文件响应；不存在时返回 null，参数、预览限制、配置或读取错误时返回 false；流消费或销毁由调用方负责
 */
export async function getMonitorFile(opt: {
    'path': string;
    'preview'?: boolean;
    'host'?: string;
}): Promise<lUndiciResponse.Response | null | false> {
    const res = await requestMonitor('monitor-file', opt);
    if (res === false) {
        return false;
    }
    if (res.headers?.['http-code'] === 200 && res.headers['x-kebab-monitor-file'] === '1') {
        return res;
    }
    // --- 有界丢弃错误响应；直接 destroy 未消费的 Undici 流会产生未处理的 AbortError ---
    await res.getRawStream()?.dump({ 'limit': 4096 });
    return res.headers?.['http-code'] === 404 ? null : false;
}

/**
 * --- 获取目录内文件/文件夹列表 ---
 * @param opt 参数
 */
export async function ls(opt: {
    /** --- 相对运行根目录的路径，如 2024/08/01/22，可带首尾 /；拒绝越界的 .. 和软链接 --- */
    'path': string;
    'encoding'?: BufferEncoding;
    /** --- 获取局域网服务器的目录列表，为空代表获取本机的 --- */
    'host'?: string;
}): Promise<Array<{
        'isFile': boolean;
        'isDirectory': boolean;
        'isSymbolicLink': boolean;
        'name': string;
    }>> {
    opt.host ??= '127.0.0.1';
    // --- 局域网模式 ---
    const time = lTime.stamp();
    const res = await lUndici.get('http://' + opt.host + ':' + globalConfig.rpcPort.toString() + '/' + rpc.sign({
        'action': 'ls',
        'time': time,
        'path': opt.path,
        'encoding': opt.encoding,
    }, globalConfig.rpcSecret), {
        'timeout': 5
    });
    const content = await res.getContent();
    if (!content) {
        return [];
    }
    const str = content.toString();
    const j = lText.parseJson<any>(str);
    if (!j) {
        return [];
    }
    return j.data;
}

/**
 * --- 完整的克隆一份数组/对象 ---
 * @param obj 要克隆的对象
 */
export function clone<T>(obj: T): T {
    const isArray = obj instanceof Array;
    const newObj: any = isArray ? [] : {};
    const keys = isArray ? (obj as any[]).keys() : Object.keys(obj as object);
    for (const key of keys) {
        const val = (obj as any)[key];
        let clonedValue: any;
        if (val instanceof Date) {
            clonedValue = new Date(val.getTime());
        }
        else if (val instanceof FormData) {
            const fd = new FormData();
            for (const item of val) {
                fd.append(item[0], item[1]);
            }
            clonedValue = fd;
        }
        else if (val === null) {
            clonedValue = null;
        }
        else if (typeof val === 'object') {
            clonedValue = clone(val);
        }
        else {
            clonedValue = val;
        }
        if (!isArray && ((key === '__proto__') || (key === 'prototype') || (key === 'constructor'))) {
            Object.defineProperty(newObj, key, {
                'configurable': true,
                'enumerable': true,
                'value': clonedValue,
                'writable': true,
            });
        }
        else {
            newObj[key] = clonedValue;
        }
    }
    return newObj;
}

/**
 * --- 打印调试信息，线上环境不会打印 ---
 * @param message 参数
 * @param optionalParams 参数
 */
export function debug(message?: any, ...optionalParams: any[]): void {
    if (!globalConfig.debug) {
        return;
    }
    // eslint-disable-next-line no-console
    console.debug(`KE-DEBUG ${lTime.format(null, 'Y-m-d H:i:s')}`, message, ...optionalParams);
}

/**
 * --- 向控制台直接显示内容，一般情况下禁止使用 ---
 * @param message 参数
 * @param optionalParams 参数
 */
export function display(message?: any, ...optionalParams: any[]): void {
    // eslint-disable-next-line no-console
    console.log(`KE-DISPLAY ${lTime.format(null, 'Y-m-d H:i:s')}`, message, ...optionalParams);
}

/**
 * --- 提交 HTTP 响应状态和头部，兼容 HTTP/1.1 与 HTTP/2 ---
 *
 * `setHeader()` 只暂存或修改单个头部，不会发送响应头，也不能提交状态码；在响应头提交前可反复调用。
 * 本方法会立即提交状态码和此前设置的全部头部，必须在所有 `setHeader()` 调用之后、首次
 * `write()`、`end()` 或 `pipe()` 之前调用。提交后再调用 `setHeader()` 会抛出 `ERR_HTTP_HEADERS_SENT`。
 *
 * 普通控制器应设置 `_httpCode`、调用 `_res.setHeader()` 并直接返回内容，由路由层统一提交响应头。
 * 仅框架内部或手动接管响应（错误、重定向、代理、流式输出等）时才应直接调用本方法。
 *
 * @param res 响应对象
 * @param statusCode HTTP 状态码
 * @param headers 随本次提交附加的头部；通常优先在提交前使用 `setHeader()`
 * @returns 无返回值
 */
export function writeHead(
    res: http2.Http2ServerResponse | http.ServerResponse, statusCode: number, headers?: http.OutgoingHttpHeaders
): void {
    if (res instanceof http2.Http2ServerResponse) {
        res.writeHead(statusCode, headers);
    }
    else {
        res.writeHead(statusCode, headers);
    }
}

/**
 * --- 提交服务器发送事件（SSE）响应头 ---
 *
 * 在发送第一条事件前调用一次，固定提交状态码 200、事件流内容类型和禁止缓存头部。
 * SSE 的内容长度和结束时间未知，因此不设置 `content-length`；调用后响应头已经提交，
 * 不能再调用 `setHeader()`，后续应使用 `write()` 持续发送事件，并由调用方在结束时关闭响应。
 *
 * @param res 响应对象
 * @returns 无返回值
 */
export function writeEventStreamHead(res: http2.Http2ServerResponse | http.ServerResponse): void {
    writeHead(res, 200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-store',
        'x-accel-buffering': 'no',
    });
}

/** --- 单条 SSE 事件帧选项 --- */
export interface IEventStreamOptions {
    /** --- 可选事件名（对应 event: 字段，自动去除换行） --- */
    'event'?: string;
    /** --- 可选事件 ID（对应 id: 字段，供断线续传） --- */
    'id'?: string | number;
    /** --- 可选客户端建议重连毫秒数（对应 retry: 字段） --- */
    'retry'?: number;
}

/**
 * --- 按 WHATWG Server-Sent Events 协议格式化单条事件帧 ---
 * 对象与数组自动 JSON 序列化；字符串按行拆分为多条 `data:`，并剥离 event/id 中的换行防止帧注入。
 * @param data 事件载荷（字符串或可 JSON 序列化的值）
 * @param opt 可选 event / id / retry 字段
 * @returns 以双换行结尾的标准 SSE 文本帧
 */
export function formatEventStream(
    data: string | Record<string, unknown> | unknown[],
    opt?: IEventStreamOptions
): string {
    const lines: string[] = [];
    if (opt?.event) {
        const cleanEvent = opt.event.replace(/[\r\n]+/g, '');
        if (cleanEvent) {
            lines.push(`event: ${cleanEvent}`);
        }
    }
    if (opt?.id !== undefined && opt.id !== null) {
        const cleanId = String(opt.id).replace(/[\r\n]+/g, '');
        lines.push(`id: ${cleanId}`);
    }
    if (typeof opt?.retry === 'number' && Number.isFinite(opt.retry) && opt.retry >= 0) {
        lines.push(`retry: ${Math.floor(opt.retry)}`);
    }
    const raw = typeof data === 'string' ? data : JSON.stringify(data);
    for (const part of raw.split(/\r\n|\r|\n/)) {
        lines.push(`data: ${part}`);
    }
    return `${lines.join('\n')}\n\n`;
}

/**
 * --- 向 SSE 响应写入单条标准事件帧 ---
 * @param res 响应对象或 PassThrough/Socket 流
 * @param data 事件载荷
 * @param opt 可选 event / id / retry 字段
 * @returns 无返回值
 */
export function writeEventStream(
    res: http2.Http2ServerResponse | http.ServerResponse | net.Socket,
    data: string | Record<string, unknown> | unknown[],
    opt?: IEventStreamOptions
): void {
    write(res, formatEventStream(data, opt));
}

/**
 * --- 向 SSE 响应写入注释保活心跳帧（`: <comment>\n\n`） ---
 * @param res 响应对象或 Socket
 * @param comment 注释文本，默认 `'ping'`（自动去除换行）
 * @returns 无返回值
 */
export function writeEventStreamComment(
    res: http2.Http2ServerResponse | http.ServerResponse | net.Socket,
    comment: string = 'ping'
): void {
    const clean = comment.replace(/[\r\n]+/g, ' ').trim();
    write(res, `:${clean ? ' ' + clean : ''}\n\n`);
}

/**
 * --- 向 res 发送数据 ---
 * @param res 响应对象
 * @param data 数据
 */
export function write(
    res: http2.Http2ServerResponse | http.ServerResponse | net.Socket, data: string | Buffer
): void {
    if (res instanceof http2.Http2ServerResponse) {
        res.write(data);
    }
    else if (res instanceof net.Socket) {
        res.write(data);
    }
    else {
        res.write(data);
    }
}

/**
 * --- 加载 .env 文件到 process.env，若文件不存在则跳过 ---
 * @param dir .env 文件所在目录路径（以 / 结尾）
 */
export async function loadEnv(dir: string): Promise<void> {
    const content = await lFs.getContent(dir + '.env', 'utf8');
    if (!content) {
        return;
    }
    const lines = content.split('\n');
    for (const line of lines) {
        const trimmed = line.trim();
        // --- 空行或注释行跳过 ---
        if (!trimmed || trimmed.startsWith('#')) {
            continue;
        }
        const eqIndex = trimmed.indexOf('=');
        if (eqIndex === -1) {
            continue;
        }
        const key = trimmed.slice(0, eqIndex).trim();
        let val = trimmed.slice(eqIndex + 1).trim();
        // --- 去掉首尾引号 ---
        if ((val.startsWith('\'') && val.endsWith('\'')) || (val.startsWith('"') && val.endsWith('"'))) {
            val = val.slice(1, -1);
        }
        process.env[key] = val;
    }
}

/**
 * --- 将配置对象中的 ${ENV_VAR} 占位符替换为 process.env 的值 ---
 * @param obj 配置对象
 */
export function resolveEnvVars(obj: Record<string, any>): void {
    for (const key in obj) {
        if (typeof obj[key] === 'string') {
            obj[key] = obj[key].replace(/\$\{([^}]+)\}/g, (_: string, envKey: string) => {
                return process.env[envKey] ?? '';
            });
        }
        else if (typeof obj[key] === 'object' && obj[key] !== null) {
            resolveEnvVars(obj[key]);
        }
    }
}
