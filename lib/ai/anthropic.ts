/**
 * Project: Kebab, User: JianSuoQiYue
 * Date: 2026-12-24 14:40:00
 * Last: 2026-12-24 17:48:00
 */
// --- 系统 ---
import * as crypto from 'node:crypto';
// --- 第三方 ---
import type * as openai from 'openai';
// --- 库和定义 ---
import * as lText from '#kebab/lib/text.js';
import * as lShared from './shared.js';

/** --- Anthropic 默认 API 版本头（兼容直连与 OfoxAI 等原生协议网关） --- */
const ANTHROPIC_VERSION = '2023-06-01';

/** --- 未传入 max_output_tokens 时的默认上限（Anthropic Messages 必填） --- */
const DEFAULT_MAX_TOKENS = 8192;

/** --- OpenAI reasoning.effort 到 Anthropic output_config.effort 的映射表 --- */
const EFFORT_MAP: Record<string, string> = {
    'minimal': 'low',
    'low': 'low',
    'medium': 'medium',
    'high': 'high',
    'xhigh': 'xhigh',
    'max': 'max',
};

/** --- Anthropic Messages 内容块子集 --- */
interface IAnthropicContentBlock {
    'type'?: string;
    'text'?: string;
    'thinking'?: string;
    'signature'?: string;
    'data'?: string;
    'id'?: string;
    'name'?: string;
    'input'?: Record<string, unknown>;
}

/** --- Anthropic Messages usage 子集 --- */
interface IAnthropicUsage {
    'input_tokens'?: number;
    'output_tokens'?: number;
    'cache_read_input_tokens'?: number;
    'cache_creation_input_tokens'?: number;
    'output_tokens_details'?: {
        'thinking_tokens'?: number;
    };
}

/** --- Anthropic 非流式 Messages 响应体子集 --- */
interface IAnthropicMessageResponse {
    'id'?: string;
    'type'?: string;
    'model'?: string;
    'content'?: IAnthropicContentBlock[];
    'stop_reason'?: string | null;
    'usage'?: IAnthropicUsage;
    'error'?: {
        'type'?: string;
        'message'?: string;
    };
}

/** --- 供无状态多轮工具调用原样回放的 thinking / redacted_thinking 块 --- */
interface IThinkingReplayBlock {
    'type': 'thinking' | 'redacted_thinking';
    'thinking'?: string;
    'signature'?: string;
    'data'?: string;
}

/** --- 流式内容块跟踪状态 --- */
interface IStreamBlockState {
    'type': 'text' | 'thinking' | 'redacted_thinking' | 'tool_use' | 'other';
    'outputIndex': number;
    'id': string;
    'name': string;
    'arguments': string;
    'thinking': string;
    'signature': string;
    'data': string;
}

/**
 * --- 通过 Anthropic Messages 原生 REST 协议（/v1/messages）执行 Responses API 请求 ---
 * 启用最新 Adaptive Thinking（thinking.type = 'adaptive' + output_config.effort），
 * 并自动捕获与原样回放多轮工具调用所需的 thinking / redacted_thinking 签名块。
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
    const url = buildAnthropicUrl(ctx.endpoint);
    const payload = buildAnthropicRequest(body, isStream);
    const headers = lShared.mergeRequestHeaders({
        'content-type': 'application/json',
        'x-api-key': ctx.secretKey,
        'anthropic-version': ANTHROPIC_VERSION,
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
            'data': streamAnthropicEvents(res.body, model),
        };
    }

    let json: IAnthropicMessageResponse;
    try {
        json = await res.json() as IAnthropicMessageResponse;
    }
    catch (e: unknown) {
        return {
            'ok': false,
            'error': e,
            'status': res.status,
            'requestId': requestId,
        };
    }
    if (json.type === 'error' || json.error) {
        return {
            'ok': false,
            'error': json,
            'status': res.status,
            'requestId': requestId,
        };
    }
    return {
        'ok': true,
        'data': buildNonStreamResponse(json, model),
    };
}

/**
 * --- 拼接 Anthropic Messages 请求地址 ---
 * 兼容基础地址（如 https://api.anthropic.com、https://api.ofox.ai/anthropic）、
 * 已含 /v1 前缀或完整 /v1/messages 地址。
 * @param endpoint 服务商接入点
 * @returns 完整请求地址
 */
