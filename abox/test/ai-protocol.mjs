import assert from 'node:assert/strict';
import test from 'node:test';
import * as lAi from '../../lib/ai.js';

test('Protocol defaults follow service and non-OpenAI protocols reject chat and embedding', async () => {
    const geminiDefault = lAi.get({ 'skey': 'g-key' }, { 'service': lAi.ESERVICE.GEMINI });
    assert.equal(geminiDefault.protocol, lAi.EPROTOCOL.GEMINI);
    assert.equal(await geminiDefault.chat({ 'model': 'gemini-2.5-flash', 'messages': [{ 'role': 'user', 'content': 'hi' }] }), false);
    assert.equal(geminiDefault.getError()?.action, 'chat');
    assert.equal(geminiDefault.getError()?.message, 'Unsupported protocol');
    assert.equal(await geminiDefault.embedding({ 'model': 'text-embedding-004', 'input': 'hi' }), false);
    assert.equal(geminiDefault.getError()?.action, 'embedding');
    assert.equal(geminiDefault.getError()?.message, 'Unsupported protocol');

    const anthropicDefault = lAi.get({ 'skey': 'a-key' }, { 'service': lAi.ESERVICE.ANTHROPIC });
    assert.equal(anthropicDefault.protocol, lAi.EPROTOCOL.ANTHROPIC);
    assert.equal(await anthropicDefault.chat({ 'model': 'claude-sonnet-4-5', 'messages': [{ 'role': 'user', 'content': 'hi' }] }), false);
    assert.equal(anthropicDefault.getError()?.message, 'Unsupported protocol');

    const ofoxDefault = lAi.get({ 'skey': 'o-key' }, { 'service': lAi.ESERVICE.OFOX });
    assert.equal(ofoxDefault.protocol, lAi.EPROTOCOL.OPENAI);

    let seenOpenAiUrl = '';
    const geminiOpenAi = lAi.get({ 'skey': 'g-key' }, {
        'service': lAi.ESERVICE.GEMINI,
        'protocol': lAi.EPROTOCOL.OPENAI,
        'fetch': async (url) => {
            seenOpenAiUrl = String(url);
            return Response.json({ 'id': 'chatcmpl_1', 'choices': [] });
        },
    });
    assert.equal(geminiOpenAi.protocol, lAi.EPROTOCOL.OPENAI);
    assert.notEqual(await geminiOpenAi.chat({ 'model': 'gemini-2.5-flash', 'messages': [{ 'role': 'user', 'content': 'hi' }] }), false);
    assert.equal(seenOpenAiUrl, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
});

test('Gemini Interactions API response translates request, multi-turn signature, tools and usage', async () => {
    let seenUrl = '';
    let seenKey = '';
    let seenBody = null;
    const ai = lAi.get({ 'skey': 'gem-secret' }, {
        'service': lAi.ESERVICE.GEMINI,
        'fetch': async (url, init) => {
            seenUrl = String(url);
            seenKey = new Headers(init?.headers).get('x-goog-api-key') ?? '';
            seenBody = JSON.parse(String(init?.body ?? '{}'));
            return Response.json({
                'id': 'int_resp_1',
                'model': 'gemini-helium',
                'status': 'completed',
                'steps': [
                    {
                        'type': 'thought',
                        'signature': 'sig_abc_123',
                        'summary': [{ 'text': 'thinking step' }],
                    },
                    {
                        'type': 'model_output',
                        'content': [
                            { 'type': 'text', 'text': 'Final answer.' },
                            {
                                'type': 'function_call',
                                'id': 'call_next',
                                'name': 'lookup',
                                'arguments': { 'q': 'kebab' },
                            },
                        ],
                    },
                ],
                'usage': {
                    'prompt_tokens': 100,
                    'cached_tokens': 40,
                    'candidates_tokens': 25,
                    'thought_tokens': 15,
                    'total_tokens': 140,
                },
            }, {
                'headers': { 'x-goog-request-id': 'goog_req_1' },
            });
        },
    });

    const res = await ai.response({
        'model': 'gemini-helium',
        'store': false,
        'instructions': 'Be concise.',
        'reasoning': { 'effort': 'medium' },
        'temperature': 0.3,
        'max_output_tokens': 512,
        'input': [
            {
                'type': 'message',
                'role': 'user',
                'content': [
                    { 'type': 'input_text', 'text': 'Check this' },
                    { 'type': 'input_image', 'image_url': 'data:image/png;base64,AAAA' },
                ],
            },
            {
                'type': 'function_call',
                'call_id': 'call_prev',
                'name': 'get_weather',
                'arguments': '{"city":"Shanghai"}',
                'thought_signature': 'prev_sig',
            },
            {
                'type': 'function_call_output',
                'call_id': 'call_prev',
                'output': '{"temp":22}',
            },
        ],
        'tools': [
            {
                'type': 'function',
                'name': 'lookup',
                'description': 'Search docs',
                'parameters': {
                    '$schema': 'http://json-schema.org/draft-07/schema#',
                    'type': 'object',
                    'additionalProperties': false,
                    'properties': { 'q': { 'type': ['string', 'null'] } },
                },
            },
            { 'type': 'web_search' },
        ],
    });

    assert.notEqual(res, false);
    assert.equal(seenUrl, 'https://generativelanguage.googleapis.com/v1beta/interactions');
    assert.equal(seenKey, 'gem-secret');
    assert.equal(seenBody.model, 'gemini-helium');
    assert.equal(seenBody.store, false);
    assert.equal(seenBody.system_instruction, 'Be concise.');
    assert.equal(seenBody.input[0].type, 'user_input');
    assert.equal(seenBody.input[0].content[1].type, 'image');
    assert.equal(seenBody.input[0].content[1].mime_type, 'image/png');
    assert.equal(seenBody.input[1].type, 'thought');
    assert.equal(seenBody.input[1].signature, 'prev_sig');
    assert.equal(seenBody.input[2].type, 'function_call');
    assert.equal(seenBody.input[2].name, 'get_weather');
    assert.equal(seenBody.input[3].type, 'function_result');
    assert.equal(seenBody.input[3].name, 'get_weather');
    assert.deepEqual(seenBody.input[3].result, [{ 'type': 'text', 'text': '{"temp":22}' }]);
    assert.equal(seenBody.tools[0].type, 'function');
    assert.equal(seenBody.tools[0].parameters.additionalProperties, undefined);
    assert.equal(seenBody.tools[0].parameters.properties.q.nullable, true);
    assert.deepEqual(seenBody.tools[1], { 'type': 'google_search' });
    assert.equal(seenBody.generation_config.thinking_level, 'medium');
    assert.equal(seenBody.generation_config.thinking_summaries, 'auto');

    assert.equal(res.id, 'int_resp_1');
    assert.equal(res.status, 'completed');
    assert.equal(res.output_text, 'Final answer.');
    assert.equal(res.output[0].type, 'reasoning');
    assert.equal(res.output[1].type, 'message');
    assert.equal(res.output[2].type, 'function_call');
    assert.equal(res.output[2].thought_signature, 'sig_abc_123');
    assert.equal(res.usage.input_tokens, 100);
    assert.equal(res.usage.output_tokens, 40);
    assert.equal(res.usage.total_tokens, 140);
    assert.equal(res.usage.input_tokens_details.cached_tokens, 40);
    assert.equal(res.usage.output_tokens_details.reasoning_tokens, 15);
});

test('Gemini Interactions API streaming SSE emits Responses stream events', async () => {
    let seenUrl = '';
    const sse = [
        'event: interaction.created\ndata: {"event_type":"interaction.created","interaction":{"id":"int_s_1","model":"gemini-helium"}}\n\n',
        'event: step.delta\ndata: {"event_type":"step.delta","delta":{"type":"thought","text":"think..."}}\n\n',
        'event: step.delta\ndata: {"event_type":"step.delta","delta":{"type":"text","text":"Hello "}}\n\n',
        'event: step.delta\ndata: {"event_type":"step.delta","delta":{"type":"text","text":"world"}}\n\n',
        'event: step.delta\ndata: {"event_type":"step.delta","delta":{"type":"function_call","id":"c1","name":"ping","arguments":{"n":1},"signature":"sig1"}}\n\n',
        'event: interaction.completed\ndata: {"event_type":"interaction.completed","interaction":{"id":"int_s_1","status":"completed","usage":{"prompt_tokens":10,"candidates_tokens":5,"thought_tokens":3,"total_tokens":18}}}\n\n',
    ].join('');

    const ai = lAi.get({ 'skey': 'gem-key' }, {
        'service': lAi.ESERVICE.GEMINI,
        'fetch': async (url) => {
            seenUrl = String(url);
            return new Response(sse, {
                'status': 200,
                'headers': { 'content-type': 'text/event-stream' },
            });
        },
    });

    const stream = await ai.response({
        'model': 'gemini-helium',
        'input': 'hi',
        'stream': true,
    });
    assert.notEqual(stream, false);
    assert.equal(seenUrl, 'https://generativelanguage.googleapis.com/v1beta/interactions');

    const events = [];
    for await (const ev of stream) {
        events.push(ev);
    }
    const types = events.map(e => e.type);
    assert.deepEqual(types, [
        'response.created',
        'response.reasoning_summary_text.delta',
        'response.output_text.delta',
        'response.output_text.delta',
        'response.output_item.added',
        'response.function_call_arguments.done',
        'response.output_item.done',
        'response.completed',
    ]);
    const completed = events[events.length - 1];
    assert.equal(completed.response.output_text, 'Hello world');
    assert.equal(completed.response.output[2].thought_signature, 'sig1');
    assert.equal(completed.response.usage.total_tokens, 18);
});

test('Gemini moderation block and AbortSignal errors are normalized without throwing', async () => {
    const blockedAi = lAi.get({ 'skey': 'g-key' }, {
        'service': lAi.ESERVICE.GEMINI,
        'fetch': async () => Response.json({
            'id': 'int_blocked',
            'status': 'PROHIBITED_CONTENT',
            'steps': [],
        }),
    });
    assert.equal(await blockedAi.response({ 'model': 'gemini-helium', 'input': 'bad' }), false);
    assert.equal(blockedAi.getError()?.moderated, true);

    const controller = new AbortController();
    const abortAi = lAi.get({ 'skey': 'g-key' }, {
        'service': lAi.ESERVICE.GEMINI,
        'fetch': async (_url, init) => new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
                const err = new Error('Aborted');
                err.name = 'AbortError';
                reject(err);
            }, { once: true });
            queueMicrotask(() => controller.abort());
        }),
    });
    assert.equal(await abortAi.response({ 'model': 'gemini-helium', 'input': 'hi', 'stream': true }, { 'signal': controller.signal }), false);
    assert.equal(abortAi.getError()?.aborted, true);
});

