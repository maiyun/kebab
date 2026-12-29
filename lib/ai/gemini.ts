/**
 * Project: Kebab, User: JianSuoQiYue
 * Date: 2026-12-24 14:35:00
 * Last: 2026-12-24 17:15:00
 */
// --- 系统 ---
import * as crypto from 'node:crypto';
// --- 第三方 ---
import type * as openai from 'openai';
// --- 库和定义 ---
import * as lText from '#kebab/lib/text.js';
import * as lShared from './shared.js';

/** --- Gemini 内容安全/审核拦截原因集合 --- */
const MODERATION_REASONS = new Set([
    'SAFETY',
    'PROHIBITED_CONTENT',
    'RECITATION',
    'BLOCKLIST',
    'SPII',
    'IMAGE_SAFETY',
]);

/** --- Interactions API 支持的 thinking_level 档位 --- */
const VALID_THINKING_LEVELS = new Set(['minimal', 'low', 'medium', 'high', 'xhigh']);

/** --- Google 官方跨模型迁移/无签名工具历史回放哨兵值 --- */
const SKIP_THOUGHT_SIGNATURE_VALIDATOR = 'skip_thought_signature_validator';

/** --- Interactions API usage 结构子集（同时兼容新旧字段名） --- */
interface IGeminiInteractionUsage {
    'prompt_tokens'?: number;
    'total_input_tokens'?: number;
    'candidates_tokens'?: number;
    'total_output_tokens'?: number;
    'cached_tokens'?: number;
    'total_cached_tokens'?: number;
    'thought_tokens'?: number;
    'total_thought_tokens'?: number;
    'total_tokens'?: number;
}

/** --- Interactions API 响应体子集 --- */
interface IGeminiInteraction {
    'id'?: string;
    'model'?: string;
    'status'?: string;
    'steps'?: Array<Record<string, unknown>>;
    'outputs'?: Array<Record<string, unknown>>;
    'usage'?: IGeminiInteractionUsage;
    'error'?: Record<string, unknown>;
}

/**
 * --- 通过 Google Gemini Interactions API（/v1beta/interactions）执行 Responses API 请求 ---
 * 同时支持非流式与 SSE 流式；流式调用在 HTTP 建连失败时直接返回失败结果。
 * @param ctx 协议连接上下文
 * @param body OpenAI Responses API 请求体
 * @returns 成功返回归一化响应对象或流事件迭代器，失败返回结构化错误
 */
export async function callResponse(
    ctx: lShared.IProtocolContext,
    body: openai.default.Responses.ResponseCreateParams
): Promise<lShared.TProtocolResult<
    openai.default.Responses.Response | AsyncIterable<openai.default.Responses.ResponseStreamEvent>
    >> {
    const model = typeof body.model === 'string' ? body.model : '';
    if (!model) {
        return {
            'ok': false,
            'error': 'Missing model',
            'status': 0,
            'requestId': '',
        };
    }
    const isStream = body.stream === true;
    const url = buildInteractionsUrl(ctx.endpoint);
    const payload = buildInteractionRequest(body, model, isStream);
    const headers = lShared.mergeRequestHeaders({
        'content-type': 'application/json',
        'x-goog-api-key': ctx.secretKey,
    }, ctx.requestOptions?.headers);
    const signal = lShared.buildRequestSignal(ctx.timeout, ctx.requestOptions);

    let res: Response;
    try {
        res = await ctx.fetch(url, {
            'method': 'POST',
            'headers': headers,
            'body': lText.stringifyJson(payload),
            ...(signal ? { 'signal': signal } : {}),
        });
    }
    catch (e: unknown) {
        return {
            'ok': false,
            'error': e,
            'status': 0,
            'requestId': '',
        };
    }

    const requestId = lShared.readRequestId(res.headers);
    if (!res.ok) {
        const errBody = await lShared.readErrorBody(res);
        return {
            'ok': false,
            'error': errBody,
            'status': res.status,
            'requestId': requestId,
        };
    }

    if (isStream) {
        if (!res.body) {
            return {
                'ok': false,
                'error': 'Empty streaming response body',
                'status': res.status,
                'requestId': requestId,
            };
        }
        return {
            'ok': true,
            'data': streamInteractionEvents(res.body, model),
        };
    }

    let json: IGeminiInteraction;
    try {
        json = await res.json() as IGeminiInteraction;
    }
    catch (e: unknown) {
        return {
            'ok': false,
            'error': e,
            'status': res.status,
            'requestId': requestId,
        };
    }
    if (json.error || json.status === 'failed') {
        return {
            'ok': false,
            'error': json.error ? json : { 'error': { 'message': 'Gemini interaction failed' } },
            'status': res.status,
            'requestId': requestId,
        };
    }
    return buildNonStreamResult(json, model, requestId);
}