function buildAnthropicUrl(endpoint: string): string {
    const base = endpoint.replace(/\/+$/, '');
    if (/\/v1\/messages$/i.test(base)) {
        return base;
    }
    if (/\/v1$/i.test(base)) {
        return `${base}/messages`;
    }
    return `${base}/v1/messages`;
}

/**
 * --- 将 OpenAI Responses API 请求体转换为 Anthropic Messages 请求体 ---
 * @param body OpenAI Responses API 请求体
 * @param isStream 是否流式输出
 * @returns Anthropic Messages 请求体对象
 */
function buildAnthropicRequest(
    body: openai.default.Responses.ResponseCreateParams,
    isStream: boolean
): Record<string, unknown> {
    const systemTexts: string[] = [];
    if (typeof body.instructions === 'string' && body.instructions.trim()) {
        systemTexts.push(body.instructions);
    }

    const messages: Array<{ 'role': 'user' | 'assistant'; 'content': Array<Record<string, unknown>>; }> = [];
    const emittedSignatures = new Set<string>();
    const appendMessage = (role: 'user' | 'assistant', blocks: Array<Record<string, unknown>>): void => {
        if (blocks.length === 0) {
            return;
        }
        const prev = messages[messages.length - 1];
        if (prev?.role === role) {
            prev.content.push(...blocks);
        }
        else {
            if (role === 'user') {
                emittedSignatures.clear();
            }
            messages.push({ 'role': role, 'content': blocks });
        }
    };

    const appendThinkingBlocks = (blocks: IThinkingReplayBlock[]): void => {
        const toPush: Array<Record<string, unknown>> = [];
        for (const blk of blocks) {
            const key = blk.type === 'redacted_thinking'
                ? `redacted:${blk.data ?? ''}`
                : `sig:${blk.signature ?? ''}`;
            if (key === 'sig:' || key === 'redacted:' || emittedSignatures.has(key)) {
                continue;
            }
            emittedSignatures.add(key);
            if (blk.type === 'redacted_thinking') {
                toPush.push({
                    'type': 'redacted_thinking',
                    'data': blk.data ?? '',
                });
            }
            else {
                toPush.push({
                    'type': 'thinking',
                    'thinking': blk.thinking ?? '',
                    'signature': blk.signature ?? '',
                });
            }
        }
        if (toPush.length > 0) {
            appendMessage('assistant', toPush);
        }
    };

    const rawInput = body.input;
    if (typeof rawInput === 'string') {
        appendMessage('user', [{ 'type': 'text', 'text': rawInput }]);
    }
    else if (Array.isArray(rawInput)) {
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

            if (itemType === 'reasoning') {
                const sigField = typeof item['thought_signature'] === 'string'
                    ? item['thought_signature']
                    : (typeof item['signature'] === 'string' ? item['signature'] : '');
                const blocks = decodeThinkingReplay(sigField, extractReasoningSummary(item['summary']));
                if (blocks.length > 0) {
                    appendThinkingBlocks(blocks);
                }
                continue;
            }

            if (itemType === 'function_call') {
                const sigField = typeof item['thought_signature'] === 'string'
                    ? item['thought_signature']
                    : (typeof item['signature'] === 'string' ? item['signature'] : '');
                if (sigField) {
                    // --- Anthropic 启用思考时要求 tool_use 前必须原样回放带签名的 thinking 块 ---
                    appendThinkingBlocks(decodeThinkingReplay(sigField, ''));
                }
                const callId = typeof item['call_id'] === 'string'
                    ? item['call_id']
                    : (typeof item['id'] === 'string' ? item['id'] : `toolu_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`);
                appendMessage('assistant', [{
                    'type': 'tool_use',
                    'id': callId,
                    'name': typeof item['name'] === 'string' ? item['name'] : '',
                    'input': lShared.parseJsonObject(item['arguments']),
                }]);
                continue;
            }

            if (itemType === 'function_call_output') {
                const callId = typeof item['call_id'] === 'string' ? item['call_id'] : '';
                const outputStr = typeof item['output'] === 'string'
                    ? item['output']
                    : lText.stringifyJson(item['output'] ?? '');
                appendMessage('user', [{
                    'type': 'tool_result',
                    'tool_use_id': callId,
                    'content': outputStr,
                }]);
                continue;
            }

            if (role === 'assistant') {
                appendMessage('assistant', convertContentToAnthropicBlocks(item['content']));
                continue;
            }

            if (role === 'user' || itemType === 'message') {
                appendMessage('user', convertContentToAnthropicBlocks(item['content']));
            }
        }
    }

    let thinkingEnabled = false;
    let effortLevel = '';
    if (body.reasoning && typeof body.reasoning === 'object') {
        const effort = typeof body.reasoning.effort === 'string' ? body.reasoning.effort : '';
        if (effort !== 'none') {
            thinkingEnabled = true;
            if (effort && Object.hasOwn(EFFORT_MAP, effort)) {
                effortLevel = EFFORT_MAP[effort];
            }
        }
    }

    const maxTokens = typeof body.max_output_tokens === 'number' && body.max_output_tokens > 0
        ? body.max_output_tokens
        : DEFAULT_MAX_TOKENS;

    const req: Record<string, unknown> = {
        'model': body.model,
        'max_tokens': maxTokens,
        'messages': messages,
        ...(isStream ? { 'stream': true } : {}),
    };

    if (systemTexts.length > 0) {
        req['system'] = systemTexts.join('\n\n');
    }

    if (thinkingEnabled) {
        // --- 最新 Claude 4.7/5.x 采用 Adaptive Thinking，不再使用已废弃的 budget_tokens ---
        req['thinking'] = {
            'type': 'adaptive',
            'display': 'summarized',
        };
        if (effortLevel) {
            req['output_config'] = {
                'effort': effortLevel,
            };
        }
    }
    else {
        if (typeof body.temperature === 'number') {
            req['temperature'] = body.temperature;
        }
        if (typeof body.top_p === 'number') {
            req['top_p'] = body.top_p;
        }
    }

    const tools = convertToolsToAnthropic(body.tools);
    if (tools.length > 0) {
        req['tools'] = tools;
        const toolChoice = convertToolChoiceToAnthropic(body.tool_choice, thinkingEnabled);
        if (toolChoice) {
            req['tool_choice'] = toolChoice;
        }
    }

    return req;
}

