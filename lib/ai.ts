/**
 * Project: Kebab, User: JianSuoQiYue
 * Date: 2025-10-27 21:31:06
 * Last: 2025-10-27 21:31:08
 */
// --- 第三方 ---
import * as openai from 'openai';
import * as streaming from 'openai/streaming';
// --- 库和定义 ---
import * as kebab from '#kebab/index.js';
import * as lCore from '#kebab/lib/core.js';
import * as lText from '#kebab/lib/text.js';
import * as sCtr from '#kebab/sys/ctr.js';
import * as lAiAnthropic from './ai/anthropic.js';
import * as lAiGemini from './ai/gemini.js';

/**
 * --- 参考：https://help.aliyun.com/zh/model-studio/what-is-model-studio ---
 * --- 阿里模型：https://help.aliyun.com/zh/model-studio/getting-started/models ---
 */

/** --- 服务商定义 --- */
export enum ESERVICE {
    /** --- 阿里中国大陆区 --- */
    'ALICN',
    /** --- 阿里新加坡 --- */
    'ALIAS',
    /** --- 阿里美国 --- */
    'ALINE',
    /** --- 微软 Azure --- */
    'AZURE',
    /** --- 微软 Azure 2 --- */
    'AZURE2',
    /** --- 微软 Azure 3 --- */
    'AZURE3',
    /** --- Gemini --- */
    'GEMINI',
    /** --- Grok --- */
    'GROK',
    /** --- 火山引擎中国大陆区 --- */
    'VOLCN',
    /** --- 火山引擎国际区 --- */
    'VOLAS',
    /** --- Deepseek --- */
    'DEEPSEEK',
    /** --- 小米 MIMO --- */
    'MIMO',

    // --- 以下为第三方服务商 ---

    /** --- OpenRouter --- */
    'OPENROUTER',
    /** --- OfoxAI --- */
    'OFOX',
    /** --- Anthropic --- */
    'ANTHROPIC',
}

/** --- 接口协议定义 --- */
export enum EPROTOCOL {
    /** --- OpenAI 兼容协议 --- */
    'OPENAI',
    /** --- Google Gemini 原生协议 --- */
    'GEMINI',
    /** --- Anthropic Messages 原生协议 --- */
    'ANTHROPIC',
}

/** --- 选项 --- */
export interface IOptions {
    /** --- 服务商 ---- */
    'service': ESERVICE;
    /** --- 接口协议，不传时按服务商使用默认协议 --- */
    'protocol'?: EPROTOCOL;
    /** --- 覆盖配置的接入点。百炼只填 API Host（域名） --- */
    'endpoint'?: string;
    /** --- 密钥 --- */
    'secretKey'?: string;
    /** --- 自定义 fetch 函数 --- */
    'fetch'?: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
    /** --- 请求超时，毫秒 --- */
    'timeout'?: number;
}

/** --- AI 调用错误详情 --- */
export interface IError {
    /** --- 触发错误的方法 --- */
    'action': 'chat' | 'response' | 'embedding' | 'image' | 'video' | 'poll';
    /** --- 服务商 --- */
    'service': ESERVICE;
    /** --- 请求模型名（如可用） --- */
    'model'?: string;
    /** --- HTTP 状态码，无 HTTP 响应时为 0 --- */
    'status': number;
    /** --- 上游错误码（如 model_not_found、DataInspectionFailed） --- */
    'code': string;
    /** --- 上游错误类型（如 invalid_request_error） --- */
    'type': string;
    /** --- 上游请求追踪 ID（x-request-id / request_id） --- */
    'requestId': string;
    /** --- 错误消息摘要 --- */
    'message': string;
    /** --- 是否为模型服务商内容安全/审核拦截（属于已知业务拦截，不写服务端错误日志） --- */
    'moderated': boolean;
    /** --- 是否为调用方主动通过 signal 中止请求（属于正常取消，不写服务端错误日志） --- */
    'aborted'?: boolean;
    /** --- 上游原始错误体（如有） --- */
    'raw'?: unknown;
}

/** --- openai 的连接对象 --- */
const links: Array<{
    'token': string;
    'endpoint': string;
    'fetch': NonNullable<IOptions['fetch']>;
    'timeout': IOptions['timeout'];
    'link': openai.OpenAI;
}> = [];

export class Ai {

    private _link?: openai.OpenAI;

    private readonly _fetch: NonNullable<IOptions['fetch']>;

    private readonly _timeout?: number;

    private readonly _secretKey: string;

    private readonly _service: ESERVICE;

    private readonly _protocol: EPROTOCOL;

    private readonly _endpoint: string;

    private readonly _dashScopeBaseURL: string = '';

    private readonly _configError: string = '';

    private readonly _ctr?: sCtr.Ctr;

    /** --- 最近一次调用的错误详情 --- */
    private _error: IError | null = null;