/**
 * --- 拼接 Gemini Interactions API 请求地址 ---
 * 兼容基础域名（如 https://generativelanguage.googleapis.com）、已含 /v1beta 或 /v1 前缀
 * 以及完整的 /interactions 端点地址。
 * @param endpoint 服务商接入点
 * @returns 完整请求地址
 */
function buildInteractionsUrl(endpoint: string): string {
    const base = endpoint.replace(/\/+$/, '');
    if (/\/interactions$/i.test(base)) {
        return base;
    }
    if (/\/v1(?:beta)?$/i.test(base)) {
        return `${base}/interactions`;
    }
    return `${base}/v1beta/interactions`;
}

/**
 * --- 将 OpenAI Responses API 请求体转换为 Gemini Interactions API 请求体 ---
 * @param body OpenAI Responses API 请求体
 * @param model 模型名称
 * @param isStream 是否流式输出
 * @returns Gemini Interactions API 请求体对象
 */
function buildInteractionRequest(
    body: openai.default.Responses.ResponseCreateParams,
    model: string,
    isStream: boolean
): Record<string, unknown> {
    const req: Record<string, unknown> = {
        'model': model.replace(/^models\//, ''),
        'store': body.store === true,
        ...(isStream ? { 'stream': true } : {}),
    };

    if (typeof body.previous_response_id === 'string' && body.previous_response_id) {
        req['previous_interaction_id'] = body.previous_response_id;
    }

    const systemTexts: string[] = [];
    if (typeof body.instructions === 'string' && body.instructions.trim()) {
        systemTexts.push(body.instructions);
    }

    const rawInput = body.input;
    if (typeof rawInput === 'string') {
        req['input'] = rawInput;
    }
    else if (Array.isArray(rawInput)) {
        const steps: Array<Record<string, unknown>> = [];
        const callIdToName = new Map<string, string>();
        // --- 同一助手回复段内按签名去重，遇到 user / function_result 才开启新段 ---
        const emittedThoughtSignatures = new Set<string>();
        let hasThoughtInSegment = false;
        for (const rawItem of rawInput) {
            if (!rawItem || typeof rawItem !== 'object') {
                continue;
            }
            const item = rawItem as unknown as Record<string, unknown>;
            const itemType = typeof item['type'] === 'string' ? item['type'] : '';
            const role = typeof item['role'] === 'string' ? item['role'] : '';

            if (role === 'system' || role === 'developer') {
                const text = extractPlainText(item['content']);
                if (text) {
                    systemTexts.push(text);
                }
                continue;
            }

            if (itemType === 'function_call') {
                const name = typeof item['name'] === 'string' ? item['name'] : '';
                const callId = typeof item['call_id'] === 'string'
                    ? item['call_id']
                    : (typeof item['id'] === 'string' ? item['id'] : '');
                if (callId && name) {
                    callIdToName.set(callId, name);
                }
                const rawSig = typeof item['thought_signature'] === 'string'
                    ? item['thought_signature']
                    : (typeof item['signature'] === 'string' ? item['signature'] : '');
                const geminiSig = isForeignThoughtSignature(rawSig) ? '' : rawSig;
                if (geminiSig && !emittedThoughtSignatures.has(geminiSig)) {
                    // --- Interactions step_list 要求将思考签名作为前置 thought 步骤回传 ---
                    steps.push({
                        'type': 'thought',
                        'signature': geminiSig,
                    });
                    emittedThoughtSignatures.add(geminiSig);
                    hasThoughtInSegment = true;
                }
                else if (!geminiSig && !hasThoughtInSegment) {
                    // --- 跨模型历史缺少 Gemini 签名时使用官方哨兵值跳过校验（同段仅首条附带） ---
                    steps.push({
                        'type': 'thought',
                        'signature': SKIP_THOUGHT_SIGNATURE_VALIDATOR,
                    });
                    hasThoughtInSegment = true;
                }
                steps.push({
                    'type': 'function_call',
                    ...(callId ? { 'id': callId } : {}),
                    'name': name,
                    'arguments': lShared.parseJsonObject(item['arguments']),
                });
                continue;
            }

            if (itemType === 'function_call_output') {
                emittedThoughtSignatures.clear();
                hasThoughtInSegment = false;
                const callId = typeof item['call_id'] === 'string' ? item['call_id'] : '';
                const name = (callId ? callIdToName.get(callId) : undefined) ??
                    (typeof item['name'] === 'string' ? item['name'] : '') ??
                    'unknown';
                const outputStr = typeof item['output'] === 'string'
                    ? item['output']
                    : lText.stringifyJson(item['output'] ?? '');
                steps.push({
                    'type': 'function_result',
                    'call_id': callId,
                    'name': name,
                    'result': [{ 'type': 'text', 'text': outputStr }],
                });
                continue;
            }

            if (itemType === 'reasoning') {
                const rawSig = typeof item['thought_signature'] === 'string'
                    ? item['thought_signature']
                    : (typeof item['signature'] === 'string' ? item['signature'] : '');
                const geminiSig = isForeignThoughtSignature(rawSig) ? '' : rawSig;
                if (geminiSig && !emittedThoughtSignatures.has(geminiSig)) {
                    steps.push({
                        'type': 'thought',
                        'signature': geminiSig,
                    });
                    emittedThoughtSignatures.add(geminiSig);
                    hasThoughtInSegment = true;
                }
                continue;
            }

            if (role === 'assistant') {
                const blocks = convertContentToInteractionBlocks(item['content']);
                if (blocks.length > 0) {
                    steps.push({
                        'type': 'model_output',
                        'content': blocks,
                    });
                }
                continue;
            }

            if (role === 'user' || itemType === 'message') {
                emittedThoughtSignatures.clear();
                hasThoughtInSegment = false;
                const blocks = convertContentToInteractionBlocks(item['content']);
                if (blocks.length > 0) {
                    steps.push({
                        'type': 'user_input',
                        'content': blocks,
                    });
                }
            }
        }
        req['input'] = steps;
    }

    if (systemTexts.length > 0) {
        req['system_instruction'] = systemTexts.join('\n\n');
    }

    const tools = convertToolsToInteraction(body.tools);
    if (tools.length > 0) {
        req['tools'] = tools;
    }

    const genConfig = buildGenerationConfig(body);
    if (Object.keys(genConfig).length > 0) {
        req['generation_config'] = genConfig;
    }

    return req;
}

/**
 * --- 从消息 content 提取纯文本（用于系统提示拼接） ---
 * @param content 字符串或内容块数组
 * @returns 拼接后的文本
 */
function extractPlainText(content: unknown): string {
    if (typeof content === 'string') {
        return content;
    }
    if (!Array.isArray(content)) {
        return '';
    }
    const texts: string[] = [];
    for (const part of content) {
        if (!part || typeof part !== 'object') {
            continue;
        }
        const rec = part as Record<string, unknown>;
        if (typeof rec['text'] === 'string' && rec['text']) {
            texts.push(rec['text']);
        }
    }
    return texts.join('\n');
}

/**
 * --- 将 Responses 消息内容转换为 Interactions 内容块列表 ---
 * @param content 字符串或 Responses 内容块数组
 * @returns Interactions 内容块数组
 */
function convertContentToInteractionBlocks(content: unknown): Array<Record<string, unknown>> {
    if (typeof content === 'string') {
        return content ? [{ 'type': 'text', 'text': content }] : [];
    }
    if (!Array.isArray(content)) {
        return [];
    }
    const blocks: Array<Record<string, unknown>> = [];
    for (const rawPart of content) {
        if (!rawPart || typeof rawPart !== 'object') {
            continue;
        }
        const part = rawPart as Record<string, unknown>;
        const type = typeof part['type'] === 'string' ? part['type'] : '';
        if (type === 'input_text' || type === 'output_text' || type === 'text') {
            if (typeof part['text'] === 'string' && part['text']) {
                blocks.push({ 'type': 'text', 'text': part['text'] });
            }
            continue;
        }
        if (type === 'input_image') {
            const imageUrl = typeof part['image_url'] === 'string' ? part['image_url'] : '';
            if (!imageUrl) {
                continue;
            }
            const parsed = lShared.parseBase64DataUrl(imageUrl);
            if (parsed) {
                blocks.push({
                    'type': 'image',
                    'mime_type': parsed.mimeType,
                    'data': parsed.data,
                });
            }
            else {
                blocks.push({
                    'type': 'image',
                    'uri': imageUrl,
                    'mime_type': lShared.guessImageMimeType(imageUrl),
                });
            }
        }
    }
    return blocks;
}

/**
 * --- 转换 Responses tools 定义为 Interactions tools 数组 ---
 * @param tools OpenAI Responses tools 列表
 * @returns Interactions tools 数组
 */
function convertToolsToInteraction(
    tools: openai.default.Responses.ResponseCreateParams['tools']
): Array<Record<string, unknown>> {
    if (!Array.isArray(tools) || tools.length === 0) {
        return [];
    }
    const result: Array<Record<string, unknown>> = [];
    let hasWebSearch = false;
    for (const rawTool of tools) {
        if (!rawTool || typeof rawTool !== 'object') {
            continue;
        }
        const tool = rawTool as unknown as Record<string, unknown>;
        const type = typeof tool['type'] === 'string' ? tool['type'] : '';
        if (type === 'function') {
            const item: Record<string, unknown> = {
                'type': 'function',
                'name': typeof tool['name'] === 'string' ? tool['name'] : '',
            };
            if (typeof tool['description'] === 'string' && tool['description']) {
                item['description'] = tool['description'];
            }
            if (tool['parameters'] && typeof tool['parameters'] === 'object') {
                item['parameters'] = sanitizeGeminiSchema(tool['parameters']);
            }
            result.push(item);
        }
        else if (type === 'web_search' || type.startsWith('web_search_preview')) {
            hasWebSearch = true;
        }
    }
    if (hasWebSearch) {
        result.push({ 'type': 'google_search' });
    }
    return result;
}

/**
 * --- 清洗 JSON Schema 中 Gemini 不支持的扩展字段 ---
 * @param schema 原始 JSON Schema 节点
 * @returns 兼容 Gemini Schema 子集的对象
 */
function sanitizeGeminiSchema(schema: unknown): unknown {
    if (Array.isArray(schema)) {
        return schema.map(item => sanitizeGeminiSchema(item));
    }
    if (!schema || typeof schema !== 'object') {
        return schema;
    }
    const src = schema as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key in src) {
        if (key === '$schema' || key === 'additionalProperties' || key === 'strict') {
            continue;
        }
        const value = src[key];
        if (key === 'const') {
            out['enum'] = [value];
            continue;
        }
        if (key === 'type' && Array.isArray(value)) {
            const nonNull = value.filter(v => v !== 'null');
            out['type'] = nonNull[0] ?? 'string';
            if (value.includes('null')) {
                out['nullable'] = true;
            }
            continue;
        }
        out[key] = sanitizeGeminiSchema(value);
    }
    return out;
}