/**
 * --- 将思考块列表编码为不透明字符串，便于经 function_call.thought_signature 无损透传 ---
 * @param blocks 待回放的 thinking / redacted_thinking 块列表
 * @returns 编码后的不透明签名串，无有效块时返回空串
 */
function encodeThinkingReplay(blocks: IThinkingReplayBlock[]): string {
    if (blocks.length === 0) {
        return '';
    }
    return lText.stringifyJson({
        'kebab_anthropic_thinking': 1,
        'blocks': blocks,
    });
}

/**
 * --- 将 thought_signature 还原为 Anthropic 可回放的 thinking / redacted_thinking 块列表 ---
 * @param raw 签名字段原始字符串（支持本模块编码的 JSON 或裸签名串）
 * @param fallbackThinking 裸签名串场景下来自 reasoning.summary 的思考正文
 * @returns 可回放的思考块数组
 */
function decodeThinkingReplay(raw: string, fallbackThinking: string): IThinkingReplayBlock[] {
    if (!raw) {
        return [];
    }
    if (raw.startsWith('{')) {
        const parsed = lText.parseJson<Record<string, unknown>>(raw);
        if (parsed && parsed['kebab_anthropic_thinking'] === 1 && Array.isArray(parsed['blocks'])) {
            const out: IThinkingReplayBlock[] = [];
            for (const entry of parsed['blocks']) {
                if (!entry || typeof entry !== 'object') {
                    continue;
                }
                const rec = entry as Record<string, unknown>;
                if (rec['type'] === 'redacted_thinking' && typeof rec['data'] === 'string' && rec['data']) {
                    out.push({ 'type': 'redacted_thinking', 'data': rec['data'] });
                }
                else if (rec['type'] === 'thinking' && typeof rec['signature'] === 'string' && rec['signature']) {
                    out.push({
                        'type': 'thinking',
                        'thinking': typeof rec['thinking'] === 'string' ? rec['thinking'] : '',
                        'signature': rec['signature'],
                    });
                }
            }
            if (out.length > 0) {
                return out;
            }
        }
    }
    return [{
        'type': 'thinking',
        'thinking': fallbackThinking,
        'signature': raw,
    }];
}