    public constructor(ctrEtc: sCtr.Ctr | kebab.IConfigAi, opt: IOptions) {
        const service = ESERVICE[opt.service];
        let configAi: kebab.IConfigAi | undefined;
        if (ctrEtc instanceof sCtr.Ctr) {
            this._ctr = ctrEtc;
            const config = ctrEtc.getPrototype('_config');
            configAi = config.ai?.[service];
        }
        else {
            configAi = ctrEtc;
        }
        const secretKey = opt.secretKey ?? configAi?.skey ?? '';
        const protocol = opt.protocol ?? resolveDefaultProtocol(opt.service);
        let endpoint: string;
        switch (opt.service) {
            case ESERVICE.ALICN:
            case ESERVICE.ALIAS:
            case ESERVICE.ALINE: {
                const configured = opt.endpoint ?? configAi?.endpoint;
                const host = typeof configured === 'string' ? configured.trim() : '';
                const url = URL.parse(`https://${host}`);
                const origin = url?.hostname === host.toLowerCase() ? url.origin : '';
                endpoint = `${origin}/compatible-mode/v1`;
                this._dashScopeBaseURL = `${origin}/api/v1`;
                if (!origin) {
                    this._configError = `Configure ai.${service}.endpoint with the API Host`;
                }
                else if (!secretKey) {
                    this._configError = 'Missing API key';
                }
                break;
            }
            case ESERVICE.AZURE: {
                endpoint = opt.endpoint ?? configAi?.endpoint ?? '';
                break;
            }
            case ESERVICE.AZURE2: {
                endpoint = opt.endpoint ?? configAi?.endpoint ?? '';
                break;
            }
            case ESERVICE.GEMINI: {
                const defaultUrl = protocol === EPROTOCOL.OPENAI
                    ? 'https://generativelanguage.googleapis.com/v1beta/openai/'
                    : 'https://generativelanguage.googleapis.com';
                endpoint = resolveEndpoint(opt.endpoint, configAi?.endpoint, defaultUrl);
                break;
            }
            case ESERVICE.ANTHROPIC: {
                const defaultUrl = protocol === EPROTOCOL.OPENAI
                    ? 'https://api.anthropic.com/v1'
                    : 'https://api.anthropic.com';
                endpoint = resolveEndpoint(opt.endpoint, configAi?.endpoint, defaultUrl);
                break;
            }
            case ESERVICE.GROK: {
                endpoint = resolveEndpoint(opt.endpoint, configAi?.endpoint, 'https://api.x.ai/v1');
                break;
            }
            case ESERVICE.VOLCN: {
                endpoint = resolveEndpoint(opt.endpoint, configAi?.endpoint, 'https://ark.cn-beijing.volces.com/api/v3');
                break;
            }
            case ESERVICE.VOLAS: {
                endpoint = resolveEndpoint(opt.endpoint, configAi?.endpoint, 'https://ark.ap-southeast.bytepluses.com/api/v3');
                break;
            }
            case ESERVICE.DEEPSEEK: {
                endpoint = resolveEndpoint(opt.endpoint, configAi?.endpoint, 'https://api.deepseek.com');
                break;
            }
            case ESERVICE.MIMO: {
                endpoint = resolveEndpoint(opt.endpoint, configAi?.endpoint, 'https://api.xiaomimimo.com/v1');
                break;
            }
            case ESERVICE.OPENROUTER: {
                endpoint = resolveEndpoint(opt.endpoint, configAi?.endpoint, 'https://openrouter.ai/api/v1');
                break;
            }
            case ESERVICE.OFOX: {
                const defaultUrl = protocol === EPROTOCOL.ANTHROPIC
                    ? 'https://api.ofox.ai/anthropic'
                    : 'https://api.ofox.ai/v1';
                endpoint = resolveEndpoint(opt.endpoint, configAi?.endpoint, defaultUrl);
                break;
            }
            default: {
                // --- ESERVICE.AZURE3 ---
                endpoint = opt.endpoint ?? configAi?.endpoint ?? '';
            }
        }
        this._fetch = opt.fetch ?? fetch;
        this._timeout = opt.timeout;
        this._secretKey = secretKey;
        this._service = opt.service;
        this._protocol = protocol;
        this._endpoint = endpoint;
    }

    /** --- 首次访问时获取或创建 OpenAI SDK 客户端 --- */
    public get link(): openai.OpenAI {
        if (this._link) {
            return this._link;
        }
        const token = `${this._service}-${this._secretKey}`;
        const cached = links.find(item =>
            item.token === token && item.endpoint === this._endpoint &&
            item.fetch === this._fetch && item.timeout === this._timeout
        );
        if (cached) {
            this._link = cached.link;
            return this._link;
        }
        // --- 百炼缺少密钥时，仍允许读取 SDK 对象 ---
        this._link = new openai.OpenAI({
            'apiKey': this._configError && !this._secretKey ? () => Promise.resolve('') : this._secretKey,
            'baseURL': this._endpoint,
            'fetch': this._fetch,
            'timeout': this._timeout,
        });
        links.push({
            'token': token,
            'endpoint': this._endpoint,
            'fetch': this._fetch,
            'timeout': this._timeout,
            'link': this._link,
        });
        return this._link;
    }

    /** --- 获取当前服务商 --- */
    public get service(): ESERVICE {
        return this._service;
    }