/**
 * --- 构造 Interactions API generation_config（温度、最大输出与思考档位） ---
 * @param body OpenAI Responses 请求体
 * @returns Interactions generation_config 对象
 */
function buildGenerationConfig(body: openai.default.Responses.ResponseCreateParams): Record<string, unknown> {
    const cfg: Record<string, unknown> = {};
    if (typeof body.temperature === 'number') {
        cfg['temperature'] = body.temperature;
    }
    if (typeof body.top_p === 'number') {
        cfg['top_p'] = body.top_p;
    }
    if (typeof body.max_output_tokens === 'number' && body.max_output_tokens > 0) {
        cfg['max_output_tokens'] = body.max_output_tokens;
    }
    if (body.reasoning && typeof body.reasoning === 'object') {
        const effort = typeof body.reasoning.effort === 'string' ? body.reasoning.effort : '';
        if (VALID_THINKING_LEVELS.has(effort)) {
            cfg['thinking_level'] = effort;
            cfg['thinking_summaries'] = 'auto';
        }
        else if (effort !== 'none') {
            cfg['thinking_summaries'] = 'auto';
        }
    }
    return cfg;
}

/**
 * --- 将 Interactions API usage 映射为 OpenAI Responses usage 结构 ---
 * @param usage Interactions API usage 对象
 * @returns 归一化 usage 对象，缺失时返回 undefined
 */