/**
 * --- 从 reasoning.summary 提取思考摘要正文 ---
 * @param summary Responses reasoning 项的 summary 数组
 * @returns 拼接后的文本
 */
function extractReasoningSummary(summary: unknown): string {
    if (!Array.isArray(summary)) {
        return '';
    }
    const parts: string[] = [];
    for (const item of summary) {
        if (item && typeof item === 'object' && typeof (item as Record<string, unknown>)['text'] === 'string') {
            parts.push((item as Record<string, unknown>)['text'] as string);
        }
    }
    return parts.join('');
}

/**
 * --- 从消息 content 提取纯文本（用于 system 提示拼接） ---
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
 * --- 将 Responses 消息内容转换为 Anthropic content blocks ---
 * @param content 字符串或 Responses 内容块数组
 * @returns Anthropic 内容块数组
 */
function convertContentToAnthropicBlocks(content: unknown): Array<Record<string, unknown>> {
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
                    'source': {
                        'type': 'base64',
                        'media_type': parsed.mimeType,
                        'data': parsed.data,
                    },
                });
            }
            else {
                blocks.push({
                    'type': 'image',
                    'source': {
                        'type': 'url',
                        'url': imageUrl,
                    },
                });
            }
        }
    }
    return blocks;
}

/**
 * --- 转换 Responses tools 定义为 Anthropic tools 数组 ---
 * @param tools OpenAI Responses tools 列表
 * @returns Anthropic tools 数组
 */
function convertToolsToAnthropic(
    tools: openai.default.Responses.ResponseCreateParams['tools']
): Array<Record<string, unknown>> {
    if (!Array.isArray(tools) || tools.length === 0) {
        return [];
    }
    const result: Array<Record<string, unknown>> = [];
    for (const rawTool of tools) {
        if (!rawTool || typeof rawTool !== 'object') {
            continue;
        }
        const tool = rawTool as unknown as Record<string, unknown>;
        const type = typeof tool['type'] === 'string' ? tool['type'] : '';
        if (type === 'function') {
            const inputSchema = tool['parameters'] && typeof tool['parameters'] === 'object'
                ? tool['parameters']
                : { 'type': 'object', 'properties': {} };
            const item: Record<string, unknown> = {
                'name': typeof tool['name'] === 'string' ? tool['name'] : '',
                'input_schema': inputSchema,
            };
            if (typeof tool['description'] === 'string' && tool['description']) {
                item['description'] = tool['description'];
            }
            result.push(item);
        }
        else if (type === 'web_search' || type.startsWith('web_search_preview')) {
            result.push({
                'type': 'web_search_20250305',
                'name': 'web_search',
            });
        }
    }
    return result;
}

/**
 * --- 转换 Responses tool_choice 为 Anthropic tool_choice ---
 * Anthropic 启用思考时不支持 forced tool_choice（any / tool），此时回退为 auto 避免上游 400。
 * @param toolChoice 工具选择策略
 * @param thinkingEnabled 是否启用思考模式
 * @returns Anthropic tool_choice 对象，无需配置时返回 null
 */
