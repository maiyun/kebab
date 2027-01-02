/**
 * Project: Kebab, User: JianSuoQiYue
 * Date: 2019-5-15 16:49:39
 * Last: 2020-04-06 20:51:06, 2022-9-29 15:18:16, 2022-12-29 00:01:30, 2024-3-6 17:53:14, 2024-5-31 17:29:52, 2025-6-13 15:47:02, 2025-9-23 12:51:49, 2026-8-22
 */
import * as net from 'net';
import * as textUtil from '#kebab/lib/text/util.js';
import * as textPath from '#kebab/lib/text/path.js';
import * as kebab from '#kebab/index.js';
import * as lFs from './fs.js';
import * as lCore from './core.js';

/**
 * --- 将数字或纯整数字符串严格解析为安全整数，支持可选范围边界 ---
 * @param val 待解析的值（number 或十进制整数字符串，允许前后空白和可选负号）
 * @param opt 可选范围限制（min 最小值、max 最大值）
 * @returns 规范化后的安全整数，不合法或超出范围返回 null
 */
export function parseSafeInt(val: unknown, opt: {
    'min'?: number;
    'max'?: number;
} = {}): number | null {
    let num: number;
    if (typeof val === 'number') {
        num = val;
    }
    else if (typeof val === 'string') {
        const str = val.trim();
        if (!/^-?\d+$/.test(str)) {
            return null;
        }
        num = Number(str);
    }
    else {
        return null;
    }
    if (!Number.isSafeInteger(num)) {
        return null;
    }
    if (num === 0) {
        num = 0;
    }
    if (opt.min !== undefined && num < opt.min) {
        return null;
    }
    if (opt.max !== undefined && num > opt.max) {
        return null;
    }
    return num;
}

/**
 * --- 解析三段正式发行版本 X.Y.Z，不接受前导零、预发行和构建后缀 ---
 * @param value 待解析的版本
 * @returns 三段安全整数，无效时返回 null
 */
export function parseVersion(value: unknown): [number, number, number] | null {
    if ((typeof value !== 'string') || (value.length > 64)) {
        return null;
    }
    const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(value);
    // --- $ 可匹配末尾换行前的位置，必须额外确认匹配完整输入 ---
    if (match?.[0] !== value) {
        return null;
    }
    const parts: [number, number, number] = [Number(match[1]), Number(match[2]), Number(match[3])];
    return parts.every(Number.isSafeInteger) ? parts : null;
}

/**
 * --- 逐段比较三段正式发行版本 X.Y.Z，不按字符串或浮点数比较 ---
 * @param version 待比较的版本
 * @param target 目标版本
 * @returns 小于返回 -1，等于返回 0，大于返回 1；任一版本无效时返回 null
 */
export function compareVersion(version: unknown, target: unknown): -1 | 0 | 1 | null {
    const current = parseVersion(version);
    const other = parseVersion(target);
    if (!current || !other) {
        return null;
    }
    for (let index = 0; index < current.length; index++) {
        if (current[index] !== other[index]) {
            return current[index] < other[index] ? -1 : 1;
        }
    }
    return 0;
}

/**
 * --- 将文件大小格式化为带单位的字符串 ---
 * @param size 文件大小
 * @param spliter 分隔符
 */
export function sizeFormat(size: number, spliter: string = ' '): string {
    const units = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];
    let i = 0;
    while (i < units.length - 1 && size >= 1024.0) {
        size /= 1024.0;
        i++;
    }
    return (Math.round(size * 100) / 100).toString() + spliter + units[i];
}

/**
 * --- 解析主机名和端口号 ---
 * @param host 如 example.com:8080、[::1]:8080
 */
export function parseHost(host: string): {
    'rawHostname': string;
    'hostname': string;
    'port': string | null;
} {
    const rtn = {
        'rawHostname': host,
        'hostname': host,
        'port': null as string | null,
    };
    const match = /^(\[?([\w:.-]+?)\]?)(:([0-9]{1,}))?$/.exec(host);
    if (!match) {
        return rtn;
    }
    rtn.rawHostname = match[1];
    rtn.hostname = match[2];
    if (match[4]) {
        rtn.port = match[4];
    }
    return rtn;
}