function mapInteractionUsage(usage?: IGeminiInteractionUsage): {
    'input_tokens': number;
    'output_tokens': number;
    'total_tokens': number;
    'input_tokens_details': { 'cached_tokens': number; };
    'output_tokens_details': { 'reasoning_tokens': number; };
} | undefined {
    if (!usage) {
        return undefined;
    }
    const inputTokens = usage.prompt_tokens ?? usage.total_input_tokens ?? 0;
    const cachedTokens = usage.cached_tokens ?? usage.total_cached_tokens ?? 0;
    const reasoningTokens = usage.thought_tokens ?? usage.total_thought_tokens ?? 0;
    const rawOutput = usage.candidates_tokens ?? usage.total_output_tokens ?? 0;
    const outputTokens = usage.total_tokens !== undefined && rawOutput + inputTokens < usage.total_tokens
        ? rawOutput + reasoningTokens
        : rawOutput;
    const totalTokens = usage.total_tokens ?? (inputTokens + outputTokens);
    return {
        'input_tokens': inputTokens,
        'output_tokens': outputTokens,
        'total_tokens': totalTokens,
        'input_tokens_details': { 'cached_tokens': cachedTokens },
        'output_tokens_details': { 'reasoning_tokens': reasoningTokens },
    };
}

/**
 * --- 从 thought 步骤或内容块中提取思考文本 ---
 * @param item 步骤或内容块对象
 * @returns 提取的思考摘要文本
 */