function convertToolChoiceToAnthropic(
    toolChoice: openai.default.Responses.ResponseCreateParams['tool_choice'],
    thinkingEnabled: boolean
): Record<string, unknown> | null {
    if (!toolChoice) {
        return null;
    }
    if (typeof toolChoice === 'string') {
        if (toolChoice === 'none') {
            return { 'type': 'none' };
        }
        if (toolChoice === 'required') {
            return { 'type': thinkingEnabled ? 'auto' : 'any' };
        }
        if (toolChoice === 'auto') {
            return { 'type': 'auto' };
        }
        return null;
    }
    if (typeof toolChoice === 'object') {
        const rec = toolChoice as unknown as Record<string, unknown>;
        if (rec['type'] === 'function' && typeof rec['name'] === 'string' && rec['name']) {
            return thinkingEnabled ? { 'type': 'auto' } : { 'type': 'tool', 'name': rec['name'] };
        }
    }
    return null;
}

/**
 * --- 将 Anthropic usage 映射为 OpenAI Responses usage 结构 ---
 * Anthropic 的 input_tokens 不含 cache_read/cache_creation，此处合并为总 input_tokens 以对齐 OpenAI 计费口径。
 * @param usage Anthropic usage 对象
 * @returns 归一化 usage 对象，缺失时返回 undefined
 */
function mapAnthropicUsage(usage?: IAnthropicUsage): {
    'input_tokens': number;
    'output_tokens': number;
    'total_tokens': number;
    'input_tokens_details': { 'cached_tokens': number; };
    'output_tokens_details'?: { 'reasoning_tokens': number; };
} | undefined {
    if (!usage) {
        return undefined;
    }
    const cachedTokens = usage.cache_read_input_tokens ?? 0;
    const inputTokens = (usage.input_tokens ?? 0) + cachedTokens + (usage.cache_creation_input_tokens ?? 0);
    const outputTokens = usage.output_tokens ?? 0;
    const thinkingTokens = usage.output_tokens_details?.thinking_tokens;
    return {
        'input_tokens': inputTokens,
        'output_tokens': outputTokens,
        'total_tokens': inputTokens + outputTokens,
        'input_tokens_details': { 'cached_tokens': cachedTokens },
        ...(typeof thinkingTokens === 'number'
            ? { 'output_tokens_details': { 'reasoning_tokens': thinkingTokens } }
            : {}),
    };
}

/**
 * --- 将非流式 Anthropic Messages 响应转换为归一化 Responses 对象 ---
 * @param json Anthropic 响应体
 * @param model 请求模型名
 * @returns 归一化后的 OpenAI Responses 对象
 */