    /** --- 获取当前接口协议 --- */
    public get protocol(): EPROTOCOL {
        return this._protocol;
    }

    /**
     * --- 获取最近一次 AI 调用失败的错误详情 ---
     * 每次发起新调用前会自动清空；仅当最近一次调用返回 false 时有值。
     * @returns 错误详情对象，未发生错误时返回 null
     */
    public getError(): IError | null {
        return this._error;
    }

    /**
     * --- 清空上次错误并检查百炼配置 ---
     * @param action 本次调用的方法
     * @param model 请求的模型
     * @returns 配置错误时记录错误并返回 false
     */
    private _startRequest(action: IError['action'], model?: string): boolean {
        this._error = null;
        if (this._configError) {
            this._setError(action, this._configError, model);
            return false;
        }
        return true;
    }

    /**
     * --- 记录最近一次调用错误并提取上游状态码、错误码与 requestId ---
     * @param action 调用方法名
     * @param err 捕获的异常、上游 JSON 响应或错误文本
     * @param model 请求模型名
     * @param httpStatus 可选 HTTP 状态码
     * @param headerRequestId 可选 HTTP 响应头中的 x-request-id
     * @returns 归一化后的错误详情
     */
    private _setError(
        action: IError['action'],
        err: unknown,
        model?: string,
        httpStatus?: number,
        headerRequestId?: string
    ): IError {
        let status = httpStatus ?? 0;
        let code = '';
        let type = '';
        let requestId = headerRequestId ?? '';
        let message = '';
        let raw: unknown;

        if (typeof err === 'string') {
            message = err;
        }
        else if (err && typeof err === 'object') {
            const obj = err as Record<string, any>;
            if (typeof obj['status'] === 'number') {
                status = obj['status'];
            }
            const nested = obj['error'] && typeof obj['error'] === 'object'
                ? obj['error'] as Record<string, any>
                : null;
            code = String(obj['code'] ?? nested?.['code'] ?? '');
            const rawType = obj['type'] === 'error' && nested?.['type']
                ? nested['type']
                : (obj['type'] ?? nested?.['type'] ?? (typeof nested?.['status'] === 'string' ? nested['status'] : ''));
            type = String(rawType ?? '');
            let hdrReqId: string | undefined;
            const headers = obj['headers'];
            if (headers) {
                if (typeof headers.get === 'function') {
                    const val = headers.get('x-request-id') ?? headers.get('request-id');
                    if (val) {
                        hdrReqId = String(val);
                    }
                }
                else if (typeof headers === 'object') {
                    const val = headers['x-request-id'] ?? headers['request-id'];
                    if (val) {
                        hdrReqId = String(val);
                    }
                }
            }
            requestId = String(
                obj['requestID'] ?? obj['request_id'] ?? nested?.['request_id'] ?? hdrReqId ?? requestId
            );
            message = String(obj['message'] ?? nested?.['message'] ?? '');
            raw = nested ?? (err instanceof Error ? undefined : obj);
        }

        if (!message) {
            message = 'Unknown AI error';
        }
        const aborted = err instanceof openai.APIUserAbortError ||
            (err instanceof Error && err.name === 'AbortError');
        const info: IError = {
            'action': action,
            'service': this._service,
            ...(model ? { 'model': model } : {}),
            'status': status,
            'code': code,
            'type': type,
            'requestId': requestId,
            'message': message,
            'moderated': this._isModerated(code, type, message, raw),
            ...(aborted ? { 'aborted': true } : {}),
            ...(raw !== undefined ? { 'raw': raw } : {}),
        };
        this._error = info;
        return info;
    }

    /**
     * --- 判断错误是否属于各主流模型服务商的内容安全/审核拦截 ---
     * 覆盖阿里云百炼、OpenAI/Azure、火山方舟、Gemini 等常见返回结构。
     */
    private _isModerated(code: string, type: string, message: string, raw?: unknown): boolean {
        const c = code.toLowerCase();
        const t = type.toLowerCase();
        const m = message.toLowerCase();
        if (
            c === 'datainspectionfailed' ||
            c === 'data_inspection_failed' ||
            c === 'content_filter' ||
            c === 'content_policy_violation' ||
            c === 'responsibleaipolicyviolation' ||
            c === 'prohibited_content' ||
            c === 'safety' ||
            c === 'recitation' ||
            c === 'blocklist' ||
            c === 'spii' ||
            c === 'image_safety' ||
            c.includes('sensitivecontentdetected')
        ) {
            return true;
        }
        if (t === 'content_policy_violation') {
            return true;
        }
        if (raw && typeof raw === 'object') {
            const inner = (raw as Record<string, any>)['innererror'];
            if (inner && typeof inner === 'object' && String(inner['code'] ?? '').toLowerCase() === 'responsibleaipolicyviolation') {
                return true;
            }
        }
        if (m.includes('inappropriate content') || m.includes('content management policy')) {
            return true;
        }
        return false;
    }