/**
 * --- 格式化一段 URL ---
 * @param url
 */
export function parseUrl(url: string): kebab.IUrlParse {
    // --- test: https://ab-3dc:aak9()$@github.com:80/nodejs/node/blob/master/lib/url.js?mail=abc@def.com#223 ---
    const rtn: kebab.IUrlParse = {
        'protocol': null,
        'auth': null,
        'user': null,
        'pass': null,
        'host': null,
        'hostname': null,
        'port': null,
        'pathname': '/',
        'path': null,
        'query': null,
        'hash': null
    };
    const hash = url.indexOf('#');
    if (hash > -1) {
        rtn['hash'] = url.slice(hash + 1);
        url = url.slice(0, hash);
    }
    const query = url.indexOf('?');
    if (query > -1) {
        rtn['query'] = url.slice(query + 1);
        url = url.slice(0, query);
    }
    const protocol = url.indexOf(':');
    if (protocol > -1) {
        rtn['protocol'] = url.slice(0, protocol + 1).toLowerCase();
        url = url.slice(protocol + 1);
        if (url.startsWith('//')) {
            url = url.slice(2);
        }
        const slash = url.indexOf('/');
        const backslash = url.indexOf('\\');
        let path = -1;
        if (slash !== -1 && backslash !== -1) {
            path = Math.min(slash, backslash);
        }
        else {
            path = slash !== -1 ? slash : backslash;
        }
        if (path > -1) {
            rtn['pathname'] = url.slice(path);
            url = url.slice(0, path);
        }
        const auth = url.indexOf('@');
        if (auth > -1) {
            const authStr = url.slice(0, auth);
            const authSplit = authStr.indexOf(':');
            if (authSplit > -1) {
                // --- 有密码 ---
                rtn['user'] = authStr.slice(0, authSplit);
                rtn['pass'] = authStr.slice(authSplit + 1);
                rtn['auth'] = rtn['user'] + ':' + rtn['pass'];
            }
            else {
                rtn['user'] = authStr;
                rtn['auth'] = authStr;
            }
            url = url.slice(auth + 1);
        }
        if (url) {
            // --- 只剩下 host 了 ---
            const hostInfo = parseHost(url);
            rtn['hostname'] = hostInfo.hostname.toLowerCase();
            rtn['port'] = hostInfo.port;
            rtn['host'] = url;
        }
    }
    else {
        // --- 没有 protocol ---
        rtn['pathname'] = url;
    }
    // --- 组合 ---
    rtn['path'] = rtn['pathname'] + (rtn['query'] ? '?' + rtn['query'] : '');
    return rtn;
}

/**
 * --- 判断两个 URL 是否属于同源地址 ---
 * @param from 来源 URL
 * @param to 目标 URL
 */
export function isSameOrigin(from: string, to: string): boolean {
    const fromUri = parseUrl(from);
    const toUri = parseUrl(to);
    if (!fromUri.protocol || !fromUri.hostname || !toUri.protocol || !toUri.hostname) {
        return false;
    }
    const getPort = (uri: kebab.IUrlParse): string => {
        if (uri.port) {
            return uri.port;
        }
        return uri.protocol === 'https:' ? '443' : '80';
    };
    return (
        (fromUri.protocol === toUri.protocol) &&
        (fromUri.hostname === toUri.hostname) &&
        (getPort(fromUri) === getPort(toUri))
    );
}

/**
 * --- 限定结果不能逃逸出基准路径；HTTP 地址按浏览器路径规则比较 ---
 * @param from 基准路径
 * @param limit 是否启用限制
 * @param rtn 已解析的目标地址
 * @returns 限制后的目标地址或基准目录
 */