test('Anthropic native response works on Ofox and maps thinking, tools, usage and errors', async () => {
    let seenUrl = '';
    let seenKey = '';
    let seenVersion = '';
    let seenBody = null;
    const ai = lAi.get({ 'skey': 'ofox-key' }, {
        'service': lAi.ESERVICE.OFOX,
        'protocol': lAi.EPROTOCOL.ANTHROPIC,
        'fetch': async (url, init) => {
            seenUrl = String(url);
            const hdrs = new Headers(init?.headers);
            seenKey = hdrs.get('x-api-key') ?? '';
            seenVersion = hdrs.get('anthropic-version') ?? '';
            seenBody = JSON.parse(String(init?.body ?? '{}'));
            return Response.json({
                'id': 'msg_01',
                'type': 'message',
                'model': 'anthropic/claude-haiku-5.5',
                'stop_reason': 'tool_use',
                'content': [
                    { 'type': 'thinking', 'thinking': 'Let me check.', 'signature': 'sig_anth_1' },
                    { 'type': 'text', 'text': 'Calling tool.' },
                    { 'type': 'tool_use', 'id': 'toolu_1', 'name': 'read_file', 'input': { 'path': '/a' } },
                ],
                'usage': {
                    'input_tokens': 50,
                    'cache_read_input_tokens': 200,
                    'cache_creation_input_tokens': 10,
                    'output_tokens': 30,
                    'output_tokens_details': { 'thinking_tokens': 12 },
                },
            });
        },
    });

    const replaySig = JSON.stringify({
        'kebab_anthropic_thinking': 1,
        'blocks': [{ 'type': 'thinking', 'thinking': 'Prior thought', 'signature': 'sig_prev' }],
    });
    const res = await ai.response({
        'model': 'anthropic/claude-haiku-5.5',
        'instructions': 'System rule',
        'reasoning': { 'effort': 'medium' },
        'temperature': 0.7,
        'max_output_tokens': 1024,
        'input': [
            { 'type': 'message', 'role': 'user', 'content': 'Read /a' },
            { 'type': 'function_call', 'call_id': 'toolu_0', 'name': 'ls', 'arguments': '{}', 'thought_signature': replaySig },
            { 'type': 'function_call_output', 'call_id': 'toolu_0', 'output': 'a\nb' },
        ],
        'tools': [
            { 'type': 'function', 'name': 'read_file', 'description': 'Read', 'parameters': { 'type': 'object', 'properties': { 'path': { 'type': 'string' } } } },
        ],
    });

    assert.notEqual(res, false);
    assert.equal(seenUrl, 'https://api.ofox.ai/anthropic/v1/messages');
    assert.equal(seenKey, 'ofox-key');
    assert.equal(seenVersion, '2023-06-01');
    assert.equal(seenBody.system, 'System rule');
    assert.deepEqual(seenBody.thinking, { 'type': 'adaptive', 'display': 'summarized' });
    assert.deepEqual(seenBody.output_config, { 'effort': 'medium' });
    assert.equal(seenBody.temperature, undefined);
    assert.equal(seenBody.max_tokens, 1024);
    assert.deepEqual(seenBody.messages[1].content[0], { 'type': 'thinking', 'thinking': 'Prior thought', 'signature': 'sig_prev' });
    assert.equal(seenBody.messages[1].content[1].type, 'tool_use');
    assert.equal(seenBody.messages[2].content[0].type, 'tool_result');

    assert.equal(res.id, 'msg_01');
    assert.equal(res.output_text, 'Calling tool.');
    assert.equal(res.output[0].type, 'reasoning');
    assert.equal(res.output[2].type, 'function_call');
    assert.equal(res.output[2].call_id, 'toolu_1');
    assert.ok(res.output[2].thought_signature.includes('sig_anth_1'));
    assert.equal(res.usage.input_tokens, 260);
    assert.equal(res.usage.input_tokens_details.cached_tokens, 200);
    assert.equal(res.usage.output_tokens, 30);
    assert.equal(res.usage.output_tokens_details.reasoning_tokens, 12);
    assert.equal(res.usage.total_tokens, 290);

    const errAi = lAi.get({ 'skey': 'a-key' }, {
        'service': lAi.ESERVICE.ANTHROPIC,
        'fetch': async () => new Response(JSON.stringify({
            'type': 'error',
            'error': { 'type': 'invalid_request_error', 'message': 'max_tokens required' },
        }), {
            'status': 400,
            'headers': { 'content-type': 'application/json', 'request-id': 'req_anth_400' },
        }),
    });
    assert.equal(await errAi.response({ 'model': 'claude-sonnet-4-5', 'input': 'hi' }), false);
    assert.equal(errAi.getError()?.status, 400);
    assert.equal(errAi.getError()?.type, 'invalid_request_error');
    assert.equal(errAi.getError()?.requestId, 'req_anth_400');
});

