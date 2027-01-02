// --- 系统 ---
import * as stream from 'stream';
import * as http from 'http';
import * as http2 from 'http2';
import * as dns from 'dns';
import * as crypto from 'crypto';
// --- 第三方 ---
import * as undici from 'undici';
// --- 库和定义 ---
import * as kebab from '#kebab/index.js';
import * as lFs from '#kebab/lib/fs.js';
import * as lText from '#kebab/lib/text.js';
import * as lTextPath from '#kebab/lib/text/path.js';
import * as lCrypto from '#kebab/lib/crypto.js';
import * as lCore from '#kebab/lib/core.js';
import * as lCookie from '#kebab/lib/cookie.js';
import * as lZlib from '#kebab/lib/zlib.js';
import * as sCtr from '#kebab/sys/ctr.js';
import * as lProxy from '#kebab/lib/undici/proxy.js';
// --- 自己 ---
import * as lFd from './undici/formdata.js';
import * as lRequest from './undici/request.js';
import * as lResponse from './undici/response.js';

/** --- 获取代理 agent --- */
export function getProxyAgent(url: string): undici.ProxyAgent {
    return new undici.ProxyAgent(url);
}

/** --- 获取 mproxy 的 URL --- */
function getMproxyUrl(u: string, mproxy: {
    'url': string;
    'auth': string;
    'data'?: kebab.Json;
    'hosts'?: Record<string, string> | string;
}): string {
    return mproxy.url + (mproxy.url.includes('?') ? '&' : '?') + lText.queryStringify({
        'url': u,
        'auth': mproxy.auth,
        'data': mproxy.data ? lText.stringifyJson(mproxy.data) : '{}',
        'hosts': mproxy.hosts ? lText.stringifyJson(mproxy.hosts) : 'null',
    });
}

/** --- 复用的 undici.agent 对象列表 --- */
const agents = new Map<string, undici.Agent>();

/** --- 可重试的网络异常代码 --- */
const retryErrorCodes = [
    'ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETDOWN', 'ENETUNREACH',
    'EHOSTDOWN', 'EHOSTUNREACH', 'EPIPE', 'ETIMEDOUT', 'UND_ERR_SOCKET',
    'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT'
];

/** --- JSON 解析重试的初始等待时间，单位毫秒 --- */
const RETRY_JSON_MIN_TIMEOUT = 500;

/** --- JSON 解析重试的最大等待时间，单位毫秒 --- */
const RETRY_JSON_MAX_TIMEOUT = 30_000;

/**
 * --- 将重试次数规范为非负整数 ---
 * @param retry 重试次数
 * @returns 可执行的重试次数
 */
function normalizeRetry(retry?: number): number {
    return (typeof retry === 'number') && Number.isFinite(retry) ?
        Math.max(0, Math.floor(retry)) : 0;
}

/**
 * --- 将 Agent 的秒数配置转换为毫秒 ---
 * @param timeout 秒数
 * @returns 未设置或数值无效时返回 undefined，否则返回毫秒数
 */
function normalizeAgentTimeout(timeout: number | undefined): number | undefined {
    if (timeout === undefined) {
        return undefined;
    }
    const milliseconds = timeout * 1_000;
    if (!Number.isFinite(milliseconds) || (milliseconds <= 0)) {
        return undefined;
    }
    return milliseconds;
}

/** --- 获取或创建 undici.agent 对象 --- */
function getAgent(opt: IRequestOptions = {}): undici.Agent | undici.ProxyAgent {
    let k = opt.reuse ?? 'default';
    if (typeof k !== 'string') {
        return k;
    }
    const keepAliveTimeout = normalizeAgentTimeout(opt.keepAliveTimeout);
    const reuseTimeout = normalizeAgentTimeout(opt.reuseTimeout);
    const family = (opt.family === 4 || opt.family === 6) ? opt.family : undefined;
    // --- hosts/local/family/keep/连接时长均会影响 agent 行为，默认与命名池均需隔离 key ---
    const features: string[] = [];
    if (opt.hosts) {
        features.push(`h:${lCrypto.hashHmac('md5', lText.stringifyJson(opt.hosts))}`);
    }
    if (opt.local) {
        features.push(`l:${opt.local}`);
    }
    if (family !== undefined) {
        features.push(`f:${family}`);
    }
    if (opt.keep === false) {
        features.push('k:0');
    }
    if (keepAliveTimeout !== undefined) {
        features.push(`ka:${keepAliveTimeout}`);
    }
    if (reuseTimeout !== undefined) {
        features.push(`rt:${reuseTimeout}`);
    }
    if (features.length > 0) {
        k = k === 'default' ? features.join('|') : `${k}|${features.join('|')}`;
    }
    if (!agents.has(k)) {
        agents.set(k, new undici.Agent({
            ...(opt.local ? { 'localAddress': opt.local } : {}),
            'connect': {
                ...(family === undefined ? {} : { 'family': family }),
                lookup: buildDnsLookup(opt.hosts),
            },
            'pipelining': opt.keep === false ? 0 : 1,
            ...(keepAliveTimeout === undefined ? {} : {
                'keepAliveTimeout': keepAliveTimeout,
                'keepAliveMaxTimeout': keepAliveTimeout,
            }),
            ...(reuseTimeout === undefined ? {} : {
                'clientTtl': reuseTimeout,
            }),
        }));
    }
    return agents.get(k)!;
}

/**
 * --- 获取请求使用的 dispatcher ---
 * @param opt 请求选项
 * @param method 请求方法
 * @param data 请求数据
 * @returns 普通或带网络异常重试能力的 dispatcher
 */
