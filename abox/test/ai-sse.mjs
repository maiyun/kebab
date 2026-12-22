import test from 'node:test';
import assert from 'node:assert/strict';
import * as lAi from '../../lib/ai.js';
import * as lCore from '../../lib/core.js';

test('Ai.response forwards RequestOptions signal and marks aborted error without throwing', async () => {
    let seenSignal = null;
    const controller = new AbortController();
    const mockFetch = async (_url, init) => {
        seenSignal = init?.signal ?? null;
        return new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
                const err = new Error('The operation was aborted');
                err.name = 'AbortError';
                reject(err);
            }, { once: true });
            queueMicrotask(() => controller.abort());
        });
    };

    const ai = lAi.get({ 'skey': 'test-key-abort-1', 'endpoint': 'workspace.example' }, {
        'service': lAi.ESERVICE.ALICN,
        'secretKey': 'test-key-abort-1',
        'fetch': mockFetch,
    });

    const res = await ai.response({
        'model': 'Qwen3.8-Flash',
        'input': 'hello',
        'stream': true,
    }, {
        'signal': controller.signal,
    });

    assert.equal(res, false);
    assert.ok(seenSignal);
    assert.equal(seenSignal.aborted, true);
    const err = ai.getError();
    assert.ok(err);
    assert.equal(err.aborted, true);
    assert.equal(err.action, 'response');
});

test('Ai.response supports streaming SSE responses and passes custom RequestOptions headers', async () => {
    let seenHeader = '';
    const sseBody = [
        'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"Hel"}\n\n',
        'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"lo"}\n\n',
        'event: response.completed\ndata: {"type":"response.completed","response":{"id":"resp_1","status":"completed","output":[],"usage":{"input_tokens":5,"output_tokens":2,"total_tokens":7}}}\n\n',
    ].join('');

    const mockFetch = async (_url, init) => {
        const hdrs = new Headers(init?.headers);
        seenHeader = hdrs.get('x-custom-trace') ?? '';
        return new Response(sseBody, {
            'status': 200,
            'headers': { 'content-type': 'text/event-stream; charset=utf-8' },
        });
    };

    const ai = lAi.get({ 'skey': 'test-key-stream-1', 'endpoint': 'workspace.example' }, {
        'service': lAi.ESERVICE.ALICN,
        'secretKey': 'test-key-stream-1',
        'fetch': mockFetch,
    });

    const stream = await ai.response({
        'model': 'Qwen3.8-Flash',
        'input': 'hi',
        'stream': true,
    }, {
        'headers': { 'x-custom-trace': 'trace-42' },
    });

    assert.notEqual(stream, false);
    assert.equal(seenHeader, 'trace-42');
    const chunks = [];
    for await (const ev of stream) {
        chunks.push(ev);
    }
    assert.equal(chunks.length, 3);
    assert.equal(chunks[0].type, 'response.output_text.delta');
    assert.equal(chunks[0].delta, 'Hel');
    assert.equal(chunks[1].delta, 'lo');
    assert.equal(chunks[2].type, 'response.completed');
});

test('lCore SSE format and write helpers follow WHATWG protocol and sanitize header fields', () => {
    assert.equal(
        lCore.formatEventStream({ 'delta': 'hi' }, { 'event': 'text_delta', 'id': 12, 'retry': 3000 }),
        'event: text_delta\nid: 12\nretry: 3000\ndata: {"delta":"hi"}\n\n'
    );
    assert.equal(
        lCore.formatEventStream('line1\nline2\r\nline3', { 'event': 'msg\ninjected', 'id': 'a\rb' }),
        'event: msginjected\nid: ab\ndata: line1\ndata: line2\ndata: line3\n\n'
    );

    const written = [];
    const heads = [];
    const fakeRes = {
        writeHead(code, headers) {
            heads.push({ code, headers });
        },
        write(chunk) {
            written.push(chunk);
        },
    };
    lCore.writeEventStreamHead(fakeRes);
    lCore.writeEventStream(fakeRes, { 'ok': true }, { 'event': 'done', 'id': '9' });
    lCore.writeEventStreamComment(fakeRes, 'ping\nframe');

    assert.equal(heads.length, 1);
    assert.equal(heads[0].code, 200);
    assert.equal(heads[0].headers['content-type'], 'text/event-stream; charset=utf-8');
    assert.equal(heads[0].headers['cache-control'], 'no-store');
    assert.equal(heads[0].headers['x-accel-buffering'], 'no');
    assert.deepEqual(written, [
        'event: done\nid: 9\ndata: {"ok":true}\n\n',
        ': ping frame\n\n',
    ]);
});