test('Anthropic native streaming SSE emits Responses stream events', async () => {
    const sse = [
        'event: message_start\ndata: {"type":"message_start","message":{"id":"msg_s1","model":"claude-sonnet-4-5","usage":{"input_tokens":12,"cache_read_input_tokens":8}}}\n\n',
        'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"thinking","thinking":""}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"Step 1"}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"signature_delta","signature":"sig_stream_1"}}\n\n',
        'event: content_block_stop\ndata: {"type":"content_block_stop","index":0}\n\n',
        'event: content_block_start\ndata: {"type":"content_block_start","index":1,"content_block":{"type":"text","text":""}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"Done"}}\n\n',
        'event: content_block_stop\ndata: {"type":"content_block_stop","index":1}\n\n',
        'event: content_block_start\ndata: {"type":"content_block_start","index":2,"content_block":{"type":"tool_use","id":"toolu_s1","name":"calc","input":{}}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":"{\\"x\\":"}}\n\n',
        'event: content_block_delta\ndata: {"type":"content_block_delta","index":2,"delta":{"type":"input_json_delta","partial_json":"42}"}}\n\n',
        'event: content_block_stop\ndata: {"type":"content_block_stop","index":2}\n\n',
        'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":15}}\n\n',
        'event: message_stop\ndata: {"type":"message_stop"}\n\n',
    ].join('');

    const ai = lAi.get({ 'skey': 'a-key' }, {
        'service': lAi.ESERVICE.ANTHROPIC,
        'fetch': async () => new Response(sse, {
            'status': 200,
            'headers': { 'content-type': 'text/event-stream' },
        }),
    });

    const stream = await ai.response({
        'model': 'claude-sonnet-4-5',
        'input': 'calc',
        'stream': true,
    });
    assert.notEqual(stream, false);

    const events = [];
    for await (const ev of stream) {
        events.push(ev);
    }
    assert.deepEqual(events.map(e => e.type), [
        'response.created',
        'response.reasoning_summary_text.delta',
        'response.output_text.delta',
        'response.output_item.added',
        'response.function_call_arguments.delta',
        'response.function_call_arguments.delta',
        'response.function_call_arguments.done',
        'response.output_item.done',
        'response.completed',
    ]);
    const completed = events[events.length - 1];
    assert.equal(completed.response.id, 'msg_s1');
    assert.equal(completed.response.output_text, 'Done');
    assert.equal(completed.response.output[2].arguments, '{"x":42}');
    assert.ok(completed.response.output[2].thought_signature.includes('sig_stream_1'));
    assert.equal(completed.response.usage.input_tokens, 20);
    assert.equal(completed.response.usage.output_tokens, 15);
    assert.equal(completed.response.usage.total_tokens, 35);
});