function getDispatcher(
    opt: IRequestOptions,
    method: NonNullable<IRequestOptions['method']>,
    data?: Record<string, kebab.Json> | Buffer | string | stream.Readable
): undici.Dispatcher {
    const agent = getAgent(opt);
    const retry = normalizeRetry(opt.retry);
    if ((retry === 0) || (data instanceof stream.Readable)) {
        return agent;
    }
    return new undici.RetryAgent(agent, {
        'maxRetries': retry,
        'methods': [method],
        'statusCodes': [],
        'errorCodes': retryErrorCodes,
    });
}

/**
 * --- 创建一个请求对象 ---
 * @param u
 */
export function open(u: string): lRequest.Request {
    return new lRequest.Request(u);
}

/**
 * --- 发起一个 get 请求 ---
 * @param u 请求的 URL
 * @param opt 参数
 */
export async function get(u: string, opt: IRequestOptions = {}): Promise<lResponse.Response> {
    return request(u, undefined, opt);
}

/**
 * --- 发起一个 post 请求 ---
 * @param u 请求的 URL
 * @param data 要发送的数据
 * @param opt 参数
 */
export async function post(
    u: string,
    data: Record<string, kebab.Json> | Buffer | string | stream.Readable,
    opt: IRequestOptions = {}
): Promise<lResponse.Response> {
    return request(u, data, { ...opt, 'method': 'POST' });
}

/**
 * --- 发起 JSON 请求 ---
 * @param u 网址
 * @param data 数据
 * @param opt 选项
 */
export async function postJson(
    u: string,
    data: kebab.Json[] | Record<string, kebab.Json>,
    opt: IRequestOptions = {}
): Promise<lResponse.Response> {
    return request(u, data, { ...opt, 'method': 'POST', 'type': 'json' });
}

/**
 * --- 发起请求并解析 JSON 响应，解析失败或重试验证未通过时重新请求 ---
 * @param u 网址
 * @param data 请求数据
 * @param opt 请求选项
 * @param action 日志动作名
 * @returns 最后一次响应的 JSON 数据，重试验证未通过也保留；请求或读取失败返回 null；JSON 解析失败返回 false
 */
async function requestResponseJson<T>(
    u: string,
    data: kebab.Json[] | Record<string, kebab.Json> | undefined,
    opt: IRequestOptions,
    action: 'POSTJSONRESPONSEJSON' | 'POSTRESPONSEJSON' | 'GETRESPONSEJSON'
): Promise<T | false | null> {
    const retryJson = normalizeRetry(opt.retryJson);
    for (let i = 0; i <= retryJson; ++i) {
        const res = await request(u, data, opt);
        const rtn = await res.getContent();
        if (!rtn) {
            return null;
        }
        const rtnStr = rtn.toString();
        const json = lText.parseJson<T>(rtnStr);
        if (json && (opt.retryJsonHandler?.(json) ?? true)) {
            return json;
        }
        if (i < retryJson) {
            const timeout = Math.min(RETRY_JSON_MIN_TIMEOUT * (2 ** i), RETRY_JSON_MAX_TIMEOUT);
            await lCore.sleep(timeout);
            continue;
        }
        if (opt.log === undefined || opt.log) {
            const requestData = data === undefined ? '' : `, data: ${lText.stringifyJson(data)}`;
            const reason = json ? 'retry json handler returned false' : 'parse json failed';
            lCore.log({}, `[UNDICI][${action}] ${reason}, url: ${u}${requestData}, content: ${rtnStr}`, '-neterror');
        }
        // --- 重试耗尽仍保留本次解析结果，交给调用方判断业务错误 ---
        return json;
    }
    return false;
}

/**
 * --- 发起 JSON 请求并解析 JSON 响应 ---
 * @param u 网址
 * @param data 数据
 * @param opt 选项
 * @returns 最后一次响应的 JSON 数据，重试验证未通过也保留；请求或读取失败返回 null；JSON 解析失败返回 false
 */
export function postJsonResponseJson(
    u: string, data: kebab.Json[] | Record<string, kebab.Json>, opt?: IRequestOptions
): Promise<kebab.Json | null | false>;
/**
 * --- 发起 JSON 请求并解析 JSON 响应 ---
 * @typeParam T 预期的响应类型，解析时只检查 JSON 语法
 * @param u 网址
 * @param data 数据
 * @param opt 选项
 * @returns 最后一次响应的 JSON 数据，重试验证未通过也保留；请求或读取失败返回 null；JSON 解析失败返回 false
 */
export function postJsonResponseJson<T>(
    u: string, data: kebab.Json[] | Record<string, kebab.Json>, opt?: IRequestOptions
): Promise<T | false | null>;
export async function postJsonResponseJson<T>(
    u: string, data: kebab.Json[] | Record<string, kebab.Json>, opt: IRequestOptions = {}
): Promise<T | false | null> {
    return requestResponseJson<T>(u, data, { ...opt, 'method': 'POST', 'type': 'json' }, 'POSTJSONRESPONSEJSON');
}

/**
 * --- 发起 POST 请求并解析 JSON 响应 ---
 * @param u 网址
 * @param data 数据
 * @param opt 选项
 * @returns 最后一次响应的 JSON 数据，重试验证未通过也保留；请求或读取失败返回 null；JSON 解析失败返回 false
 */
export function postResponseJson(
    u: string, data: Record<string, kebab.Json>, opt?: IRequestOptions
): Promise<kebab.Json | null | false>;
/**
 * --- 发起 POST 请求并解析 JSON 响应 ---
 * @typeParam T 预期的响应类型，解析时只检查 JSON 语法
 * @param u 网址
 * @param data 数据
 * @param opt 选项
 * @returns 最后一次响应的 JSON 数据，重试验证未通过也保留；请求或读取失败返回 null；JSON 解析失败返回 false
 */