    /** --- 格式化错误日志摘要 --- */
    private _formatErrorLog(info: IError): string {
        const parts: string[] = [];
        if (info.status) {
            parts.push(`status=${info.status}`);
        }
        if (info.code) {
            parts.push(`code=${info.code}`);
        }
        if (info.requestId) {
            parts.push(`req=${info.requestId}`);
        }
        const prefix = parts.length ? `[${parts.join(' ')}] ` : '';
        return `[AI][${info.action.toUpperCase()}] ${prefix}${info.message}`;
    }

    /** --- 创建非流式对话 --- */
    public async chat(
        body: openai.default.Chat.Completions.ChatCompletionCreateParamsNonStreaming,
        options?: openai.default.RequestOptions
    ): Promise<openai.APIPromise<openai.default.Chat.ChatCompletion> | false>;
    /** --- 创建流式对话 --- */
    public async chat(
        body: openai.default.Chat.Completions.ChatCompletionCreateParamsStreaming,
        options?: openai.default.RequestOptions
    ): Promise<openai.APIPromise<streaming.Stream<openai.default.Chat.ChatCompletionChunk>> | false>;
    /**
     * --- 创建 Chat Completions 对话，支持非流式与流式以及传入 AbortSignal 等请求选项 ---
     * @param body OpenAI Chat Completions 请求体
     * @param options 可选 OpenAI SDK 请求选项（如 signal、timeout、headers）
     * @returns 上游响应或流对象；失败、审核拦截或主动中止时返回 false（详情可经 getError() 读取）
     */
    public async chat(
        body: openai.default.Chat.Completions.ChatCompletionCreateParams,
        options?: openai.default.RequestOptions
    ): Promise<openai.APIPromise<openai.default.Chat.ChatCompletion> |
        openai.APIPromise<streaming.Stream<openai.default.Chat.ChatCompletionChunk>> |
        false> {
        if (!this._startRequest('chat', body.model)) {
            return false;
        }
        if (this._protocol !== EPROTOCOL.OPENAI) {
            this._setError('chat', 'Unsupported protocol', typeof body.model === 'string' ? body.model : undefined);
            return false;
        }
        try {
            return await this.link.chat.completions.create(body, options);
        }
        catch (e: unknown) {
            const info = this._setError('chat', e, typeof body.model === 'string' ? body.model : undefined);
            if (!info.moderated && !info.aborted) {
                lCore.debug('[AI][CHAT]', e);
                lCore.log(this._ctr ?? {}, this._formatErrorLog(info), '-error');
            }
            return false;
        }
    }

    /** --- 创建非流式 Response --- */
    public async response(
        body: openai.default.Responses.ResponseCreateParamsNonStreaming,
        options?: openai.default.RequestOptions
    ): Promise<openai.default.Responses.Response | false>;
    /** --- 创建流式 Response --- */
    public async response(
        body: openai.default.Responses.ResponseCreateParamsStreaming,
        options?: openai.default.RequestOptions
    ): Promise<AsyncIterable<openai.default.Responses.ResponseStreamEvent> | false>;
    /**
     * --- 创建 Responses API 对话，支持 OpenAI、Gemini 与 Anthropic 协议，支持非流式与流式以及传入 AbortSignal 等请求选项 ---
     * @param body OpenAI Responses API 请求体
     * @param options 可选请求选项（如 signal、timeout、headers）
     * @returns 上游响应或流对象；失败、审核拦截或主动中止时返回 false（详情可经 getError() 读取）
     */
    public async response(
        body: openai.default.Responses.ResponseCreateParams,
        options?: openai.default.RequestOptions
    ): Promise<openai.default.Responses.Response |
        AsyncIterable<openai.default.Responses.ResponseStreamEvent> |
        false> {
        const model = typeof body.model === 'string' ? body.model : undefined;
        if (!this._startRequest('response', model)) {
            return false;
        }
        if (this._protocol === EPROTOCOL.GEMINI || this._protocol === EPROTOCOL.ANTHROPIC) {
            if (!this._secretKey) {
                this._setError('response', 'Missing API key', model);
                return false;
            }
            const ctx = {
                'endpoint': this._endpoint,
                'secretKey': this._secretKey,
                'fetch': this._fetch,
                'timeout': this._timeout,
                'requestOptions': options,
            };
            const result = this._protocol === EPROTOCOL.GEMINI
                ? await lAiGemini.callResponse(ctx, body)
                : await lAiAnthropic.callResponse(ctx, body);
            if (!result.ok) {
                const info = this._setError('response', result.error, model, result.status, result.requestId);
                if (!info.moderated && !info.aborted) {
                    lCore.debug('[AI][RESPONSE]', result.error);
                    lCore.log(this._ctr ?? {}, this._formatErrorLog(info), '-error');
                }
                return false;
            }
            return result.data;
        }
        try {
            const sanitizedBody = stripThoughtSignatures(body);
            return await this.link.responses.create(
                sanitizedBody as openai.default.Responses.ResponseCreateParamsNonStreaming,
                options
            );
        }
        catch (e: unknown) {
            const info = this._setError('response', e, model);
            if (!info.moderated && !info.aborted) {
                lCore.debug('[AI][RESPONSE]', e);
                lCore.log(this._ctr ?? {}, this._formatErrorLog(info), '-error');
            }
            return false;
        }
    }