function urlResolveLimit(from: string, limit: boolean, rtn: string): string {
    if (!limit) {
        return rtn;
    }
    const base = urlAtom(from).split(/[?#]/, 1)[0].replace(/\/+$/, '') + '/';
    const path = rtn.split(/[?#]/, 1)[0];
    if (/^https?:\/\//i.test(base)) {
        return textPath.urlWithinHttpBase(base, rtn) ? rtn : base;
    }
    if ((path === base.slice(0, -1)) || path.startsWith(base)) {
        return rtn;
    }
    return base;
}

/**
 * --- 将相对路径根据基准路径进行转换 ---
 * @param from 基准路径
 * @param to 相对路径
 * @param limit 是否将基准路径视作目录并限定结果不能逃逸，默认 false
 * @returns 转换后的地址，超出限定目录时返回基准目录
 */
export function urlResolve(from: string, to: string, limit = false): string {
    from = from.replace(/\\/g, '/');
    to = to.replace(/\\/g, '/');
    if (limit) {
        // --- 限定模式下，开头的 / 代表从 from 内部开始，而不是系统根目录 ---
        to = to.replace(/^\/+/, '');
        if (to && !to.startsWith('?') && !to.startsWith('#')) {
            from = from.replace(/[?#].*$/, '').replace(/\/+$/, '') + '/';
        }
    }
    // --- to 为空，直接返回 form ---
    if (to === '') {
        return urlAtom(from);
    }
    // --- 获取 from 的 scheme, host, path ---
    const f = parseUrl(from);
    // --- 以 // 开头的，加上 from 的 protocol 返回 ---
    if (to.startsWith('//')) {
        return urlAtom(f.protocol ? f.protocol + to : to);
    }
    if (f.protocol) {
        // --- 获取小写的 protocol ---
        from = f.protocol + from.slice(f.protocol.length);
    }
    // --- 获取 to 的 scheme, host, path ---
    const t = parseUrl(to);
    // --- 已经是绝对路径，直接返回 ---
    if (t.protocol) {
        // --- 获取小写的 protocol ---
        return urlResolveLimit(from, limit, urlAtom(t.protocol + to.slice(t.protocol.length)));
    }
    // --- # 或 ? 替换后返回 ---
    if (to.startsWith('#') || to.startsWith('?')) {
        const sp = to.startsWith('?') ? from.search(/[?#]/) : from.indexOf('#');
        if (sp !== -1) {
            return urlAtom(from.slice(0, sp) + to);
        }
        else {
            return urlAtom(from + to);
        }
    }
    // --- 处理后面的尾随路径 ---
    let abs = (f.auth ? f.auth + '@' : '') + (f.host ?? '');
    if (to.startsWith('/')) {
        // -- abs 类似是 /xx/xx ---
        abs += to;
    }
    else {
        // --- to 是 xx/xx 这样的 ---
        // --- 移除基准 path 不是路径的部分，如 /ab/c 变成了 /ab，/ab 变成了 空 ---
        const path = f.pathname.replace(/\/[^/]*$/g, '');
        // --- abs 是 /xx/xx 了，因为如果 path 是空，则跟上了 /，如果 path 不为空，也是 / 开头 ---
        abs += path + '/' + to;
    }
    // --- 返回最终结果 ---
    if (f.protocol && (f.protocol !== 'file:') && !f.host) {
        // --- 类似 c:/ ---
        return urlResolveLimit(from, limit, urlAtom(f.protocol + abs));
    }
    else {
        // --- 类似 http:// ---
        return urlResolveLimit(from, limit, urlAtom((f.protocol ? f.protocol + '//' : '') + abs));
    }
}

/**
 * --- 将路径中的 ../ ./ 都按规范妥善处理 ---
 * @param url 要处理的地址；相对路径保留无法抵消的 .. 段
 * @returns 规范化后的地址，查询和片段保持不变
 */
export function urlAtom(url: string): string {
    return textPath.urlAtom(url);
}

export const REGEXP_EMAIL = /^[-_\w.]+@[-_\w.]+\.([a-zA-Z]+)$/i;

/**
 * --- 是否是邮件地址 ---
 * @param email
 */
export function isEMail(email: string): boolean {
    return REGEXP_EMAIL.test(email);
}

/**
 * --- 是否是 IPv4（基于 Node 原生 net.isIPv4，严格校验） ---
 * @param ip
 */
export function isIPv4(ip: string): boolean {
    return net.isIPv4(ip);
}

/**
 * --- 是否是 IPv6（基于 Node 原生 net.isIPv6，严格校验） ---
 * @param ip
 */
export function isIPv6(ip: string): boolean {
    return net.isIPv6(ip);
}

/** --- 无回溯域名格式正则（支持 Punycode 顶级域，禁止空白/控制字符） --- */
export const REGEXP_DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/i;

/**
 * --- 判断是否是域名 ---
 * @param domain 域名
 * @return bool
 */
export function isDomain(domain: string): boolean {
    return domain.length <= 253 && REGEXP_DOMAIN.test(domain);
}

/** --- 可打印的 ascii 字符集 --- */
export const REGEXP_ASCII = /^[\x20-\x7E]*$/;

/**
 * --- 判断是否在 ascii 字符集内，仅可输入部分 ---
 * @param text 要判断的文本
 */
export function isAscii(text: string): boolean {
    return REGEXP_ASCII.test(text);
}

/**
 * --- 换行替换为别的 ---
 * @param str 要替换的字符串
 * @param to 换行替换符
 */
export function nlReplace(str: string, to: string = '\n'): string {
    str = str.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    if (to !== '\n') {
        str = str.replace(/\n/g, to);
    }
    return str;
}

/** --- Tld 列表 --- */
let tldList: string[];

/** --- 解析后的 domain --- */
export interface IDomain {
    /** --- 顶级域名，如 com、co.uk --- */
    'tld': string | null;
    /** --- 二级域名主体 --- */
    'sld': string | null;
    /** --- 主域名（sld.tld） --- */
    'domain': string | null;
    /** --- 子域名前缀 --- */
    'sub': string | null;
}

/**
 * --- 解析域名并获取 tld/sld/domain/sub ---
 * @param domain 域名
 */
export async function parseDomain(domain: string): Promise<IDomain> {
    const rtn: IDomain = {
        'tld': null,
        'sld': null,
        'domain': null,
        'sub': null,
    };
    if (!isDomain(domain)) {
        return rtn;
    }
    const arr = domain.split('.');
    if (arr.length === 1) {
        rtn.tld = arr[0].toLowerCase();
        rtn.domain = rtn.tld;
    }
    else {
        if (!tldList) {
            tldList = JSON.parse(await lFs.getContent(kebab.LIB_PATH + 'text/tld.json', 'utf8') ?? '[]');
        }
        const last2 = (arr[arr.length - 2] + '.' + arr[arr.length - 1]).toLowerCase();
        if (tldList.includes(last2)) {
            // --- last2 就是 tld ---
            rtn.tld = last2;
            if (arr.length === 2) {
                // --- 没有 sld ---
                rtn.domain = last2;
                return rtn;
            }
            rtn.sld = arr[arr.length - 3].toLowerCase();
            rtn.domain = rtn.sld + '.' + rtn.tld;
            // --- 判断是否有 sub ---
            if (arr.length === 3) {
                return rtn;
            }
            arr.splice(-3);
            rtn.sub = arr.join('.').toLowerCase();
        }
        else {
            rtn.tld = arr[arr.length - 1].toLowerCase();
            rtn.sld = arr[arr.length - 2].toLowerCase();
            rtn.domain = rtn.sld + '.' + rtn.tld;
            // --- 判断是否有 sub ---
            if (arr.length === 2) {
                return rtn;
            }
            arr.splice(-2);
            rtn.sub = arr.join('.').toLowerCase();
        }
    }
    return rtn;
}

/**
 * --- 传入正则进行匹配 str 是否有一项满足 ---
 * @param str 要检测的字符串
 * @param regs 正则列表
 */
export function match(str: string, regs: RegExp[]): boolean {
    for (const reg of regs) {
        if (reg.test(str)) {
            return true;
        }
    }
    return false;
}

// --- 以下是适用于中国大陆的方法 ---

/**
 * --- 判断手机号是否是 11 位，不做真实性校验 ---
 * @param p 手机号
 */
export function isPhoneCN(p: string): boolean {
    return /^1[0-9]{10}$/.test(p);
}

/**
 * --- 是否是中国大陆身份证号码 ---
 * @param idcard 身份证号
 */
export function isIdCardCN(idcard: string): boolean {
    if (!/^\d{17}[\dX]$/.test(idcard)) {
        return false;
    }
    // --- 取出本码 ---
    const idcardBase = idcard.slice(0, 17);
    // --- 取出校验码 ---
    const verifyCode = idcard.slice(17, 18);
    // --- 加权因子 ---
    const factor = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
    // --- 校验码对应值 ---
    const verifyCodeList = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2'];
    // --- 根据前17位计算校验码 ---
    let total = BigInt(0);
    for (let i = 0; i < 17; i++) {
        total += BigInt(idcardBase.slice(i, i + 1)) * BigInt(factor[i]);
    }
    // --- 取模 ---
    const mod = total % BigInt(11);
    // --- 比较校验码 ---
    return verifyCode === verifyCodeList[Number(mod)];
}

/**
 * --- 将对象转换为 query string ---
 * @param query 要转换的对象
 * @param encode 是否转义，默认为 true
 */
export function queryStringify(query: Record<string, any>, encode?: boolean): string;
/**
 * --- 将对象转换为 query string ---
 * @param query 要转换的对象
 * @param options 选项
 */
export function queryStringify(query: Record<string, any>, options: {
    /** --- 等号分隔符，默认 = --- */
    'equal'?: string;
    /** --- 连字符分隔符，默认 & --- */
    'hyphen'?: string;
}): string;
export function queryStringify(query: Record<string, any>, encode: boolean | {
    /** --- 等号分隔符，默认 = --- */
    'equal'?: string;
    /** --- 连字符分隔符，默认 & --- */
    'hyphen'?: string;
} = true): string {
    let isEncode = true;
    let equal = '=';
    let hyphen = '&';
    if (typeof encode === 'object') {
        equal = encode.equal ?? '=';
        hyphen = encode.hyphen ?? '&';
    }
    else {
        isEncode = encode;
    }
    return Object.entries(query).map(([k, v]) => {
        if (v === undefined) {
            return '';
        }
        const key = isEncode ? encodeURIComponent(k) : k;
        if (Array.isArray(v)) {
            return v.map(i => {
                if (i === undefined) {
                    return '';
                }
                return `${key}${equal}${isEncode ? encodeURIComponent(i) : i}`;
            }).filter(s => s).join(hyphen);
        }
        return `${key}${equal}${isEncode ? encodeURIComponent(v) : v}`;
    }).filter(s => s).join(hyphen);
}

/**
 * --- 将 query string 转换为对象 ---
 * @param query 要转换的字符串，+ 表示空格，%2B 表示加号
 * @returns 查询参数对象，重复键对应字符串数组
 */
export function queryParse(query: string): Record<string, string | string[]> {
    return textPath.queryParse(query);
}

/**
 * --- HTML 特殊字符转换为实体字符 ---
 * @param html 待转换的 HTML
 */
export function htmlescape(html: string): string {
    const type = typeof html;
    if (type !== 'string') {
        return '[' + type + ']';
    }
    return html
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/** --- CSV 特殊字符转换为实体字符 --- */
export function csvescape(str: string): string {
    return String(str ?? '').replace(/"/g, '""');
}

/**
 * --- 解析一行 CSV，保留空字段，并处理字段里的逗号和双引号转义 ---
 * @param line 不含换行符的 CSV 行
 * @returns 按原顺序排列的字段数组
 */
export function parseCsvLine(line: string): string[] {
    const fields: string[] = [];
    let field = '';
    let quoted = false;
    for (let i = 0; i < line.length; ++i) {
        const char = line[i];
        if (char === '"') {
            if (quoted && line[i + 1] === '"') {
                field += '"';
                ++i;
            }
            else {
                quoted = !quoted;
            }
        }
        else if (char === ',' && !quoted) {
            fields.push(field);
            field = '';
        }
        else {
            field += char;
        }
    }
    fields.push(field);
    return fields;
}

/**
 * --- 判断是否是绝对路径，是返回 true，相对路径返回 false ---
 * @param path 要判断的路径字符串
 */
export function isRealPath(path: string): boolean {
    path = path.replace(/\\/g, '/');
    if (path.startsWith('/')) {
        return true;
    }
    return /[a-z]+:/i.test(path.split('/')[0]) ? true : false;
}

/**
 * --- 获取文件名 ---
 * @param path 文件路径
 * @param ext 是否包含后缀，默认包含
 */
export function getFilename(path: string, ext: boolean = true): string {
    path = path.replace(/\\/g, '/');
    const lio = path.lastIndexOf('/');
    if (lio !== -1) {
        path = path.slice(lio + 1);
    }
    if (ext) {
        return path;
    }
    const dot = path.lastIndexOf('.');
    if (dot === -1) {
        return path;
    }
    return path.slice(0, dot);
}

/**
 * --- 获取文件后缀 ---
 * @param path 文件路径
 */
export function getFileExt(path: string): string {
    const filename = getFilename(path);
    const dot = filename.lastIndexOf('.');
    if (dot === -1) {
        return '';
    }
    return filename.slice(dot + 1).toLowerCase();
}

/**
 * --- 获取文件名和后缀 ---
 * @param path 文件路径
 */
export function getFileNameExt(path: string): {
    name: string;
    ext: string;
} {
    const filename = getFilename(path);
    const dot = filename.lastIndexOf('.');
    if (dot === -1) {
        return {
            'name': filename,
            'ext': ''
        };
    }
    return {
        'name': filename.slice(0, dot),
        'ext': filename.slice(dot + 1).toLowerCase()
    };
}

/**
 * --- 将普通的返回 JSON 对象序列化为字符串 ---
 * @param rtn 返回 JSON 对象
 */
export function stringifyResult(rtn: kebab.Json): string {
    if (Array.isArray(rtn)) {
        // --- [0, 'xxx'] 模式 ---
        if (rtn.length === 0) {
            return JSON.stringify({
                'result': 0,
                'msg': 'ERROR'
            });
        }
        if (typeof rtn[0] === 'number') {
            // --- 1. ---
            const json: Record<string, kebab.Json> = { 'result': rtn[0] };
            if (rtn[1] !== undefined) {
                if (typeof rtn[1] === 'object') {
                    // --- [0, ...{'xx': 'xx'}] ---
                    for (let i = 1; i < rtn.length; ++i) {
                        Object.assign(json, rtn[i]);
                    }
                }
                else {
                    // --- [0, 'xxx'], [0, 'xxx', ...{'xx': 'xx'}] ---
                    json['msg'] = rtn[1];
                    for (let i = 2; i < rtn.length; ++i) {
                        Object.assign(json, rtn[i]);
                    }
                }
            }
            return JSON.stringify(json);
        }
        // --- 直接是个 json 对象 ---
        return JSON.stringify(rtn);
    }
    // --- 直接是个 json 对象 ---
    return JSON.stringify(rtn);
}

/**
 * --- 解析 JSON，未指定类型时返回动态值 ---
 * @param str 要解析的 JSON 字符串
 * @returns 解析结果，无效 JSON 返回 false；超出安全整数范围的整数字面量转换为 BigInt
 */
export function parseJson(str: string): kebab.Json;
/**
 * --- 解析 JSON，按调用方指定的类型返回结果 ---
 * @typeParam T 预期的结果类型，解析时只检查 JSON 语法
 * @param str 要解析的 JSON 字符串
 * @returns 解析结果，无效 JSON 返回 false；超出安全整数范围的整数字面量转换为 BigInt，小数及指数形式仍为 number
 */
export function parseJson<T>(str: string): T | false;
export function parseJson<T>(str: string): T | false {
    return textUtil.parseJson<T>(str);
}

/** --- 严格 JSON 对象的字段值 --- */
export type JsonValue = string | number | boolean | null | JsonValue[] | IJsonObject;

/** --- 字符串键和 JSON 值组成的对象 --- */
export interface IJsonObject {
    [key: string]: JsonValue;
}

/**
 * --- 复制严格 JSON 对象，统一各层对象的键序，保留数组元素顺序 ---
 * @param value 普通对象或无原型对象，各层只接受可枚举的自有字符串数据属性，数组须连续
 * @returns 无原型的对象副本；循环引用、非有限数字、访问器或其他非 JSON 值返回 false
 */
export function normalizeJsonObject(value: unknown): IJsonObject | false {
    return textUtil.normalizeJsonObject(value);
}

/**
 * --- 将对象转换为 JSON 字符串，BigInt 输出为整数字面量 ---
 * @param obj 要转换的 json 对象
 * @param space 美化方式
 * @returns JSON 字符串，循环引用等序列化错误沿用 JSON.stringify 异常
 */
export function stringifyJson(obj: kebab.Json, space?: string | number): string {
    return textUtil.stringifyJson(obj, space);
}

/**
 * --- 将未知异常转换为适合单行日志的文本，Error 优先返回完整堆栈 ---
 * @param error 异常对象
 * @returns 已转义的单行错误文本
 */
export function stringifyError(error: unknown): string {
    let message: string;
    if (error instanceof Error) {
        message = error.stack ?? error.message;
    }
    else if (typeof error === 'string') {
        message = error;
    }
    else {
        try {
            message = stringifyJson(error);
        }
        catch {
            message = String(error);
        }
    }
    return stringifyJson(message).slice(1, -1);
}

/**
 * --- 输出文本格式的 buffer ---
 * @param buf 原始 buffer
 */
export function stringifyBuffer(buf: Buffer): string {
    const arr = buf.toString('hex').match(/.{1,2}/g);
    return `<Buffer ${arr ? arr.join(' ') : ''}>`;
}

/**
 * --- 递归删除 json 中的字符串首尾空格，会返回一个新的对象 ---
 */
export function trimJson(json: kebab.Json): kebab.Json {
    if (json === null || typeof json !== 'object') {
        return typeof json === 'string' ? json.trim() : json;
    }
    json = lCore.clone(json);
    trimJsonRecursion(json);
    return json;
}

function trimJsonRecursion(json: kebab.Json): void {
    if (json === null || typeof json !== 'object') {
        return;
    }
    if (Array.isArray(json)) {
        for (let i = 0; i < json.length; ++i) {
            const val = json[i];
            if (typeof val === 'string') {
                json[i] = val.trim();
            }
            else if (val !== null && typeof val === 'object') {
                trimJsonRecursion(val);
            }
        }
    }
    else {
        for (const key in json) {
            const val = json[key];
            if (typeof val === 'string') {
                json[key] = val.trim();
            }
            else if (val !== null && typeof val === 'object') {
                trimJsonRecursion(val);
            }
        }
    }
}

/** --- 虚假值类型 --- */
export type TFalsy = false | '' | 0 | null | undefined | typeof NaN;

/**
 * --- 判断一个值是否是虚假的（为 null/undefined/空字符串/false/0） ---
 * @param val 要判断的值
 */
export function isFalsy(val: any): val is TFalsy {
    return (val === null) || (val === undefined) || (val === '') || (val === false) || (val === 0);
}

/**
 * --- 判断一个值是否是真实的（不为 null/undefined/空字符串/false/0） ---
 * @param val 要判断的值
 */
export function isTruthy<T>(val: T): val is Exclude<T, TFalsy> {
    return !isFalsy(val);
}

/**
 * --- 类似 || 运算符的效果 ---
 * @param v1 比对值
 * @param v2 比对值
 */
export function logicalOr<T, T2>(v1: T, v2: T2): T extends TFalsy ? T2 : T {
    return (isFalsy(v1) ? v2 : v1) as any;
}

/**
 * --- 为解决精度问题，将字符串数字转换为整数显示 ---
 * --- 以下几个示例都是当 digits 为 2 时 ---
 * --- str 传入 '1.234'，返回 123 ---
 * --- str 传入 '1.235'，返回 124 ---
 * --- str 传入 '1.1'，返回 110 ---
 * --- str 传入 '6'，返回 600 ---
 * @param str 要转换的数字字符串
 * @param digits 小数点右移位数
 */
export function str2int(str: string, digits: number = 3): number {
    const num = parseFloat(str);
    /** --- 位数，如 1000 --- */
    const factor = Math.pow(10, digits);
    return Math.round(num * factor);
}

/**
 * --- 为解决精度问题，将整数转换为小数字符串 ---
 * --- 以下几个示例都是当 digits 为 3、decimal 为 2 时 ---
 * --- int 传入 2341，返回 '2.34' ---
 * --- int 传入 2345，返回 '2.35' ---
 * --- int 传入 23，返回 '0.02' ---
 * --- int 传入 2，返回 '0.00' ---
 * @param int 要转换的整数
 * @param digits 小数点左移位数
 * @param decimal 最终保留的小数位数
 */
export function int2str(int: number, digits: number = 4, decimal: number = 2): string {
    /** --- 正负符号 --- */
    const sign = int < 0 ? '-' : '';
    const absInt = Math.abs(int);
    let intStr = absInt.toString();
    // --- 补前导零至长度 digits + 1 ---
    while (intStr.length < digits + 1) {
        intStr = '0' + intStr;
    }
    /** --- 整数部分字符串 --- */
    const intPart = intStr.slice(0, intStr.length - digits);
    /** --- 小数部分字符串 --- */
    const decPart = intStr.slice(intStr.length - digits);
    /** --- 小数部分数字 --- */
    const decNum = decPart ? parseInt(decPart, 10) : 0;
    /** --- 要除的数 --- */
    const div = Math.pow(10, digits - decimal);
    const round = Math.round(decNum / div);
    const carry = Math.floor(round / Math.pow(10, decimal));
    const newDecPart = round % Math.pow(10, decimal);

    const intNum = parseInt(intPart, 10) + carry;
    if (decimal <= 0) {
        return `${sign}${intNum}`;
    }
    const decResult = newDecPart.toString().padStart(decimal, '0');

    return `${sign}${intNum}.${decResult}`;
}

/**
 * --- 将文本中的指定敏感字符串替换为占位文本 ---
 * @param value 待处理文本
 * @param secrets 敏感字符串，忽略空项和重复项，不修改数组
 * @param options 替换选项
 * @param options.replacement 替换文本，默认 [REDACTED]，按字面量插入且不参与后续匹配
 * @param options.encoded 是否同时匹配编码形式，默认 true；包括 encodeURIComponent 生成形式
 * （百分号十六进制不区分大小写）和 JSON.stringify 生成的转义正文，不含外层引号；
 * 孤立代理项跳过 URI 编码，仍匹配原文及 JSON 转义形式
 * @returns 处理后的文本；原文区分大小写，从左向右匹配，同一位置优先最长串，匹配范围不重叠
 */
export function redact(value: string, secrets: readonly string[], options: {
    'replacement'?: string;
    'encoded'?: boolean;
} = {}): string {
    return textUtil.redact(value, secrets, options.replacement ?? '[REDACTED]', options.encoded ?? true);
}

/**
 * --- 清洗 SVG 文本，剥离脚本、事件属性、外链与危险标签并保留矢量图形与内部引用 ---
 * @param raw 原始 SVG 字符串
 * @returns 清洗后的安全 SVG 字符串；输入非合法 SVG 或残留危险协议时返回 null
 */
export function sanitizeSvg(raw: string): string | null {
    let clean = raw.trim();
    if (!/<svg[\s>]/i.test(clean) || !/<\/svg>\s*$/i.test(clean)) {
        return null;
    }
    // --- 移除 DOCTYPE 与实体声明，防止 XML 实体展开 ---
    clean = clean.replace(/<!DOCTYPE\b[^>]*(\[[\s\S]*?\])?\s*>/gi, '');
    // --- 循环剥离危险标签、事件属性与外部链接，避免嵌套绕过 ---
    const dangerousTags = 'script|foreignObject|iframe|object|embed|applet|audio|video|meta|link|base|form|set';
    const pairTagRe = new RegExp(`<(${dangerousTags})\\b[\\s\\S]*?<\\/\\1>`, 'gi');
    const selfTagRe = new RegExp(`<(${dangerousTags})\\b[^>]*\\/?>`, 'gi');
    let prev = '';
    while (clean !== prev) {
        prev = clean;
        clean = clean
            .replace(pairTagRe, '')
            .replace(selfTagRe, '')
            .replace(/@import\b[^;]*;?/gi, '')
            .replace(/expression\s*\([^)]*\)/gi, '')
            .replace(/url\(\s*(['"]?)\s*(?!#)[^)]+\1\s*\)/gi, 'none')
            .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
            .replace(/\s+(?:xlink:)?(?:href|src|action|formaction)\s*=\s*(?:"\s*(?!#)[^"]*"|'\s*(?!#)[^']*'|(?!["'#])[^\s>]+)/gi, '');
    }
    if (/javascript\s*:|vbscript\s*:|data\s*:\s*text\/html/i.test(clean)) {
        return null;
    }
    clean = clean.trim();
    return /<svg[\s>]/i.test(clean) && /<\/svg>\s*$/i.test(clean) ? clean : null;
}