function extractThoughtText(item: Record<string, unknown>): string {
    const summary = item['summary'];
    if (Array.isArray(summary)) {
        const parts: string[] = [];
        for (const s of summary) {
            if (s && typeof s === 'object' && typeof (s as Record<string, unknown>)['text'] === 'string') {
                parts.push((s as Record<string, unknown>)['text'] as string);
            }
        }
        if (parts.length > 0) {
            return parts.join('');
        }
    }
    if (typeof item['thought'] === 'string') {
        return item['thought'];
    }
    if (typeof item['text'] === 'string') {
        return item['text'];
    }
    return '';
}

/**
 * --- 判断签名是否属于其他协议（如 Anthropic 编码信封），避免跨厂商误发 ---
 * @param sig 签名字符串
 * @returns 属于外部协议返回 true
 */
function isForeignThoughtSignature(sig: string): boolean {
    if (!sig.startsWith('{')) {
        return false;
    }
    const parsed = lText.parseJson<Record<string, unknown>>(sig);
    if (!parsed || typeof parsed !== 'object') {
        return false;
    }
    return parsed['kebab_anthropic_thinking'] === 1;
}

/**
 * --- 从节点中提取思考签名（兼容 signature / thought_signature / thoughtSignature） ---
 * @param node 步骤或内容块对象
 * @returns 思考签名字符串，不存在时返回空串
 */
function extractThoughtSignature(node: Record<string, unknown>): string {
    if (typeof node['signature'] === 'string' && node['signature']) {
        return node['signature'];
    }
    if (typeof node['thought_signature'] === 'string' && node['thought_signature']) {
        return node['thought_signature'];
    }
    if (typeof node['thoughtSignature'] === 'string' && node['thoughtSignature']) {
        return node['thoughtSignature'];
    }
    return '';
}

/**
 * --- 从单个 function_call 节点构造归一化 Responses function_call 项 ---
 * @param item Interactions API 中的 function_call 节点
 * @param fallbackSignature 前置 thought 步骤附带的思考签名
 * @returns Responses function_call 输出项
 */