function buildNonStreamResponse(
    json: IAnthropicMessageResponse,
    model: string
): openai.default.Responses.Response {
    const blocks = json.content ?? [];
    let outputText = '';
    let reasoningText = '';
    const allReplayBlocks: IThinkingReplayBlock[] = [];
    let pendingReplayBlocks: IThinkingReplayBlock[] = [];
    const extraItems: Array<Record<string, unknown>> = [];

    for (const block of blocks) {
        if (block.type === 'thinking') {
            const text = typeof block.thinking === 'string' ? block.thinking : '';
            if (text) {
                reasoningText += text;
            }
            if (typeof block.signature === 'string' && block.signature) {
                const replay: IThinkingReplayBlock = {
                    'type': 'thinking',
                    'thinking': text,
                    'signature': block.signature,
                };
                allReplayBlocks.push(replay);
                pendingReplayBlocks.push(replay);
            }
        }
        else if (block.type === 'redacted_thinking' && typeof block.data === 'string' && block.data) {
            const replay: IThinkingReplayBlock = {
                'type': 'redacted_thinking',
                'data': block.data,
            };
            allReplayBlocks.push(replay);
            pendingReplayBlocks.push(replay);
        }
        else if (block.type === 'text' && typeof block.text === 'string' && block.text) {
            outputText += block.text;
        }
        else if (block.type === 'tool_use') {
            const callId = block.id?.length ? block.id : `toolu_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
            const replaySig = encodeThinkingReplay(pendingReplayBlocks);
            pendingReplayBlocks = [];
            extraItems.push({
                'id': callId,
                'type': 'function_call',
                'call_id': callId,
                'name': block.name ?? '',
                'arguments': lText.stringifyJson(block.input ?? {}),
                'status': 'completed',
                ...(replaySig ? { 'thought_signature': replaySig } : {}),
            });
        }
    }

    const output: Array<Record<string, unknown>> = [];
    const reasoningReplaySig = encodeThinkingReplay(allReplayBlocks);
    if (reasoningText || reasoningReplaySig) {
        output.push({
            'id': `rs_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
            'type': 'reasoning',
            'summary': reasoningText ? [{ 'type': 'summary_text', 'text': reasoningText }] : [],
            ...(reasoningReplaySig ? { 'thought_signature': reasoningReplaySig } : {}),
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

    const isMaxTokens = json.stop_reason === 'max_tokens';
    const isRefusal = json.stop_reason === 'refusal';
    const incompleteReason = isMaxTokens
        ? 'max_output_tokens'
        : (isRefusal ? 'content_filter' : undefined);

    return lShared.buildResponseObject({
        'id': json.id?.length ? json.id : `resp_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
        'model': json.model?.length ? json.model : model,
        'status': incompleteReason ? 'incomplete' : 'completed',
        'output': output,
        'outputText': outputText,
        'usage': mapAnthropicUsage(json.usage),
        ...(incompleteReason ? { 'incompleteReason': incompleteReason } : {}),
    });
}

/**
 * --- 将 Anthropic Messages SSE 响应流实时转译为 OpenAI Responses 流事件 ---
 * @param body Fetch 响应流
 * @param model 请求模型名
 * @returns OpenAI ResponseStreamEvent 异步迭代器
 */
async function* streamAnthropicEvents(
    body: ReadableStream<Uint8Array>,
    model: string
): AsyncGenerator<openai.default.Responses.ResponseStreamEvent> {
    let responseId = `resp_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
    let responseModel = model;
    let createdEmitted = false;
    let outputText = '';
    let reasoningText = '';
    let stopReason = '';
    let usage: IAnthropicUsage = {};
    let hasUsage = false;
    let nextOutputIndex = 0;
    const activeBlocks = new Map<number, IStreamBlockState>();
    const allReplayBlocks: IThinkingReplayBlock[] = [];
    let pendingReplayBlocks: IThinkingReplayBlock[] = [];
    const toolItems: Array<Record<string, unknown>> = [];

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
        const evType = typeof ev['type'] === 'string' ? ev['type'] : frame.event;

        if (evType === 'message_start') {
            const msg = ev['message'] as IAnthropicMessageResponse | undefined;
            if (msg?.id) {
                responseId = msg.id;
            }
            if (msg?.model) {
                responseModel = msg.model;
            }
            if (msg?.usage) {
                usage = { ...usage, ...msg.usage };
                hasUsage = true;
            }
            if (!createdEmitted) {
                yield emitCreated();
            }
            continue;
        }

        if (evType === 'content_block_start') {
            if (!createdEmitted) {
                yield emitCreated();
            }
            const idx = Number(ev['index'] ?? activeBlocks.size);
            const block = ev['content_block'] as IAnthropicContentBlock | undefined;
            const blockType = block?.type ?? '';
            if (blockType === 'thinking') {
                activeBlocks.set(idx, {
                    'type': 'thinking',
                    'outputIndex': nextOutputIndex++,
                    'id': '',
                    'name': '',
                    'arguments': '',
                    'thinking': typeof block?.thinking === 'string' ? block.thinking : '',
                    'signature': typeof block?.signature === 'string' ? block.signature : '',
                    'data': '',
                });
            }
            else if (blockType === 'redacted_thinking') {
                activeBlocks.set(idx, {
                    'type': 'redacted_thinking',
                    'outputIndex': nextOutputIndex++,
                    'id': '',
                    'name': '',
                    'arguments': '',
                    'thinking': '',
                    'signature': '',
                    'data': typeof block?.data === 'string' ? block.data : '',
                });
            }
            else if (blockType === 'text') {
                activeBlocks.set(idx, {
                    'type': 'text',
                    'outputIndex': nextOutputIndex++,
                    'id': '',
                    'name': '',
                    'arguments': '',
                    'thinking': '',
                    'signature': '',
                    'data': '',
                });
            }
            else if (blockType === 'tool_use') {
                const callId = block?.id?.length ? block.id : `toolu_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
                const name = block?.name ?? '';
                const outputIndex = nextOutputIndex++;
                activeBlocks.set(idx, {
                    'type': 'tool_use',
                    'outputIndex': outputIndex,
                    'id': callId,
                    'name': name,
                    'arguments': '',
                    'thinking': '',
                    'signature': '',
                    'data': '',
                });
                yield {
                    'type': 'response.output_item.added',
                    'output_index': outputIndex,
                    'item': {
                        'id': callId,
                        'type': 'function_call',
                        'call_id': callId,
                        'name': name,
                        'arguments': '',
                        'status': 'in_progress',
                    },
                } as unknown as openai.default.Responses.ResponseStreamEvent;
            }
            else {
                activeBlocks.set(idx, {
                    'type': 'other',
                    'outputIndex': nextOutputIndex++,
                    'id': '',
                    'name': '',
                    'arguments': '',
                    'thinking': '',
                    'signature': '',
                    'data': '',
                });
            }
            continue;
        }

        if (evType === 'content_block_delta') {
            if (!createdEmitted) {
                yield emitCreated();
            }
            const idx = Number(ev['index'] ?? 0);
            const delta = ev['delta'] as Record<string, unknown> | undefined;
            const deltaType = typeof delta?.['type'] === 'string' ? delta['type'] : '';
            if (deltaType === 'thinking_delta') {
                const text = typeof delta?.['thinking'] === 'string' ? delta['thinking'] : '';
                if (text) {
                    const state = activeBlocks.get(idx);
                    if (state) {
                        state.thinking += text;
                    }
                    reasoningText += text;
                    yield {
                        'type': 'response.reasoning_summary_text.delta',
                        'delta': text,
                    } as unknown as openai.default.Responses.ResponseStreamEvent;
                }
            }
            else if (deltaType === 'signature_delta') {
                const sig = typeof delta?.['signature'] === 'string' ? delta['signature'] : '';
                const state = activeBlocks.get(idx);
                if (state && sig) {
                    state.signature += sig;
                }
            }
            else if (deltaType === 'text_delta') {
                const text = typeof delta?.['text'] === 'string' ? delta['text'] : '';
                if (text) {
                    outputText += text;
                    yield {
                        'type': 'response.output_text.delta',
                        'delta': text,
                    } as unknown as openai.default.Responses.ResponseStreamEvent;
                }
            }
            else if (deltaType === 'input_json_delta') {
                const partial = typeof delta?.['partial_json'] === 'string' ? delta['partial_json'] : '';
                const state = activeBlocks.get(idx);
                if (state?.type === 'tool_use' && partial) {
                    state.arguments += partial;
                    yield {
                        'type': 'response.function_call_arguments.delta',
                        'output_index': state.outputIndex,
                        'item_id': state.id,
                        'delta': partial,
                    } as unknown as openai.default.Responses.ResponseStreamEvent;
                }
            }
            continue;
        }

        if (evType === 'content_block_stop') {
            const idx = Number(ev['index'] ?? 0);
            const state = activeBlocks.get(idx);
            if (state?.type === 'thinking' && state.signature) {
                const replay: IThinkingReplayBlock = {
                    'type': 'thinking',
                    'thinking': state.thinking,
                    'signature': state.signature,
                };
                allReplayBlocks.push(replay);
                pendingReplayBlocks.push(replay);
            }
            else if (state?.type === 'redacted_thinking' && state.data) {
                const replay: IThinkingReplayBlock = {
                    'type': 'redacted_thinking',
                    'data': state.data,
                };
                allReplayBlocks.push(replay);
                pendingReplayBlocks.push(replay);
            }
            else if (state?.type === 'tool_use') {
                const argsStr = state.arguments || '{}';
                const replaySig = encodeThinkingReplay(pendingReplayBlocks);
                pendingReplayBlocks = [];
                const fnItem: Record<string, unknown> = {
                    'id': state.id,
                    'type': 'function_call',
                    'call_id': state.id,
                    'name': state.name,
                    'arguments': argsStr,
                    'status': 'completed',
                    ...(replaySig ? { 'thought_signature': replaySig } : {}),
                };
                toolItems.push(fnItem);
                yield {
                    'type': 'response.function_call_arguments.done',
                    'output_index': state.outputIndex,
                    'item_id': state.id,
                    'name': state.name,
                    'arguments': argsStr,
                } as unknown as openai.default.Responses.ResponseStreamEvent;
                yield {
                    'type': 'response.output_item.done',
                    'output_index': state.outputIndex,
                    'item': fnItem,
                } as unknown as openai.default.Responses.ResponseStreamEvent;
            }
            continue;
        }

        if (evType === 'message_delta') {
            const delta = ev['delta'] as Record<string, unknown> | undefined;
            if (typeof delta?.['stop_reason'] === 'string') {
                stopReason = delta['stop_reason'];
            }
            const deltaUsage = ev['usage'] as IAnthropicUsage | undefined;
            if (deltaUsage) {
                usage = { ...usage, ...deltaUsage };
                hasUsage = true;
            }
            continue;
        }

        if (evType === 'error') {
            const errObj = (ev['error'] as Record<string, unknown> | undefined) ?? ev;
            const errType = errObj['type'];
            const errCode = errObj['code'];
            const errMsg = errObj['message'];
            yield {
                'type': 'error',
                'error': {
                    'code': typeof errType === 'string'
                        ? errType
                        : (typeof errCode === 'string' || typeof errCode === 'number' ? String(errCode) : ''),
                    'message': typeof errMsg === 'string' && errMsg ? errMsg : 'Anthropic stream error',
                },
            } as unknown as openai.default.Responses.ResponseStreamEvent;
            return;
        }
    }

    if (!createdEmitted) {
        yield emitCreated();
    }

    const output: Array<Record<string, unknown>> = [];
    const reasoningReplaySig = encodeThinkingReplay(allReplayBlocks);
    if (reasoningText || reasoningReplaySig) {
        output.push({
            'id': `rs_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
            'type': 'reasoning',
            'summary': reasoningText ? [{ 'type': 'summary_text', 'text': reasoningText }] : [],
            ...(reasoningReplaySig ? { 'thought_signature': reasoningReplaySig } : {}),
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
    output.push(...toolItems);

    const isMaxTokens = stopReason === 'max_tokens';
    const isRefusal = stopReason === 'refusal';
    const incompleteReason = isMaxTokens
        ? 'max_output_tokens'
        : (isRefusal ? 'content_filter' : undefined);

    const finalResp = lShared.buildResponseObject({
        'id': responseId,
        'model': responseModel,
        'status': incompleteReason ? 'incomplete' : 'completed',
        'output': output,
        'outputText': outputText,
        'usage': hasUsage ? mapAnthropicUsage(usage) : undefined,
        ...(incompleteReason ? { 'incompleteReason': incompleteReason } : {}),
    });
    yield {
        'type': incompleteReason ? 'response.incomplete' : 'response.completed',
        'response': finalResp,
    } as unknown as openai.default.Responses.ResponseStreamEvent;
}