test('Cross-protocol history switching isolates and falls back thought_signature safely', async () => {
    const anthSig = JSON.stringify({
        'kebab_anthropic_thinking': 1,
        'blocks': [{ 'type': 'thinking', 'thinking': 'Anthropic thought', 'signature': 'sig_a' }],
    });

    // 1. OpenAI strips thought_signature from input items
    let openAiBody = null;
    const openAi = lAi.get({ 'skey': 'o-key' }, {
        'service': lAi.ESERVICE.OFOX,
        'fetch': async (_url, init) => {
            openAiBody = JSON.parse(String(init?.body ?? '{}'));
            return Response.json({ 'id': 'resp_o', 'object': 'response', 'status': 'completed', 'output': [], 'output_text': 'ok' });
        },
    });
    await openAi.response({
        'model': 'openai/gpt-6-luna',
        'input': [
            { 'type': 'message', 'role': 'user', 'content': 'hi' },
            { 'type': 'function_call', 'call_id': 'c1', 'name': 'f1', 'arguments': '{}', 'thought_signature': 'gem_sig' },
            { 'type': 'function_call_output', 'call_id': 'c1', 'output': 'ok' },
        ],
    });
    assert.equal('thought_signature' in openAiBody.input[1], false);

    // 2. Gemini falls back to skip_thought_signature_validator when missing or foreign (Anthropic) signature
    let geminiBody = null;
    const geminiAi = lAi.get({ 'skey': 'g-key' }, {
        'service': lAi.ESERVICE.GEMINI,
        'fetch': async (_url, init) => {
            geminiBody = JSON.parse(String(init?.body ?? '{}'));
            return Response.json({ 'id': 'int_g', 'status': 'completed', 'steps': [] });
        },
    });
    await geminiAi.response({
        'model': 'gemini-helium',
        'input': [
            { 'type': 'message', 'role': 'user', 'content': 'hi' },
            { 'type': 'function_call', 'call_id': 'c1', 'name': 'f1', 'arguments': '{}' },
            { 'type': 'function_call', 'call_id': 'c2', 'name': 'f2', 'arguments': '{}', 'thought_signature': anthSig },
            { 'type': 'function_call_output', 'call_id': 'c1', 'output': '1' },
            { 'type': 'function_call_output', 'call_id': 'c2', 'output': '2' },
        ],
    });
    assert.deepEqual(geminiBody.input.map(s => s.type), [
        'user_input',
        'thought',
        'function_call',
        'function_call',
        'function_result',
        'function_result',
    ]);
    assert.equal(geminiBody.input[1].signature, 'skip_thought_signature_validator');

    // 3. Anthropic ignores bare Gemini thought_signature instead of sending an invalid thinking block
    let anthBody = null;
    const anthAi = lAi.get({ 'skey': 'a-key' }, {
        'service': lAi.ESERVICE.ANTHROPIC,
        'fetch': async (_url, init) => {
            anthBody = JSON.parse(String(init?.body ?? '{}'));
            return Response.json({ 'id': 'msg_a', 'type': 'message', 'content': [{ 'type': 'text', 'text': 'ok' }] });
        },
    });
    await anthAi.response({
        'model': 'claude-haiku-5-5',
        'input': [
            { 'type': 'message', 'role': 'user', 'content': 'hi' },
            { 'type': 'function_call', 'call_id': 'c1', 'name': 'f1', 'arguments': '{}', 'thought_signature': 'raw_gemini_sig' },
            { 'type': 'function_call_output', 'call_id': 'c1', 'output': 'ok' },
            { 'type': 'message', 'role': 'assistant', 'content': 'done' },
            { 'type': 'message', 'role': 'user', 'content': 'next' },
        ],
    });
    assert.equal(anthBody.messages[1].content.length, 1);
    assert.equal(anthBody.messages[1].content[0].type, 'tool_use');
});