    /**
     * --- 创建文本向量，支持传入 AbortSignal 等请求选项 ---
     * @param body OpenAI Embeddings 请求体
     * @param options 可选 OpenAI SDK 请求选项
     * @returns 上游向量响应；失败或主动中止时返回 false
     */
    public async embedding(
        body: openai.default.EmbeddingCreateParams,
        options?: openai.default.RequestOptions
    ): Promise<openai.APIPromise<openai.default.CreateEmbeddingResponse> | false> {
        if (!this._startRequest('embedding', body.model)) {
            return false;
        }
        if (this._protocol !== EPROTOCOL.OPENAI) {
            this._setError('embedding', 'Unsupported protocol', typeof body.model === 'string' ? body.model : undefined);
            return false;
        }
        try {
            return await this.link.embeddings.create(body, options);
        }
        catch (e: unknown) {
            const info = this._setError('embedding', e, typeof body.model === 'string' ? body.model : undefined);
            if (!info.moderated && !info.aborted) {
                lCore.debug('[AI][EMBEDDING]', e);
                lCore.log(this._ctr ?? {}, this._formatErrorLog(info), '-error');
            }
            return false;
        }
    }

    /** --- 生成图像，不支持 GEMINI、GROK 服务商 --- */
    public async image(opt: {
        'model': string;
        /** --- 提示词 --- */
        'prompt': string;
        /** --- 参考图，请注意模型是否支持，以及是否支持多张，仅支持 ALICN、ALIAS、ALINE、VOLCN、VOLAS 服务商 --- */
        'imgs'?: string[];
        /** --- 模型是否自动优化提示词，默认为 false，但有些服务商可能无效 --- */
        'extend'?: boolean;
        /** --- 负面提示词，用于引导模型避免生成某些内容 --- */
        'negative'?: string;
        /** --- 长 x 宽，不同模型要求不同，如 [1664, 928] --- */
        'size': number[];
        /** --- 生成图片的数量，默认为 1 --- */
        'n'?: number;
        /** --- 随机种子，默认为随机 --- */
        'seed'?: number;
    }): Promise<{
        /** --- 图像列表 --- */
        'list': Array<{
            'url': string;
            /** --- 优化后的提示词 --- */
            'text': string;
        }>;
        /** --- 随机种子 --- */
        'seed': number;
        /** --- 请求编号 --- */
        'request': string;
    } | false> {
        if (!this._startRequest('image', opt.model)) {
            return false;
        }
        if (!this._secretKey) {
            this._setError('image', 'Missing API key', opt.model);
            return false;
        }
        const seed = opt.seed ?? lCore.rand(0, 2147483647);
        switch (this._service) {
            case ESERVICE.ALICN:
            case ESERVICE.ALIAS:
            case ESERVICE.ALINE: {
                // --- 阿里云 DashScope 图像生成 ---
                try {
                    const res = await this._fetch(`${this._dashScopeBaseURL}/services/aigc/multimodal-generation/generation`, {
                        'method': 'POST',
                        'headers': {
                            'authorization': `Bearer ${this._secretKey}`,
                            'content-type': 'application/json',
                        },
                        'body': lText.stringifyJson({
                            'model': opt.model,
                            'input': {
                                'messages': [
                                    {
                                        'role': 'user',
                                        'content': [
                                            ...(opt.imgs?.map(url => ({
                                                'image': url,
                                            })) ?? []),
                                            {
                                                'text': opt.prompt,
                                            }
                                        ]
                                    }
                                ]
                            },
                            'parameters': {
                                'negative_prompt': opt.negative ?? ' ',
                                'prompt_extend': opt.extend ?? false,
                                'watermark': false,
                                'size': `${opt.size[0]}*${opt.size[1]}`,
                                'n': opt.n ?? 1,
                                'seed': seed,
                            },
                        }),
                    });
                    const json = await res.json();
                    if (!json.output?.choices?.[0]) {
                        const info = this._setError('image', json, opt.model, res.status, res.headers.get('x-request-id') ?? '');
                        if (!info.moderated) {
                            lCore.debug('[AI][IMAGE]', json);
                            lCore.log(this._ctr ?? {}, this._formatErrorLog(info), '-error');
                        }
                        return false;
                    }
                    return {
                        'list': json.output.choices[0].message.content.filter((item: any) => item.image).map((item: any) => {
                            const content = json.output.choices[0].message.content;
                            const itemIndex = content.indexOf(item);
                            return {
                                'url': item.image,
                                'text': content[itemIndex + 1]?.text ?? '',
                            };
                        }),
                        'seed': seed,
                        'request': json.request_id,
                    };
                }
                catch (e: unknown) {
                    const info = this._setError('image', e, opt.model);
                    lCore.debug('[AI][IMAGE]', e);
                    lCore.log(this._ctr ?? {}, this._formatErrorLog(info), '-error');
                    return false;
                }
            }
            case ESERVICE.AZURE:
            case ESERVICE.AZURE2:
            case ESERVICE.AZURE3: {
                try {
                    const json = await this.link.images.generate({
                        'model': opt.model,
                        'prompt': opt.prompt,
                        'size': `${opt.size[0]}x${opt.size[1]}`,
                        'n': opt.n ?? 1,
                    });
                    if (!json.data?.[0]) {
                        const info = this._setError('image', json, opt.model);
                        lCore.debug('[AI][IMAGE]', json);
                        lCore.log(this._ctr ?? {}, this._formatErrorLog(info), '-error');
                        return false;
                    }
                    return {
                        'list': json.data.map((item: any) => ({
                            'url': item.url ?? item.b64_json,
                            'text': item.revised_prompt ?? opt.prompt,
                        })),
                        'seed': seed,
                        'request': json.created.toString(),
                    };
                }
                catch (e: unknown) {
                    const info = this._setError('image', e, opt.model);
                    lCore.debug('[AI][IMAGE]', e);
                    lCore.log(this._ctr ?? {}, this._formatErrorLog(info), '-error');
                    return false;
                }
            }
            case ESERVICE.GEMINI: {
                this._setError('image', 'Unsupported service', opt.model);
                return false;
            }
            case ESERVICE.GROK: {
                this._setError('image', 'Unsupported service', opt.model);
                return false;
            }
            case ESERVICE.VOLCN:
            case ESERVICE.VOLAS: {
                try {
                    const res = await this._fetch(`${this._endpoint}/images/generations`, {
                        'method': 'POST',
                        'headers': {
                            'authorization': `Bearer ${this._secretKey}`,
                            'content-type': 'application/json',
                        },
                        'body': lText.stringifyJson({
                            'model': opt.model,
                            'prompt': opt.prompt,
                            'watermark': false,
                            'size': `${opt.size[0]}x${opt.size[1]}`,
                            'seed': seed,
                            ...(opt.n && opt.n > 1 ? {
                                'sequential_image_generation': 'auto',
                                'sequential_image_generation_options': {
                                    'max_images': 4,
                                },
                            } : {
                                'sequential_image_generation': 'disabled',
                            }),
                            ...(opt.imgs?.length ? {
                                'image': opt.imgs.length === 1 ? opt.imgs[0] : opt.imgs,
                            } : {}),
                        }),
                    });
                    const json = await res.json();
                    if (!json.data?.[0]) {
                        const info = this._setError('image', json, opt.model, res.status, res.headers.get('x-request-id') ?? '');
                        if (!info.moderated) {
                            lCore.debug('[AI][IMAGE]', json);
                            lCore.log(this._ctr ?? {}, this._formatErrorLog(info), '-error');
                        }
                        return false;
                    }
                    return {
                        'list': json.data.map((item: any) => ({
                            'url': item.url,
                            'text': opt.prompt,
                        })),
                        'seed': seed,
                        'request': json.created.toString(),
                    };
                }
                catch (e: unknown) {
                    const info = this._setError('image', e, opt.model);
                    lCore.debug('[AI][IMAGE]', e);
                    lCore.log(this._ctr ?? {}, this._formatErrorLog(info), '-error');
                    return false;
                }
            }
            case ESERVICE.DEEPSEEK:
            case ESERVICE.MIMO:
            case ESERVICE.OPENROUTER:
            case ESERVICE.OFOX:
            case ESERVICE.ANTHROPIC: {
                this._setError('image', 'Unsupported service', opt.model);
                return false;
            }
        }
    }