function buildFunctionCallItem(
    item: Record<string, unknown>,
    fallbackSignature = ''
): Record<string, unknown> {
    const rawId = typeof item['id'] === 'string' && item['id'] ? item['id'] : '';
    const callId = rawId || `call_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const argsObj = item['arguments'] ?? item['args'] ?? {};
    const argsStr = typeof argsObj === 'string' ? argsObj : lText.stringifyJson(argsObj);
    const fnItem: Record<string, unknown> = {
        'id': callId,
        'type': 'function_call',
        'call_id': callId,
        'name': typeof item['name'] === 'string' ? item['name'] : '',
        'arguments': argsStr,
        'status': 'completed',
    };
    const sig = extractThoughtSignature(item) || fallbackSignature;
    if (sig) {
        fnItem['thought_signature'] = sig;
    }
    return fnItem;
}

/**
 * --- 遍历并归集 Interactions 响应中的 steps / outputs 项 ---
 * 自动捕获 thought 步骤上的 signature，并透传到紧随其后的首个 function_call 项以便无状态多轮回放。
 * @param items steps 或 outputs 数组
 * @returns 提取后的正文、思考文本、思考签名与工具/图像输出项
 */
function collectInteractionOutputs(items: Array<Record<string, unknown>>): {
    'outputText': string;
    'reasoningText': string;
    'thoughtSignature': string;
    'extraItems': Array<Record<string, unknown>>;
} {
    let outputText = '';
    let reasoningText = '';
    let lastThoughtSignature = '';
    let pendingThoughtSignature = '';
    const extraItems: Array<Record<string, unknown>> = [];

    const visit = (node: Record<string, unknown>): void => {
        const type = typeof node['type'] === 'string' ? node['type'] : '';
        if (type === 'thought') {
            reasoningText += extractThoughtText(node);
            const sig = extractThoughtSignature(node);
            if (sig) {
                lastThoughtSignature = sig;
                pendingThoughtSignature = sig;
            }
            return;
        }
        if (type === 'text') {
            if (typeof node['text'] === 'string') {
                outputText += node['text'];
            }
            return;
        }
        if (type === 'function_call') {
            const fnItem = buildFunctionCallItem(node, pendingThoughtSignature);
            pendingThoughtSignature = '';
            extraItems.push(fnItem);
            return;
        }
        if (type === 'image' && typeof node['data'] === 'string' && node['data']) {
            extraItems.push({
                'id': `img_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
                'type': 'image_generation_call',
                'status': 'completed',
                'result': node['data'],
                ...(typeof node['mime_type'] === 'string' ? { 'mime_type': node['mime_type'] } : {}),
            });
            return;
        }
        if (type === 'model_output' || type === 'tool_call') {
            const content = node['content'];
            if (Array.isArray(content)) {
                for (const child of content) {
                    if (child && typeof child === 'object') {
                        visit(child as Record<string, unknown>);
                    }
                }
            }
        }
    };

    for (const item of items) {
        visit(item);
    }
    return {
        'outputText': outputText,
        'reasoningText': reasoningText,
        'thoughtSignature': lastThoughtSignature,
        'extraItems': extraItems,
    };
}

/**
 * --- 将非流式 Interactions API 响应转换为归一化 Responses 对象 ---
 * @param json Interactions API 响应体
 * @param model 请求模型名
 * @param requestId 追踪 ID
 * @returns 协议结果
 */