export function postResponseJson<T>(
    u: string, data: Record<string, kebab.Json>, opt?: IRequestOptions
): Promise<T | false | null>;
export async function postResponseJson<T>(
    u: string, data: Record<string, kebab.Json>, opt: IRequestOptions = {}
): Promise<T | false | null> {
    return requestResponseJson<T>(u, data, { ...opt, 'method': 'POST' }, 'POSTRESPONSEJSON');
}

/**
 * --- 发起 GET 请求并解析 JSON 响应 ---
 * @param u 网址
 * @param opt 选项
 * @returns 最后一次响应的 JSON 数据，重试验证未通过也保留；请求或读取失败返回 null；JSON 解析失败返回 false
 */
export function getResponseJson(u: string, opt?: IRequestOptions): Promise<kebab.Json | null | false>;
/**
 * --- 发起 GET 请求并解析 JSON 响应 ---
 * @typeParam T 预期的响应类型，解析时只检查 JSON 语法
 * @param u 网址
 * @param opt 选项
 * @returns 最后一次响应的 JSON 数据，重试验证未通过也保留；请求或读取失败返回 null；JSON 解析失败返回 false
 */
export function getResponseJson<T>(u: string, opt?: IRequestOptions): Promise<T | false | null>;
export async function getResponseJson<T>(
    u: string,
    opt: IRequestOptions = {}
): Promise<T | false | null> {
    return requestResponseJson<T>(u, undefined, opt, 'GETRESPONSEJSON');
}

/**
 * --- 发起一个完全兼容 fetch 的请求 ---
 * @param input 请求的 URL 或 Request 对象
 * @param init 增加 mproxy、hosts、family、retry、keepAliveTimeout、reuseTimeout
 */
export async function fetch(
    input: string | URL | Request,
    init: RequestInit & {
        /** --- 正向 mproxy 代理，url 如 https://xxx/abc --- */
        'mproxy'?: {
            'url': string;
            'auth': string;
            'data'?: kebab.Json;
        };
        /** --- 自定义 host 映射，如 {'www.maiyun.net': '127.0.0.1'}，或全部映射到一个 host --- */
        'hosts'?: Record<string, string> | string;
        /** --- 强制使用的 IP 协议族，4 为 IPv4，6 为 IPv6；不传则由系统/Node 默认决定 --- */
        'family'?: 4 | 6;
        /** --- 网络异常后的重试次数，默认 0；流式请求体不可重试，非幂等请求需由调用方保证安全 --- */
        'retry'?: number;
        /** --- 空闲连接允许复用的最长秒数；非正数或无效值按未设置处理；默认无服务端提示时为 4 秒，有提示时采用提示值减 2 秒且最多 600 秒 --- */
        'keepAliveTimeout'?: number;
        /** --- 连接建立后允许承接新请求的最长秒数；非正数或无效值按未设置处理；达到后不再复用但不会中断在途请求，默认不限制 --- */
        'reuseTimeout'?: number;
    } = {},
): Promise<Response> {
    // --- 解析 URL ---
    let u: string;
    let method: IRequestOptions['method'] = 'GET';
    let headers: THttpHeaders = {};
    let body: Record<string, kebab.Json> | Buffer | string | stream.Readable | undefined;
    // --- 处理 input 参数 ---
    if (input instanceof Request) {
        u = input.url;
        method = input.method.toUpperCase() as IRequestOptions['method'];
        for (const [key, value] of input.headers) {
            headers[key.toLowerCase()] = value;
        }
        if (input.body) {
            body = Buffer.from(await input.arrayBuffer());
        }
    }
    else {
        u = input instanceof URL ? input.toString() : input;
    }
    // --- 处理 init 参数 ---
    if (init.method) {
        method = init.method.toUpperCase() as IRequestOptions['method'];
    }
    // --- 处理 headers ---
    if (init.headers) {
        if (init.headers instanceof Headers) {
            for (const [key, value] of init.headers) {
                headers[key.toLowerCase()] = value;
            }
        }
        else if (Array.isArray(init.headers)) {
            for (const [key, value] of init.headers) {
                headers[key.toLowerCase()] = value;
            }
        }
        else {
            for (const key in init.headers) {
                headers[key.toLowerCase()] = init.headers[key];
            }
        }
    }
    // --- 处理 body ---
    if (init.body !== undefined && init.body !== null) {
        if (typeof init.body === 'string') {
            body = init.body;
        }
        else if (init.body instanceof ArrayBuffer) {
            body = Buffer.from(init.body);
        }
        else if (init.body instanceof URLSearchParams) {
            body = init.body.toString();
            headers['content-type'] ??= 'application/x-www-form-urlencoded';
        }
        else if (init.body instanceof Blob) {
            body = Buffer.from(await init.body.arrayBuffer());
        }
        else if (init.body instanceof FormData) {
            // --- 原生 FormData 转为框架 FormData ---
            const fd = getFormData();
            for (const [key, value] of init.body.entries()) {
                if (typeof value === 'string') {
                    fd.putString(key, value);
                }
                else {
                    fd.putBuffer(key, Buffer.from(await value.arrayBuffer()), value.name);
                }
            }
            body = fd;
            headers['content-type'] = 'multipart/form-data; boundary=' + fd.getBoundary();
            headers['content-length'] = fd.getLength().toString();
        }
        else if (init.body instanceof ReadableStream) {
            body = stream.Readable.fromWeb(init.body as Parameters<typeof stream.Readable.fromWeb>[0]);
        }
        else if (ArrayBuffer.isView(init.body)) {
            // --- ArrayBufferView (Uint8Array 等 TypedArray) ---
            body = Buffer.from(init.body.buffer, init.body.byteOffset, init.body.byteLength);
        }
    }
    // --- 构建请求选项 ---
    const opt: IRequestOptions = {
        'method': method,
        'headers': headers,
        'hosts': init.hosts,
        'family': init.family,
        'mproxy': init.mproxy,
        'retry': init.retry,
        'keepAliveTimeout': init.keepAliveTimeout,
        'reuseTimeout': init.reuseTimeout,
        'signal': init.signal ?? undefined,
        'follow': init.redirect === 'follow' ? 10 : 0,
    };
    // --- 检查是否已中止 ---
    if (init.signal?.aborted) {
        throw new DOMException('This operation was aborted', 'AbortError');
    }
    // --- 发起请求 ---
    const res = await request(u, body, opt);
    // --- 转换为原生 Response ---
    const resStream = res.getStream();
    const resHeaders = new Headers();
    if (res.headers) {
        for (const key in res.headers) {
            if (key.startsWith('http-')) {
                continue;
            }
            const value = res.headers[key];
            if (value === undefined) {
                continue;
            }
            if (Array.isArray(value)) {
                for (const v of value) {
                    resHeaders.append(key, v);
                }
            }
            else {
                resHeaders.set(key, value.toString());
            }
        }
    }
    if (res.error) {
        throw new TypeError(res.error.message ?? 'fetch failed');
    }
    const status = res.headers?.['http-code'] ?? 200;
    if (!resStream) {
        return new Response(null, {
            'status': status,
            'statusText': 'Unknown Error',
            'headers': resHeaders,
        });
    }
    return new Response(stream.Readable.toWeb(resStream) as BodyInit, {
        'status': status,
        'statusText': '',
        'headers': resHeaders,
    });
}