    /** --- 异步生成视频，仅支持 ALICN、ALIAS、ALINE --- */
    public async video(opt: {
        'model': string;
        /** --- 提示词，参考类可用 [I1] 指代图片，如 `[I1] 看向 [I2]` --- */
        'prompt': string;
        /** --- 文本(默认)、首尾帧、参考图 --- */
        'mode'?: 'text' | 'frame' | 'ref';
        /** --- 参考图，1 张为首帧，2 张为首尾帧 --- */
        'imgs'?: string[];
        /** --- 负面提示词，用于引导模型避免生成某些内容 --- */
        'negative'?: string;
        /** --- 模型是否自动优化提示词，默认为 false，但有些服务商可能无效 --- */
        'extend'?: boolean;
        /** --- 分辨率，默认 720p --- */
        'resolution'?: '480p' | '720p' | '1080p';
        /** --- 比例，默认 16:9 --- */
        'ratio'?: '16:9' | '9:16' | '4:3' | '3:4' | '1:1' | '21:9';
        /** --- 视频时长，默认 2 秒 --- */
        'duration'?: number;
        /** --- 镜头，默认单镜头 single --- */
        'shot'?: 'single' | 'multi';
        /** --- 视频声音，默认 false，true 代表自动配音，字符串代表自定义音频网址 --- */
        'audio'?: boolean | string;
        /** --- 随机种子，默认为随机，范围 0 - 2147483647 --- */
        'seed'?: number;
    }): Promise<{
        'task': string;
        'status': 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELED' | 'UNKNOWN';
        'seed': number;
        'request': string;
    } | false> {
        if (!this._startRequest('video', opt.model)) {
            return false;
        }
        if (this._service !== ESERVICE.ALICN && this._service !== ESERVICE.ALIAS && this._service !== ESERVICE.ALINE) {
            this._setError('video', 'Unsupported service', opt.model);
            return false;
        }
        if (!this._secretKey) {
            this._setError('video', 'Missing API key', opt.model);
            return false;
        }
        const mode = opt.mode ?? 'text';
        const imgs = opt.imgs ?? [];
        const resolution = opt.resolution ?? '720p';
        const ratio = opt.ratio ?? '16:9';
        const duration = opt.duration ?? 2;
        const shot = opt.shot ?? 'single';
        const audio = opt.audio ?? false;
        const seed = opt.seed ?? lCore.rand(0, 2147483647);
        const extend = opt.extend ?? false;

        /** --- x*x --- */
        let size = '';
        if (resolution === '480p') {
            // --- 不支持 ---
            return false;
        }
        else if (resolution === '720p') {
            switch (ratio) {
                case '21:9': {
                    // --- 不支持 ---
                    return false;
                }
                case '16:9': {
                    size = '1280*720';
                    break;
                }
                case '9:16': {
                    size = '720*1280';
                    break;
                }
                case '4:3': {
                    size = '1088*832';
                    break;
                }
                case '3:4': {
                    size = '832*1088';
                    break;
                }
                default: {
                    // --- 1:1 ---
                    size = '960*960';
                }
            }
        }
        else {
            // --- 1080p ---
            switch (ratio) {
                case '21:9': {
                    // --- 不支持 ---
                    return false;
                }
                case '16:9': {
                    size = '1920*1080';
                    break;
                }
                case '9:16': {
                    size = '1080*1920';
                    break;
                }
                case '4:3': {
                    size = '1632*1248';
                    break;
                }
                case '3:4': {
                    size = '1248*1632';
                    break;
                }
                default: {
                    // --- 1:1 ---
                    size = '1440*1440';
                }
            }
        }
        // --- 按模式组装参考图/首尾帧参数 ---
        const frameParams: Record<string, string | string[]> = {};
        if (mode === 'frame') {
            if (imgs.length > 1) {
                frameParams['first_frame_url'] = imgs[0];
                frameParams['last_frame_url'] = imgs[1];
            }
            else {
                frameParams['img_url'] = imgs[0];
            }
        }
        else if (mode !== 'text') {
            frameParams['reference_urls'] = imgs;
        }

        // --- 提交异步视频生成任务 ---
        try {
            const res = await this._fetch(`${this._dashScopeBaseURL}/services/aigc/video-generation/video-synthesis`, {
                'method': 'POST',
                'headers': {
                    'authorization': `Bearer ${this._secretKey}`,
                    'content-type': 'application/json',
                    'X-DashScope-Async': 'enable',
                },
                'body': lText.stringifyJson({
                    'model': opt.model,
                    'input': {
                        'prompt': opt.prompt.replace(/\[I(\d+)\]/g, 'Character$1'),
                        ...(typeof audio === 'string' ? { 'audio_url': audio } : {}),
                    },
                    'parameters': {
                        'negative_prompt': opt.negative ?? ' ',
                        'watermark': false,
                        'size': size,
                        'seed': seed,
                        'audio': audio ? true : false,
                        'duration': duration,
                        'shot_type': shot,
                        'prompt_extend': extend,
                        ...frameParams,
                    },
                }),
            });
            const json = await res.json();
            if (!json.output?.task_id) {
                const info = this._setError('video', json, opt.model, res.status, res.headers.get('x-request-id') ?? '');
                if (!info.moderated) {
                    lCore.debug('[AI][VIDEO]', json);
                    lCore.log(this._ctr ?? {}, this._formatErrorLog(info), '-error');
                }
                return false;
            }
            const task = json.output.task_id;
            return {
                'task': task,
                'status': json.output.task_status,
                'seed': seed,
                'request': json.request_id,
            };
        }
        catch (e: unknown) {
            const info = this._setError('video', e, opt.model);
            lCore.debug('[AI][VIDEO]', e);
            lCore.log(this._ctr ?? {}, this._formatErrorLog(info), '-error');
            return false;
        }
    }