test('Leading reasoning item with interim assistant text preserves order without duplicate thought blocks', async () => {
    const anthSig = JSON.stringify({
        'kebab_anthropic_thinking': 1,
        'blocks': [{ 'type': 'thinking', 'thinking': 'Step plan', 'signature': 'sig_anth_1' }],
    });

    // 1. Gemini: [reasoning, assistant, function_call] -> [thought, model_output, function_call] without duplicate thought
    let geminiBody = null;
    const geminiAi = lAi.get({ 'skey': 'g-key' }, {
        'service': lAi.ESERVICE.GEMINI,
        'fetch': async (_url, init) => {
            geminiBody = JSON.parse(String(init?.body ?? '{}'));
            return Response.json({ 'id': 'int_g2', 'status': 'completed', 'steps': [] });
        },
    });
    await geminiAi.response({
        'model': 'gemini-helium',
        'input': [
            { 'role': 'user', 'content': 'check ui' },
            { 'type': 'reasoning', 'summary': [{ 'type': 'summary_text', 'text': 'Need snapshot' }], 'thought_signature': 'gem_sig_1' },
            { 'role': 'assistant', 'content': 'I will inspect the UI first.' },
            { 'type': 'function_call', 'call_id': 'c1', 'name': 'ui_snapshot', 'arguments': '{}', 'thought_signature': 'gem_sig_1' },
            { 'type': 'function_call_output', 'call_id': 'c1', 'output': '{"ok":true}' },
        ],
    });
    assert.deepEqual(geminiBody.input.map(s => s.type), [
        'user_input',
        'thought',
        'model_output',
        'function_call',
        'function_result',
    ]);
    assert.equal(geminiBody.input[1].signature, 'gem_sig_1');

    // 2. Anthropic: [reasoning, assistant, function_call] merges into single assistant [thinking, text, tool_use]
    let anthBody = null;
    const anthAi = lAi.get({ 'skey': 'a-key' }, {
        'service': lAi.ESERVICE.ANTHROPIC,
        'fetch': async (_url, init) => {
            anthBody = JSON.parse(String(init?.body ?? '{}'));
            return Response.json({ 'id': 'msg_a2', 'type': 'message', 'content': [{ 'type': 'text', 'text': 'ok' }] });
        },
    });
    await anthAi.response({
        'model': 'claude-haiku-5-5',
        'input': [
            { 'role': 'user', 'content': 'check ui' },
            { 'type': 'reasoning', 'summary': [{ 'type': 'summary_text', 'text': 'Step plan' }], 'thought_signature': anthSig },
            { 'role': 'assistant', 'content': 'Checking now.' },
            { 'type': 'function_call', 'call_id': 'c1', 'name': 'ui_snapshot', 'arguments': '{}', 'thought_signature': anthSig },
            { 'type': 'function_call_output', 'call_id': 'c1', 'output': '{"ok":true}' },
        ],
    });
    assert.deepEqual(anthBody.messages[1].content.map(b => b.type), ['thinking', 'text', 'tool_use']);
    assert.equal(anthBody.messages[1].content[0].signature, 'sig_anth_1');

    // 3. OpenAI: preserves valid reasoning items and strips empty signature-only reasoning shells
    let openAiBody = null;
    const openAi = lAi.get({ 'skey': 'o-key' }, {
        'service': lAi.ESERVICE.OFOX,
        'fetch': async (_url, init) => {
            openAiBody = JSON.parse(String(init?.body ?? '{}'));
            return Response.json({ 'id': 'resp_o2', 'object': 'response', 'status': 'completed', 'output': [], 'output_text': 'ok' });
        },
    });
    await openAi.response({
        'model': 'qwen3.8-flash',
        'input': [
            { 'role': 'user', 'content': 'hi' },
            { 'type': 'reasoning', 'thought_signature': 'gem_only_sig' },
            { 'type': 'reasoning', 'id': 'rs_1', 'summary': [{ 'type': 'summary_text', 'text': 'Valid thought' }] },
            { 'type': 'function_call', 'call_id': 'c1', 'name': 'f1', 'arguments': '{}' },
            { 'type': 'function_call_output', 'call_id': 'c1', 'output': 'ok' },
        ],
    });
    assert.deepEqual(openAiBody.input.map(i => i.type ?? i.role), [
        'user',
        'reasoning',
        'function_call',
        'function_call_output',
    ]);
    assert.equal(openAiBody.input[1].id, 'rs_1');
});