/** --- 构建自定义 DNS 查询函数 --- */
function buildDnsLookup(hosts?: Record<string, string> | string) {
    if (!hosts) {
        return undefined;
    }
    return (hostname: string, opts: dns.LookupOptions, cb: (
        err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void
    ) => {
        const override = typeof hosts === 'string' ? hosts : (Object.hasOwn(hosts, hostname) ? hosts[hostname] : undefined);
        if (override) {
            const overrideFamily = lText.isIPv4(override) ? 4 : 6;
            // --- 指定 family 后 Node.js 会关闭 autoSelectFamily 且 opts.all 为 false，需按 opts.all 区分回调格式 ---
            if (opts.all) {
                cb(null, [{ 'address': override, 'family': overrideFamily }]);
            }
            else {
                cb(null, override, overrideFamily);
            }
        }
        else {
            dns.lookup(hostname, opts, cb);
        }
    };
}

/**
 * --- 使用 WHATWG URL 解析请求地址，确保 Cookie 与 hosts 判定与实际连接主机一致 ---
 * @param raw 原始 URL
 * @returns 兼容 IUrlParse 的解析结果，无效 URL 返回 null
 */
function parseRequestUrl(raw: string): kebab.IUrlParse | null {
    let parsed: URL;
    try {
        parsed = new URL(raw);
    }
    catch {
        return null;
    }
    const hostname = parsed.hostname.startsWith('[') && parsed.hostname.endsWith(']')
        ? parsed.hostname.slice(1, -1).toLowerCase()
        : parsed.hostname.toLowerCase();
    const user = parsed.username || null;
    const pass = parsed.password || null;
    let auth: string | null = null;
    if (user !== null) {
        auth = pass !== null ? `${user}:${pass}` : user;
    }
    const query = parsed.search ? parsed.search.slice(1) : null;
    return {
        'protocol': parsed.protocol.toLowerCase(),
        'auth': auth,
        'user': user,
        'pass': pass,
        'host': parsed.host || null,
        'hostname': hostname || null,
        'port': parsed.port || null,
        'pathname': parsed.pathname || '/',
        'path': (parsed.pathname || '/') + (parsed.search || ''),
        'query': query,
        'hash': parsed.hash ? parsed.hash.slice(1) : null,
    };
}

/**
 * --- 发起一个请求 ---
 * @param opt 配置项
 */
export async function request(
    u: string,
    data?: Record<string, kebab.Json> | Buffer | string | stream.Readable,
    opt: IRequestOptions = {}
): Promise<lResponse.Response> {
    const uri = parseRequestUrl(u) ?? lText.parseUrl(u);
    /** --- 正向代理的地址 --- */
    const puri = opt.mproxy ? (parseRequestUrl(opt.mproxy.url) ?? lText.parseUrl(opt.mproxy.url)) : null;
    const method = opt.method ?? 'GET';
    const type = opt.type ?? 'form';
    const timeout = opt.timeout ?? 300;
    /** --- 追踪 location 次数，0 为不追踪，默认为 0 --- */
    const follow = opt.follow ?? 0;
    const hosts = opt.hosts ?? {};
    const headers: Record<string, kebab.Json> = {};
    if (opt.headers) {
        for (const key in opt.headers) {
            headers[key.toLowerCase()] = opt.headers[key];
        }
    }
    headers['user-agent'] ??= 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/73.0.3683.86 Safari/537.36';
    // --- DATA ---
    if (method === 'GET') {
        if (data && !(data instanceof stream.Readable) && !Buffer.isBuffer(data)) {
            u += (u.includes('?') ? '&' : '?') +
                (typeof data === 'string' ? data : lText.queryStringify(data));
            data = undefined;
        }
    }
    else {
        // --- POST ---
        if (data && !(data instanceof stream.Readable) && !Buffer.isBuffer(data) && typeof data !== 'string') {
            if (type === 'form') {
                data = lText.queryStringify(data);
                headers['content-type'] = 'application/x-www-form-urlencoded';
            }
            else {
                data = lText.stringifyJson(data);
                headers['content-type'] = 'application/json; charset=utf-8';
            }
        }
        else if (data instanceof lFd.FormData) {
            headers['content-type'] = 'multipart/form-data; boundary=' + data.getBoundary();
            headers['content-length'] = data.getLength();
        }
    }
    headers['accept-encoding'] ??= 'gzip, deflate';
    // --- cookie 托管 ---
    if (opt.cookie) {
        headers['cookie'] = lCookie.buildCookieQuery(opt.cookie, uri);
    }
    // --- 发起请求 ---
    let req: undici.Dispatcher.ResponseData;
    try {
        /** --- 定义请求 host --- */
        const hostname = (puri ? puri.hostname : uri.hostname) ?? '';
        if (!hostname) {
            const res = new lResponse.Response(null);
            res.error = {
                'name': 'Possible mProxy error',
                'message': 'hostname not found',
            };
            if (opt.log === undefined || opt.log) {
                lCore.log({}, `[UNDICI][REQUEST] ${res.error.message}`, '-neterror');
            }
            return res;
        }
        if (typeof hosts === 'string' ?
            !hosts :
            (Object.hasOwn(hosts, hostname) && !hosts[hostname])
        ) {
            const res = new lResponse.Response(null);
            res.error = {
                'name': 'hosts error',
                'message': 'hosts param error',
            };
            if (opt.log === undefined || opt.log) {
                lCore.log({}, `[UNDICI][REQUEST] ${res.error.message}`, '-neterror');
            }
            return res;
        }
        const dispatcher = getDispatcher(opt, method, data);
        req = await undici.request(opt.mproxy ? getMproxyUrl(u, opt.mproxy) : u, {
            'method': method,
            'body': data,
            'headers': headers,
            'headersTimeout': timeout * 1_000,
            'bodyTimeout': timeout * 1_000,
            'signal': opt.signal,
            'dispatcher': dispatcher,
        });
    }
    catch (err: kebab.Json) {
        const res = new lResponse.Response(null);
        res.error = err;
        if (opt.log === undefined || opt.log) {
            lCore.log({}, `[UNDICI][REQUEST] ${err.message}`, '-neterror');
        }
        return res;
    }
    // --- 处理返回值 ---
    // --- 是否追踪 cookie ---
    if (opt.cookie) {
        // --- 提取 cookie ---
        await lCookie.buildCookieObject(opt.cookie, (req.headers['set-cookie'] ?? []) as string[], uri);
    }
    // --- 创建 Response 对象 ---
    const res = new lResponse.Response(req);
    res.headers = req.headers;
    res.headers['http-code'] = req.statusCode;
    res.headers['http-url'] = u;
    // --- 直接下载到文件 ---
    /** --- 已下载文件的 size --- */
    let total: number = 0;
    if (opt.save && (!req.headers['location'] || follow === 0)) {
        const save = opt.save;
        const stream = res.getStream();
        if (stream) {
            await new Promise<void>(resolve => {
                const ws = lFs.createWriteStream(save);
                stream.on('error', () => {
                    resolve();
                }).pipe(ws);
                ws.on('finish', () => {
                    lFs.stats(save).then((stat) => {
                        total = stat?.size ?? 0;
                        resolve();
                    }).catch(() => {
                        resolve();
                    });
                }).on('error', () => {
                    resolve();
                });
            });
        }
    }
    if (total) {
        res.setContent(total.toString());
    }
    // --- 判断 follow 追踪 ---
    if (follow === 0) {
        return res;
    }
    if (!res.headers['location']) {
        return res;
    }
    // --- 哦，要追踪 ---
    const nextUrl = lText.urlResolve(u, req.headers['location'] as string);
    // --- 仅允许跟随 http/https 跳转，禁止跳向非 HTTP 协议 ---
    let nextProtocol = '';
    try {
        nextProtocol = new URL(nextUrl).protocol;
    }
    catch {
        return res;
    }
    if (nextProtocol !== 'http:' && nextProtocol !== 'https:') {
        return res;
    }
    const sameOrigin = lText.isSameOrigin(u, nextUrl);
    let nextMethod = method;
    let nextData = data;
    let nextHosts = hosts;
    let nextMproxy = opt.mproxy;
    if (sameOrigin) {
        headers['referer'] = u;
    }
    else {
        // --- 跨域跳转不得携带来源站点凭据、hosts 覆盖与敏感请求体 ---
        delete headers['authorization'];
        delete headers['proxy-authorization'];
        delete headers['cookie'];
        delete headers['referer'];
        nextHosts = {};
        if (nextMproxy?.hosts !== undefined) {
            nextMproxy = { ...nextMproxy };
            delete nextMproxy.hosts;
        }
        if (nextMethod !== 'GET') {
            delete headers['content-type'];
            delete headers['content-length'];
            nextData = undefined;
        }
    }
    const status = res.headers['http-code'];
    if (status === 303 || ((status === 301 || status === 302) && method === 'POST')) {
        nextMethod = 'GET';
        nextData = undefined;
        delete headers['content-type'];
        delete headers['content-length'];
    }
    if (nextData instanceof stream.Readable) {
        return res;
    }
    // --- 释放原响应体，避免跟随多次跳转时占用连接 ---
    await req.body.dump();
    return request(nextUrl, nextData, {
        ...opt,
        'method': nextMethod,
        'type': type,
        'timeout': timeout,
        'follow': follow - 1,
        'hosts': nextHosts,
        'mproxy': nextMproxy,
        'headers': headers,
    });
}

/**
 * --- 创建 FormData 对象 ---
 */
export function getFormData(): lFd.FormData {
    return new lFd.FormData();
}

/**
 * --- 过滤代理请求或响应的基础头部，不生成或清理来源信息 ---
 * @param headers 待过滤的头部
 * @param res 传入时直接设置响应头并返回空对象，响应头已发送时不再写入
 * @param filter 业务过滤，返回 true 则保留
 * @returns 过滤后的头部，不修改输入
 */
export const filterProxyHeaders: (
    headers: http.IncomingHttpHeaders | http2.IncomingHttpHeaders | THttpHeaders,
    res?: http2.Http2ServerResponse | http.ServerResponse,
    filter?: (h: string) => boolean
) => Record<string, string | string[]> = lProxy.filterProxyHeaders;

/**
 * --- 正向 mproxy 代理，注意提前处理不要自动处理 post 数据，读取 get 的 url 为实际请求地址 ---
 * --- get: url, auth ---
 * @param ctr 当前控制器
 * @param auth 校验字符串，读取 get 的 auth 和本参数做比对
 * @param opt 参数
 */
export async function mproxy(
    ctr: sCtr.Ctr,
    auth: string,
    opt: IMproxyOptions = {}
): Promise<number> {
    const req = ctr.getPrototype('_req');
    const res = ctr.getPrototype('_res');
    /** --- 客户端请求中的 get 的数据 --- */
    const get = ctr.getPrototype('_get');
    if (req.readableEnded) {
        return -4;
    }
    const suppliedAuth = get['auth'];
    if (!auth || typeof suppliedAuth !== 'string') {
        return 0;
    }
    const authBuf = Buffer.from(auth);
    const suppliedBuf = Buffer.from(suppliedAuth);
    if (authBuf.length !== suppliedBuf.length || !crypto.timingSafeEqual(authBuf, suppliedBuf)) {
        return 0;
    }
    const targetUrl = get['url'];
    if (typeof targetUrl !== 'string' || !targetUrl) {
        return -1;
    }
    try {
        const parsedTarget = new URL(targetUrl);
        if (parsedTarget.protocol !== 'http:' && parsedTarget.protocol !== 'https:') {
            return -1;
        }
    }
    catch {
        return -1;
    }
    const proxyOpt: IRequestOptions = {
        ...opt,
        'method': (req.method ?? 'GET') as IRequestOptions['method'],
        'headers': opt.headers ?? {},
    };
    /** --- 传来的 hosts --- */
    const hosts = typeof get['hosts'] === 'string' ? lText.parseJson<any>(get['hosts']) : null;
    const headers = lProxy.getProxyHeaders(req, opt);
    // --- 发起请求（服务端传入的 opt.hosts 优先，防止客户端参数覆盖固定上游） ---
    const rres = await request(targetUrl, req, {
        ...proxyOpt,
        'hosts': lText.logicalOr(opt.hosts, hosts),
        'headers': headers,
    });
    const stream = rres.getRawStream();
    if (!stream) {
        lCore.log({}, `[UNDICI][MPROXY] ${rres.error?.message ?? 'null'}, ${get['url']}`, '-neterror');
        return -3;
    }
    if (rres.error) {
        return -2;
    }
    // --- HTTP/2 下响应可能已被客户端取消，跳过头部设置避免崩溃 ---
    if (!res.headersSent) {
        if (rres.headers) {
            filterProxyHeaders(rres.headers, res, opt.filter);
        }
        lCore.writeHead(res, rres.headers?.['http-code'] ?? 200);
        await new Promise<void>(resolve => {
            // --- 上游流出错时主动销毁响应流，避免连接挂起 ---
            stream.on('error', (err: Error) => {
                lCore.log({}, `[UNDICI][MPROXY] upstream stream error: ${err.message}`, '-neterror');
                res.destroy();
            });
            // --- 同时监听 close 确保 promise 一定会 resolve（客户端断连等场景） ---
            stream.pipe(res).on('close', () => {
                stream.destroy();
                resolve();
            });
        });
    }
    else {
        stream.destroy();
    }
    return 1;
}

/**
 * --- 获取 mproxy 的附加数据 ---
 * @param ctr 当前控制器
 */
export function mproxyData(ctr: sCtr.Ctr): kebab.Json {
    const get = ctr.getPrototype('_get');
    if (!get['data']) {
        return {};
    }
    const data = lText.parseJson(get['data']);
    if (!data) {
        return {};
    }
    return data;
}

/**
 * --- 反向代理，将本服务器的某个路由反代到其他网址 ---
 *
 * ## 使用方式
 *
 * ### 方式 1：在 onReqStart 中调用（完全反代）
 * 请求体未被消费，POST body 会完整转发到上游。
 *
 * ### 方式 2：在控制器方法中调用（按需反代）
 * 此时可复用控制器的私有方法做前置处理：
 * - 如果 req 流尚未消费，body 会自动转发。
 * - 如果 req 流已消费，可通过 opt.body 手动传入请求体。
 * - opt.body 优先级高于 req 流。
 *
 * @param ctr 当前控制器
 * @param route 要反代的路由
 * @param opt 参数
 */
export async function rproxy(
    ctr: sCtr.Ctr,
    route: Record<string, string>,
    opt: IRproxyOptions = {}
): Promise<boolean> {
    const req = ctr.getPrototype('_req');
    const res = ctr.getPrototype('_res');
    const config = ctr.getPrototype('_config');
    const rawPath = config.const.path;
    const path = rawPath + (config.const.qs ? '?' + config.const.qs : '');
    for (const key in route) {
        if (key !== '' && !key.endsWith('/') && !key.includes('?')) {
            // --- 未以 / 结尾的路由前缀按路径段边界匹配，避免 api/public 命中 api/public-admin ---
            if (rawPath !== key && !rawPath.startsWith(key + '/')) {
                continue;
            }
        }
        else if (!path.startsWith(key)) {
            continue;
        }
        // --- 找到了，做转发 ---
        const perf = ctr.getPrototype('_perf');
        if (perf) {
            perf.rproxy = true;
        }
        // --- key 类似：test/net-rproxy/ ---
        // --- 值类似：https://cdn.jsdelivr.net/npm/deskrt@2.0.10/ ---
        /** --- 要拼接的地址 --- */
        const lpath = path.slice(key.length);
        (opt as kebab.Json).method = req.method ?? 'GET';
        opt.headers ??= {};
        const headers = lProxy.getProxyHeaders(req, opt);
        // --- 拼接代理目标 URL ---
        let proxyUrl = route[key] + lpath;
        // --- 自定义 GET 查询参数（直接替换整个 query string） ---
        if (opt.querys) {
            const parsed = lText.parseUrl(proxyUrl);
            const newQueryStr = lText.queryStringify(opt.querys);
            const prefix = parsed.protocol
                ? parsed.protocol + '//' + (parsed.host ?? '') + parsed.pathname
                : parsed.pathname;
            proxyUrl = prefix + (newQueryStr ? '?' + newQueryStr : '') + (parsed.hash ? '#' + parsed.hash : '');
        }
        // --- 路径和查询参数不能改变配置的代理目标源或逃出基准路径（含 %2e%2e 规范化） ---
        if (!lTextPath.urlWithinHttpBase(route[key], proxyUrl)) {
            return false;
        }
        // --- 发起请求（opt.body 优先于原始 req 流；反代强制不自动跨源跟随重定向，防止上游 302 SSRF） ---
        const rres = await request(proxyUrl, opt.body ?? req, {
            ...opt,
            'method': (req.method ?? 'GET') as IRequestOptions['method'],
            'follow': 0,
            'headers': headers,
        });
        const stream = rres.getRawStream();
        if (!stream) {
            return false;
        }
        if (rres.error) {
            return false;
        }
        // --- HTTP/2 下响应可能已被客户端取消，跳过头部设置避免崩溃 ---
        if (!res.headersSent) {
            if (rres.headers) {
                filterProxyHeaders(rres.headers, res, opt.filter);
            }
            /** --- 上游已压缩则不再压缩，避免双重压缩导致乱码 --- */
            const upstreamEncoded = !!(rres.headers?.['content-encoding']);
            /** --- 当前的压缩对象 --- */
            const compress = upstreamEncoded ? null : lZlib.createCompress(req.headers['accept-encoding'] ?? '');
            if (compress) {
                res.setHeader('content-encoding', compress.type);
                // --- 本层压缩后响应大小会变化，不能沿用上游的 content-length ---
                res.removeHeader('content-length');
            }
            lCore.writeHead(res, rres.headers?.['http-code'] ?? 200);
            await new Promise<void>((resolve) => {
                // --- 上游流出错时主动销毁响应流，避免连接挂起 ---
                stream.on('error', (err: Error) => {
                    lCore.log({}, `[UNDICI][RPROXY] upstream stream error: ${err.message}`, '-neterror');
                    res.destroy();
                });
                // --- 同时监听 close 确保 promise 一定会 resolve（客户端断连等场景） ---
                if (compress) {
                    stream.pipe(compress.compress).pipe(res).on('close', () => {
                        stream.destroy();
                        compress.compress.destroy();
                        resolve();
                    });
                }
                else {
                    stream.pipe(res).on('close', () => {
                        stream.destroy();
                        resolve();
                    });
                }
            });
        }
        else {
            stream.destroy();
        }
        return true;
    }
    return false;
}

// --- 类型 ---

/** --- 请求的传入参数选项 --- */
export interface IRequestOptions {
    'method'?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'OPTIONS';
    'type'?: 'form' | 'json';
    /** --- 秒数，默认 300 秒 --- */
    'timeout'?: number;
    /** --- 网络异常后的重试次数，默认 0；流式请求体不可重试，非幂等请求需由调用方保证安全 --- */
    'retry'?: number;
    /** --- JSON 解析失败或重试验证未通过后的重试次数，默认 0；仅适用于 ResponseJson 快捷方法，非幂等请求需由调用方保证安全 --- */
    'retryJson'?: number;
    /** --- JSON 重试验证方法；返回 false 时按 retryJson 的设置重试，耗尽后仍返回最后一次解析结果，业务结果由调用方判断；仅适用于 ResponseJson 快捷方法 --- */
    'retryJsonHandler'?: (json: kebab.Json) => boolean;
    /** --- 追踪 location 次数，0 为不追踪，默认为 0 --- */
    'follow'?: number;
    /** --- 自定义 host 映射，如 {'www.maiyun.net': '127.0.0.1'}，或全部映射到一个 host --- */
    'hosts'?: Record<string, string> | string;
    'save'?: string;
    'local'?: string;
    /** --- 强制使用的 IP 协议族，4 为 IPv4，6 为 IPv6；不传则由系统/Node 默认决定 --- */
    'family'?: 4 | 6;
    'headers'?: THttpHeaders;
    /** --- 正向 mproxy 代理，url 如 https://xxx/abc --- */
    'mproxy'?: {
        'url': string;
        'auth': string;
        'data'?: kebab.Json;
        /** --- 落地端自定义 host 映射，如 {'www.maiyun.net': '127.0.0.1'}，或全部映射到一个 host --- */
        'hosts'?: Record<string, string> | string;
    };
    /** --- 连接是否保持长连接（即是否允许复用），默认为 true --- */
    'keep'?: boolean;
    /** --- 空闲连接允许复用的最长秒数；非正数或无效值按未设置处理；默认无服务端提示时为 4 秒，有提示时采用提示值减 2 秒且最多 600 秒；自定义 Agent 由其自身配置 --- */
    'keepAliveTimeout'?: number;
    /** --- 连接建立后允许承接新请求的最长秒数；非正数或无效值按未设置处理；达到后不再复用但不会中断在途请求，默认不限制；自定义 Agent 由其自身配置 --- */
    'reuseTimeout'?: number;
    /** --- 复用池名/Agent，默认为 default --- */
    'reuse'?: string | undici.ProxyAgent | undici.Agent;
    /** --- cookie 托管对象 --- */
    'cookie'?: Record<string, lCookie.ICookie>;
    /** --- 若有异常写入文件日志，默认为 true --- */
    'log'?: boolean;
    /** --- 请求中止信号 --- */
    'signal'?: AbortSignal;
}

/** --- 正向代理请求的传入参数选项 --- */
export interface IMproxyOptions {
    /** --- 默认 passthrough 保留已有来源头；request 清理来源头；两者均使用目标 Host --- */
    'proxyMode'?: 'passthrough' | 'request';
    /** --- 秒数，默认 300 秒 --- */
    'timeout'?: number;
    /** --- 追踪 location 次数，0 为不追踪，默认为 0 --- */
    'follow'?: number;
    /** --- 自定义 host 映射，如 {'www.maiyun.net': '127.0.0.1'}，或全部映射到一个 host --- */
    'hosts'?: Record<string, string> | string;
    /** --- 使用的本地网卡 IP --- */
    'local'?: string;
    /** --- 强制使用的 IP 协议族，4 为 IPv4，6 为 IPv6；不传则由系统/Node 默认决定 --- */
    'family'?: 4 | 6;
    /** --- 自定义请求头 --- */
    'headers'?: THttpHeaders;
    /** --- 空闲连接允许复用的最长秒数；非正数或无效值按未设置处理；默认无服务端提示时为 4 秒，有提示时采用提示值减 2 秒且最多 600 秒 --- */
    'keepAliveTimeout'?: number;
    /** --- 连接建立后允许承接新请求的最长秒数；非正数或无效值按未设置处理；达到后不再复用但不会中断在途请求，默认不限制 --- */
    'reuseTimeout'?: number;
    /** --- 过滤 header，返回 true 则留下 --- */
    filter?: (h: string) => boolean;
    /** --- 默认为 default --- */
    'reuse'?: string | undici.ProxyAgent | undici.Agent;
}

/** --- 反向代理请求的传入参数选项 --- */
export interface IRproxyOptions extends lProxy.IProxyHeaderOptions {
    /** --- 秒数，默认 300 秒 --- */
    'timeout'?: number;
    /** --- 追踪 location 次数，0 为不追踪，默认为 0 --- */
    'follow'?: number;
    /** --- 自定义 host 映射，如 {'www.maiyun.net': '127.0.0.1'}，或全部映射到一个 host --- */
    'hosts'?: Record<string, string> | string;
    /** --- 使用的本地网卡 IP --- */
    'local'?: string;
    /** --- 强制使用的 IP 协议族，4 为 IPv4，6 为 IPv6；不传则由系统/Node 默认决定 --- */
    'family'?: 4 | 6;
    /** --- 自定义请求头 --- */
    'headers'?: THttpHeaders;
    /** --- 空闲连接允许复用的最长秒数；非正数或无效值按未设置处理；默认无服务端提示时为 4 秒，有提示时采用提示值减 2 秒且最多 600 秒 --- */
    'keepAliveTimeout'?: number;
    /** --- 连接建立后允许承接新请求的最长秒数；非正数或无效值按未设置处理；达到后不再复用但不会中断在途请求，默认不限制 --- */
    'reuseTimeout'?: number;
    /** --- 过滤 header，返回 true 则留下 --- */
    filter?: (h: string) => boolean;
    /** --- 正向 mproxy 代理，url 如 https://xxx/abc --- */
    'mproxy'?: {
        'url': string;
        'auth': string;
        'data'?: kebab.Json;
        /** --- 落地端自定义 host 映射，如 {'www.maiyun.net': '127.0.0.1'}，或全部映射到一个 host --- */
        'hosts'?: Record<string, string> | string;
    };
    /** --- 手动传入请求体（优先于原始 req 流），用于 req 流已消费后仍需转发 body 的场景 --- */
    'body'?: Buffer | string | stream.Readable;
    /** --- 自定义 GET 查询参数，传入后直接替换代理目标 URL 的整个 query string --- */
    'querys'?: Record<string, any>;
    /** --- 默认为 default --- */
    'reuse'?: string | undici.ProxyAgent | undici.Agent;
}

/** --- http headers --- */
export type THttpHeaders = http.IncomingHttpHeaders & {
    'http-code'?: number;
    'http-url'?: string;
};