    /** --- 轮询任务 --- */
    public async poll(opt: {
        'type': 'video';
        'task': string;
    }): Promise<{
        'task': string;
        'status': 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELED' | 'UNKNOWN';
        /** --- 任务提交时间 --- */
        'add'?: number;
        /** --- 任务开始时间 --- */
        'start'?: number;
        /** --- 任务结束时间 --- */
        'end'?: number;
        /** --- 文件地址 --- */
        'url'?: string;
        /** --- 错误信息，成功时不返回 --- */
        'error'?: string;
    } | false> {
        if (!this._startRequest('poll')) {
            return false;
        }
        if (this._service !== ESERVICE.ALICN && this._service !== ESERVICE.ALIAS && this._service !== ESERVICE.ALINE) {
            this._setError('poll', 'Unsupported service');
            return false;
        }
        if (!this._secretKey) {
            this._setError('poll', 'Missing API key');
            return false;
        }
        try {
            const res = await this._fetch(`${this._dashScopeBaseURL}/tasks/${opt.task}`, {
                'method': 'GET',
                'headers': {
                    'authorization': `Bearer ${this._secretKey}`,
                },
            });
            const json = await res.json();
            if (!json.output?.task_status) {
                const info = this._setError('poll', json, undefined, res.status, res.headers.get('x-request-id') ?? '');
                lCore.debug('[AI][POLL]', json);
                lCore.log(this._ctr ?? {}, this._formatErrorLog(info), '-error');
                return false;
            }
            return {
                'task': json.output.task_id,
                'status': json.output.task_status,
                'add': json.output.submit_time,
                'start': json.output.scheduled_time,
                'end': json.output.end_time,
                'url': json.output.video_url,
                'error': json.output.message ? `(${json.output.code})${json.output.message}` : undefined,
            };
        }
        catch (e: unknown) {
            const info = this._setError('poll', e);
            lCore.debug('[AI][POLL]', e);
            lCore.log(this._ctr ?? {}, this._formatErrorLog(info), '-error');
            return false;
        }
    }
}

