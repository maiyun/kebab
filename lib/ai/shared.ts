/**
 * Project: Kebab, User: JianSuoQiYue
 * Date: 2026-12-24 14:30:00
 * Last: 2026-12-24 14:30:00
 */
// --- 第三方 ---
import type * as openai from 'openai';
// --- 库和定义 ---
import * as lText from '#kebab/lib/text.js';

/** --- 协议适配器发起请求所需的连接上下文 --- */
export interface IProtocolContext {
    /** --- 服务商接入点基础地址 --- */
    'endpoint': string;
    /** --- 鉴权密钥 --- */
    'secretKey': string;
    /** --- HTTP 请求实现（默认使用原生 fetch，可通过 opt.fetch 传入包装后的 lUndici.fetch 等自定义实现） --- */
    'fetch': (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
    /** --- 默认请求超时时间，单位毫秒 --- */
    'timeout'?: number;
    /** --- 单次调用传入的请求选项 --- */
    'requestOptions'?: openai.default.RequestOptions;
}

/** --- 协议适配器的统一失败返回结构 --- */
export interface IProtocolFailure {
    /** --- 请求是否成功 --- */
    'ok': false;
    /** --- 原始错误对象、上游 JSON 或错误文本 --- */
    'error': unknown;
    /** --- HTTP 状态码，无响应时为 0 --- */
    'status': number;
    /** --- 上游响应头中的追踪 ID --- */
    'requestId': string;
}

/** --- 协议适配器的统一成功返回结构 --- */
export interface IProtocolSuccess<T> {
    /** --- 请求是否成功 --- */
    'ok': true;
    /** --- 归一化后的响应对象或流 --- */
    'data': T;
}

/** --- 协议适配器调用结果 --- */
export type TProtocolResult<T> = IProtocolSuccess<T> | IProtocolFailure;

/** --- 解析后的 SSE 单帧事件 --- */
export interface ISseEvent {
    /** --- 事件名，未显式声明时为空串 --- */
    'event': string;
    /** --- 合并后的 data 载荷 --- */
    'data': string;
}

/** --- 解析后的 Data URL 图片内容 --- */
export interface IParsedDataUrl {
    /** --- MIME 类型 --- */
    'mimeType': string;
    /** --- Base64 编码正文 --- */
    'data': string;
}

/**
 * --- 组合超时信号与调用方传入的 AbortSignal ---
 * @param defaultTimeout 实例默认超时毫秒数
 * @param requestOptions 单次调用选项
 * @returns 组合后的 AbortSignal；均未配置时返回 undefined
 */
export function buildRequestSignal(
    defaultTimeout?: number,
    requestOptions?: openai.default.RequestOptions
): AbortSignal | undefined {
    const signals: AbortSignal[] = [];
    if (requestOptions?.signal) {
        signals.push(requestOptions.signal);
    }
    const timeout = requestOptions?.timeout ?? defaultTimeout;
    if (typeof timeout === 'number' && timeout > 0) {
        signals.push(AbortSignal.timeout(timeout));
    }
    if (signals.length === 0) {
        return undefined;
    }
    if (signals.length === 1) {
        return signals[0];
    }
    return AbortSignal.any(signals);
}

/**
 * --- 合并协议默认请求头与单次调用传入的自定义请求头 ---
 * @param base 协议默认请求头（键名小写）
 * @param extra 调用方在 RequestOptions.headers 中传入的请求头
 * @returns 合并后的请求头映射
 */
export function mergeRequestHeaders(
    base: Record<string, string>,
    extra?: openai.default.RequestOptions['headers']
): Record<string, string> {
    const headers: Record<string, string> = { ...base };
    if (!extra) {
        return headers;
    }
    if (extra instanceof Headers) {
        for (const [key, value] of extra) {
            headers[key.toLowerCase()] = value;
        }
        return headers;
    }
    if (Array.isArray(extra)) {
        for (const entry of extra) {
            if (!Array.isArray(entry) || entry.length < 2) {
                continue;
            }
            const [key, value] = entry;
            if (typeof key === 'string' && value !== null && value !== undefined) {
                headers[key.toLowerCase()] = String(value);
            }
        }
        return headers;
    }
    if (typeof extra === 'object') {
        const record = extra as Record<string, unknown>;
        for (const key in record) {
            const value = record[key];
            if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
                headers[key.toLowerCase()] = String(value);
            }
        }
    }
    return headers;
}

/**
 * --- 从响应头中提取常见的上游追踪 ID ---
 * @param headers HTTP 响应头
 * @returns 追踪 ID，不存在时返回空串
 */
export function readRequestId(headers: Headers): string {
    return headers.get('x-request-id') ??
        headers.get('request-id') ??
        headers.get('x-goog-request-id') ??
        '';
}

/**
 * --- 读取非 2xx HTTP 响应体，优先按 JSON 解析以便保留结构化错误 ---
 * @param res Fetch 响应对象
 * @returns 解析后的错误对象或原始文本
 */
export async function readErrorBody(res: Response): Promise<unknown> {
    try {
        const rawText = await res.text();
        if (!rawText) {
            return `HTTP ${res.status}`;
        }
        const parsed = lText.parseJson<Record<string, unknown>>(rawText);
        if (parsed && typeof parsed === 'object') {
            return parsed;
        }
        return rawText;
    }
    catch {
        return `HTTP ${res.status}`;
    }
}