function buildNonStreamResult(
    json: IGeminiInteraction,
    model: string,
    requestId: string
): lShared.TProtocolResult<openai.default.Responses.Response> {
    const rawItems = Array.isArray(json.steps) ? json.steps : (Array.isArray(json.outputs) ? json.outputs : []);
    const { outputText, reasoningText, thoughtSignature, extraItems } = collectInteractionOutputs(rawItems);

    const statusUpper = typeof json.status === 'string' ? json.status.toUpperCase() : '';
    if (MODERATION_REASONS.has(statusUpper) && !outputText && extraItems.length === 0) {
        return {
            'ok': false,
            'error': {
                'error': {
                    'code': statusUpper,
                    'type': 'content_policy_violation',
                    'message': `Response blocked by Gemini (${statusUpper})`,
                },
            },
            'status': 400,
            'requestId': requestId,
        };
    }

    const output: Array<Record<string, unknown>> = [];
    if (reasoningText || thoughtSignature) {
        output.push({
            'id': `rs_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
            'type': 'reasoning',
            'summary': reasoningText ? [{ 'type': 'summary_text', 'text': reasoningText }] : [],
            ...(thoughtSignature ? { 'thought_signature': thoughtSignature } : {}),
        });
    }
    if (outputText) {
        output.push({
            'id': `msg_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
            'type': 'message',
            'role': 'assistant',
            'status': 'completed',
            'content': [{ 'type': 'output_text', 'text': outputText, 'annotations': [] }],
        });
    }
    output.push(...extraItems);

    const isIncomplete = json.status === 'incomplete';
    const responseObj = lShared.buildResponseObject({
        'id': json.id?.length ? json.id : `resp_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
        'model': json.model?.length ? json.model : model,
        'status': isIncomplete ? 'incomplete' : 'completed',
        'output': output,
        'outputText': outputText,
        'usage': mapInteractionUsage(json.usage),
        ...(isIncomplete ? { 'incompleteReason': 'max_output_tokens' } : {}),
    });
    return {
        'ok': true,
        'data': responseObj,
    };
}

/**
 * --- 将 Interactions API SSE 响应流实时转译为 OpenAI Responses 流事件 ---
 * 同时兼容新版事件名（interaction.created / step.delta / interaction.completed）与过渡期事件名。
 * @param body Fetch 响应流
 * @param model 请求模型名
 * @returns OpenAI ResponseStreamEvent 异步迭代器
 */
async function* streamInteractionEvents(
    body: ReadableStream<Uint8Array>,
    model: string
): AsyncGenerator<openai.default.Responses.ResponseStreamEvent> {
    let responseId = `resp_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    let responseModel = model;
    let createdEmitted = false;
    let outputText = '';
    let reasoningText = '';
    let lastThoughtSignature = '';
    let pendingThoughtSignature = '';
    let finalStatus = 'completed';
    let usage: IGeminiInteractionUsage | undefined;
    let nextOutputIndex = 0;
    const extraItems: Array<Record<string, unknown>> = [];

    const emitCreated = (): openai.default.Responses.ResponseStreamEvent => {
        createdEmitted = true;
        return {
            'type': 'response.created',
            'response': lShared.buildResponseObject({
                'id': responseId,
                'model': responseModel,
                'status': 'in_progress',
                'output': [],
                'outputText': '',
            }),
        } as unknown as openai.default.Responses.ResponseStreamEvent;
    };

    for await (const frame of lShared.readSseEvents(body)) {
        if (!frame.data || frame.data === '[DONE]') {
            continue;
        }
        const ev = lText.parseJson<Record<string, unknown>>(frame.data);
        if (!ev || typeof ev !== 'object') {
            continue;
        }
        const evType = typeof ev['event_type'] === 'string'
            ? ev['event_type']
            : (typeof ev['type'] === 'string' ? ev['type'] : frame.event);

        if (evType === 'error' || evType === 'interaction.failed') {
            const errObj = (ev['error'] as Record<string, unknown> | undefined) ?? ev;
            const errCode = errObj['code'] ?? errObj['status'];
            const errMsg = errObj['message'];
            yield {
                'type': 'error',
                'error': {
                    'code': typeof errCode === 'string' || typeof errCode === 'number' ? String(errCode) : '',
                    'message': typeof errMsg === 'string' && errMsg ? errMsg : 'Gemini interaction stream error',
                },
            } as unknown as openai.default.Responses.ResponseStreamEvent;
            return;
        }

        if (evType === 'interaction.created' || evType === 'interaction.start') {
            const inter: IGeminiInteraction = (ev['interaction'] as IGeminiInteraction | undefined) ?? ev;
            if (inter.id) {
                responseId = inter.id;
            }
            if (inter.model) {
                responseModel = inter.model;
            }
            if (!createdEmitted) {
                yield emitCreated();
            }
            continue;
        }

        if (evType === 'step.start' || evType === 'step.stop' || evType === 'content.start' || evType === 'content.stop') {
            const stepNode = (ev['step'] ?? ev['content']) as Record<string, unknown> | undefined;
            if (stepNode && typeof stepNode === 'object') {
                const sig = extractThoughtSignature(stepNode);
                if (sig) {
                    lastThoughtSignature = sig;
                    pendingThoughtSignature = sig;
                }
            }
            continue;
        }

        if (evType === 'step.delta' || evType === 'content.delta') {
            if (!createdEmitted) {
                yield emitCreated();
            }
            const delta = ev['delta'] as Record<string, unknown> | undefined;
            if (!delta || typeof delta !== 'object') {
                continue;
            }
            const deltaType = typeof delta['type'] === 'string' ? delta['type'] : '';
            if (deltaType === 'thought' || deltaType === 'thought_summary' || deltaType === 'thought_signature') {
                const sig = extractThoughtSignature(delta);
                if (sig) {
                    lastThoughtSignature = sig;
                    pendingThoughtSignature = sig;
                }
                const text = extractThoughtText(delta);
                if (text) {
                    reasoningText += text;
                    yield {
                        'type': 'response.reasoning_summary_text.delta',
                        'delta': text,
                    } as unknown as openai.default.Responses.ResponseStreamEvent;
                }
            }
            else if (deltaType === 'text') {
                const text = typeof delta['text'] === 'string' ? delta['text'] : '';
                if (text) {
                    outputText += text;
                    yield {
                        'type': 'response.output_text.delta',
                        'delta': text,
                    } as unknown as openai.default.Responses.ResponseStreamEvent;
                }
            }
            else if (deltaType === 'function_call') {
                const fnItem = buildFunctionCallItem(delta, pendingThoughtSignature);
                pendingThoughtSignature = '';
                const outputIndex = nextOutputIndex++;
                extraItems.push(fnItem);
                yield {
                    'type': 'response.output_item.added',
                    'output_index': outputIndex,
                    'item': { ...fnItem, 'arguments': '' },
                } as unknown as openai.default.Responses.ResponseStreamEvent;
                yield {
                    'type': 'response.function_call_arguments.done',
                    'output_index': outputIndex,
                    'item_id': fnItem['id'],
                    'name': fnItem['name'],
                    'arguments': fnItem['arguments'],
                } as unknown as openai.default.Responses.ResponseStreamEvent;
                yield {
                    'type': 'response.output_item.done',
                    'output_index': outputIndex,
                    'item': fnItem,
                } as unknown as openai.default.Responses.ResponseStreamEvent;
            }
            else if (deltaType === 'image' && typeof delta['data'] === 'string' && delta['data']) {
                const outputIndex = nextOutputIndex++;
                const imgItem: Record<string, unknown> = {
                    'id': `img_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
                    'type': 'image_generation_call',
                    'status': 'completed',
                    'result': delta['data'],
                    ...(typeof delta['mime_type'] === 'string' ? { 'mime_type': delta['mime_type'] } : {}),
                };
                extraItems.push(imgItem);
                yield {
                    'type': 'response.output_item.done',
                    'output_index': outputIndex,
                    'item': imgItem,
                } as unknown as openai.default.Responses.ResponseStreamEvent;
            }
            continue;
        }

        if (evType === 'interaction.completed' || evType === 'interaction.complete') {
            const inter: IGeminiInteraction = (ev['interaction'] as IGeminiInteraction | undefined) ?? ev;
            if (inter.id) {
                responseId = inter.id;
            }
            if (inter.model) {
                responseModel = inter.model;
            }
            if (inter.status) {
                finalStatus = inter.status;
            }
            if (inter.usage) {
                usage = inter.usage;
            }
            // --- 若流式增量未逐条吐出工具调用或正文，从终态 steps/outputs 兜底补齐 ---
            const rawItems = Array.isArray(inter.steps)
                ? inter.steps
                : (Array.isArray(inter.outputs) ? inter.outputs : []);
            if (rawItems.length > 0) {
                const collected = collectInteractionOutputs(rawItems);
                if (!lastThoughtSignature && collected.thoughtSignature) {
                    lastThoughtSignature = collected.thoughtSignature;
                }
                if (!outputText && extraItems.length === 0) {
                    outputText = collected.outputText;
                    if (!reasoningText) {
                        reasoningText = collected.reasoningText;
                    }
                    extraItems.push(...collected.extraItems);
                }
                else if (collected.thoughtSignature) {
                    // --- 流式 delta 未带签名但终态 steps 补回时，回填到首个未带签名的 function_call ---
                    const firstCall = extraItems.find(it => it['type'] === 'function_call' && !it['thought_signature']);
                    if (firstCall) {
                        firstCall['thought_signature'] = collected.thoughtSignature;
                    }
                }
            }
        }
    }

    if (!createdEmitted) {
        yield emitCreated();
    }

    const output: Array<Record<string, unknown>> = [];
    if (reasoningText || lastThoughtSignature) {
        output.push({
            'id': `rs_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
            'type': 'reasoning',
            'summary': reasoningText ? [{ 'type': 'summary_text', 'text': reasoningText }] : [],
            ...(lastThoughtSignature ? { 'thought_signature': lastThoughtSignature } : {}),
        });
    }
    if (outputText) {
        output.push({
            'id': `msg_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
            'type': 'message',
            'role': 'assistant',
            'status': 'completed',
            'content': [{ 'type': 'output_text', 'text': outputText, 'annotations': [] }],
        });
    }
    output.push(...extraItems);

    const isIncomplete = finalStatus === 'incomplete';
    const finalResp = lShared.buildResponseObject({
        'id': responseId,
        'model': responseModel,
        'status': isIncomplete ? 'incomplete' : 'completed',
        'output': output,
        'outputText': outputText,
        'usage': mapInteractionUsage(usage),
        ...(isIncomplete ? { 'incompleteReason': 'max_output_tokens' } : {}),
    });
    yield {
        'type': isIncomplete ? 'response.incomplete' : 'response.completed',
        'response': finalResp,
    } as unknown as openai.default.Responses.ResponseStreamEvent;
}