/**
 * --- 创建一个 AI 对象 ---
 * @param ctrEtc 控制器或服务商配置
 * @param opt 选项，其中 endpoint 优先于服务商配置，protocol 不传时按服务商选择默认协议
 * @returns AI 对象，百炼配置有误时调用方法返回 false，详情见 getError()
 */
export function get(ctrEtc: sCtr.Ctr | kebab.IConfigAi, opt: IOptions): Ai {
    return new Ai(ctrEtc, opt);
}

/**
 * --- 按服务商推导默认接口协议 ---
 * @param service 服务商枚举
 * @returns 默认协议枚举
 */
function resolveDefaultProtocol(service: ESERVICE): EPROTOCOL {
    if (service === ESERVICE.GEMINI) {
        return EPROTOCOL.GEMINI;
    }
    if (service === ESERVICE.ANTHROPIC) {
        return EPROTOCOL.ANTHROPIC;
    }
    return EPROTOCOL.OPENAI;
}

/**
 * --- 按调用参数 > 非空配置 > 服务商默认值的优先级解析接入点 ---
 * @param override 调用参数传入的接入点
 * @param configured 配置文件中的接入点
 * @param fallback 服务商与协议对应的默认接入点
 * @returns 最终接入点地址
 */
function resolveEndpoint(override: string | undefined, configured: string | undefined, fallback: string): string {
    if (override !== undefined) {
        return override;
    }
    const trimmed = configured?.trim();
    if (trimmed) {
        return trimmed;
    }
    return fallback;
}

/**
 * --- 判断 OpenAI Responses reasoning 节点是否包含有效载荷（摘要、内容或加密思考串） ---
 * @param rec reasoning 节点记录
 * @returns 存在至少一项有效载荷时返回 true
 */
function hasOpenAiReasoningPayload(rec: Record<string, unknown>): boolean {
    if (typeof rec['encrypted_content'] === 'string' && rec['encrypted_content'].length > 0) {
        return true;
    }
    const summary = rec['summary'];
    if (typeof summary === 'string' && summary.trim().length > 0) {
        return true;
    }
    if (Array.isArray(summary) && summary.length > 0) {
        return true;
    }
    const content = rec['content'];
    if (typeof content === 'string' && content.trim().length > 0) {
        return true;
    }
    if (Array.isArray(content) && content.length > 0) {
        return true;
    }
    return false;
}

/**
 * --- 发送至 OpenAI 协议前剥离跨协议持久化的 thought_signature 字段并过滤空壳 reasoning 节点 ---
 * 仅当 input 数组中实际存在需清理的字段或空壳节点时才拷贝，避免热路径无谓分配。
 * @param body OpenAI Responses 请求体
 * @returns 清理后的请求体
 */
function stripThoughtSignatures(
    body: openai.default.Responses.ResponseCreateParams
): openai.default.Responses.ResponseCreateParams {
    if (!Array.isArray(body.input)) {
        return body;
    }
    let needsClean = false;
    for (const item of body.input) {
        if (!item || typeof item !== 'object') {
            continue;
        }
        const rec = item as unknown as Record<string, unknown>;
        if ('thought_signature' in rec) {
            needsClean = true;
            break;
        }
        if (rec['type'] === 'reasoning' && !hasOpenAiReasoningPayload(rec)) {
            needsClean = true;
            break;
        }
    }
    if (!needsClean) {
        return body;
    }
    const cleaned: openai.default.Responses.ResponseInputItem[] = [];
    for (const item of body.input) {
        if (!item || typeof item !== 'object') {
            cleaned.push(item);
            continue;
        }
        const rec = item as unknown as Record<string, unknown>;
        if ('thought_signature' in rec) {
            const copy = { ...rec };
            delete copy['thought_signature'];
            if (copy['type'] === 'reasoning' && !hasOpenAiReasoningPayload(copy)) {
                continue;
            }
            cleaned.push(copy as unknown as openai.default.Responses.ResponseInputItem);
            continue;
        }
        if (rec['type'] === 'reasoning' && !hasOpenAiReasoningPayload(rec)) {
            continue;
        }
        cleaned.push(item);
    }
    return {
        ...body,
        'input': cleaned,
    };
}