/**
 * --- 解析 base64 编码的 Data URL ---
 * @param url 原始地址字符串
 * @returns 解析成功返回 mimeType 与 base64 数据，否则返回 null
 */
export function parseBase64DataUrl(url: string): IParsedDataUrl | null {
    const match = /^data:([^;,]+);base64,([\s\S]+)$/i.exec(url.trim());
    if (!match) {
        return null;
    }
    return {
        'mimeType': match[1].trim(),
        'data': match[2].trim(),
    };
}

/**
 * --- 按扩展名粗略推断图片 MIME 类型，无法识别时回退 image/jpeg ---
 * @param url 图片地址
 * @returns MIME 类型字符串
 */
export function guessImageMimeType(url: string): string {
    const clean = url.split(/[?#]/, 1)[0].toLowerCase();
    if (clean.endsWith('.png')) {
        return 'image/png';
    }
    if (clean.endsWith('.webp')) {
        return 'image/webp';
    }
    if (clean.endsWith('.gif')) {
        return 'image/gif';
    }
    if (clean.endsWith('.heic')) {
        return 'image/heic';
    }
    if (clean.endsWith('.heif')) {
        return 'image/heif';
    }
    return 'image/jpeg';
}

/**
 * --- 将 Responses API 的工具参数 JSON 字符串解析为普通对象 ---
 * @param raw 原始参数字符串或对象
 * @returns 解析后的对象；解析失败或非对象时返回空对象
 */
export function parseJsonObject(raw: unknown): Record<string, unknown> {
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        return raw as Record<string, unknown>;
    }
    if (typeof raw !== 'string') {
        return {};
    }
    const parsed = lText.parseJson<unknown>(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
    }
    return {};
}

/**
 * --- 构造归一化后的 OpenAI Responses 对象 ---
 * @param opt 响应核心字段
 * @returns 符合 OpenAI Responses 契约的响应对象
 */
export function buildResponseObject(opt: {
    'id': string;
    'model': string;
    'status': 'completed' | 'incomplete' | 'failed' | 'in_progress';
    'output': Array<Record<string, unknown>>;
    'outputText': string;
    'usage'?: {
        'input_tokens': number;
        'output_tokens': number;
        'total_tokens': number;
        'input_tokens_details'?: {
            'cached_tokens': number;
        };
        'output_tokens_details'?: {
            'reasoning_tokens': number;
        };
    };
    'incompleteReason'?: 'max_output_tokens' | 'content_filter';
    'error'?: {
        'code': string;
        'message': string;
    };
}): openai.default.Responses.Response {
    const res: Record<string, unknown> = {
        'id': opt.id,
        'object': 'response',
        'created_at': Math.floor(Date.now() / 1000),
        'status': opt.status,
        'model': opt.model,
        'output': opt.output,
        'output_text': opt.outputText,
        'error': opt.error ?? null,
        'incomplete_details': opt.incompleteReason ? { 'reason': opt.incompleteReason } : null,
    };
    if (opt.usage) {
        res['usage'] = opt.usage;
    }
    return res as unknown as openai.default.Responses.Response;
}

/**
 * --- 按 WHATWG SSE 规范逐帧解析二进制响应流 ---
 * @param body Fetch 响应体的 ReadableStream
 * @returns 异步迭代的 SSE 帧序列
 */
export async function* readSseEvents(
    body: ReadableStream<Uint8Array>
): AsyncGenerator<ISseEvent> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) {
                break;
            }
            buffer += decoder.decode(value, { 'stream': true });
            buffer = buffer.replace(/\r\n/g, '\n');
            let sepIdx = buffer.indexOf('\n\n');
            while (sepIdx !== -1) {
                const rawFrame = buffer.slice(0, sepIdx);
                buffer = buffer.slice(sepIdx + 2);
                const parsed = parseSseFrame(rawFrame);
                if (parsed) {
                    yield parsed;
                }
                sepIdx = buffer.indexOf('\n\n');
            }
        }
        buffer += decoder.decode();
        buffer = buffer.replace(/\r\n/g, '\n').trim();
        if (buffer) {
            const parsed = parseSseFrame(buffer);
            if (parsed) {
                yield parsed;
            }
        }
    }
    finally {
        reader.releaseLock();
    }
}

/**
 * --- 解析单个 SSE 文本帧 ---
 * @param frame 不含尾部双换行的单帧文本
 * @returns 含有效 data 的事件对象，注释或空帧返回 null
 */
function parseSseFrame(frame: string): ISseEvent | null {
    if (!frame.trim()) {
        return null;
    }
    let event = '';
    const dataLines: string[] = [];
    for (const line of frame.split('\n')) {
        if (!line || line.startsWith(':')) {
            continue;
        }
        const colonIdx = line.indexOf(':');
        const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
        let value = colonIdx === -1 ? '' : line.slice(colonIdx + 1);
        if (value.startsWith(' ')) {
            value = value.slice(1);
        }
        if (field === 'event') {
            event = value;
        }
        else if (field === 'data') {
            dataLines.push(value);
        }
    }
    if (dataLines.length === 0) {
        return null;
    }
    return {
        'event': event,
        'data': dataLines.join('\n'),
    };
}
