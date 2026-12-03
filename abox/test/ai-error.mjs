import test from 'node:test';
import assert from 'node:assert/strict';
import * as lAi from '../../lib/ai.js';

test('Ai.response records structured OpenAI APIError and clears on next success', async () => {
    let callCount = 0;
    const mockFetch = async () => {
        callCount += 1;
        if (callCount === 1) {
            return new Response(JSON.stringify({
                'error': {
                    'message': 'The model `Qwen3.8-Flash` does not exist',
                    'type': 'invalid_request_error',
                    'code': 'model_not_found',
                },
            }), {
                'status': 404,
                'headers': {
                    'content-type': 'application/json',
                    'x-request-id': 'req_test_404_abc',
                },
            });
        }
        return new Response(JSON.stringify({
            'id': 'resp_ok_1',
            'object': 'response',
            'output': [],
            'output_text': 'ok',
        }), {
            'status': 200,
            'headers': {
                'content-type': 'application/json',
                'x-request-id': 'req_test_200_xyz',
            },
        });
    };

    const ai = lAi.get({ 'skey': 'test-key-err-1', 'endpoint': 'workspace.example' }, {
        'service': lAi.ESERVICE.ALICN,
        'secretKey': 'test-key-err-1',
        'fetch': mockFetch,
    });

    assert.equal(ai.getError(), null);

    const failRes = await ai.response({
        'model': 'Qwen3.8-Flash',
        'input': 'hi',
    });
    assert.equal(failRes, false);

    const err = ai.getError();
    assert.ok(err);
    assert.equal(err.action, 'response');
    assert.equal(err.service, lAi.ESERVICE.ALICN);
    assert.equal(err.model, 'Qwen3.8-Flash');
    assert.equal(err.status, 404);
    assert.equal(err.code, 'model_not_found');
    assert.equal(err.type, 'invalid_request_error');
    assert.equal(err.requestId, 'req_test_404_abc');
    assert.equal(err.moderated, false);
    assert.match(err.message, /does not exist/);

    const okRes = await ai.response({
        'model': 'qwen3.8-flash',
        'input': 'hi',
    });
    assert.ok(okRes !== false);
    assert.equal(ai.getError(), null);
});

test('Ai.image records DashScope JSON error with request_id', async () => {
    const mockFetch = async () => new Response(JSON.stringify({
        'code': 'DataInspectionFailed',
        'message': 'Input data may contain inappropriate content.',
        'request_id': 'ds_req_998877',
    }), {
        'status': 400,
        'headers': {
            'content-type': 'application/json',
        },
    });

    const ai = lAi.get({ 'skey': 'test-key-err-2', 'endpoint': 'workspace.example' }, {
        'service': lAi.ESERVICE.ALICN,
        'secretKey': 'test-key-err-2',
        'fetch': mockFetch,
    });

    const res = await ai.image({
        'model': 'qwen-image-3.0',
        'prompt': 'test',
        'size': [1024, 1024],
    });
    assert.equal(res, false);

    const err = ai.getError();
    assert.ok(err);
    assert.equal(err.action, 'image');
    assert.equal(err.model, 'qwen-image-3.0');
    assert.equal(err.status, 400);
    assert.equal(err.code, 'DataInspectionFailed');
    assert.equal(err.requestId, 'ds_req_998877');
    assert.equal(err.moderated, true);
    assert.match(err.message, /inappropriate content/);
});

test('Ai.response marks OpenAI/Azure content_filter and Volcengine SensitiveContentDetected as moderated', async () => {
    const cases = [
        {
            'service': lAi.ESERVICE.AZURE,
            'key': 'test-key-mod-azure',
            'body': {
                'error': {
                    'message': 'The response was filtered due to the prompt triggering Azure OpenAI\'s content management policy.',
                    'type': 'invalid_request_error',
                    'code': 'content_filter',
                    'innererror': { 'code': 'ResponsibleAIPolicyViolation' },
                },
            },
        },
        {
            'service': lAi.ESERVICE.VOLCN,
            'key': 'test-key-mod-vol',
            'body': {
                'error': {
                    'message': 'The request failed because the input text may contain sensitive information.',
                    'type': 'BadRequest',
                    'code': 'SensitiveContentDetected',
                },
            },
        },
    ];
    for (const c of cases) {
        const ai = lAi.get({ 'skey': c.key }, {
            'service': c.service,
            'secretKey': c.key,
            'fetch': async () => new Response(JSON.stringify(c.body), {
                'status': 400,
                'headers': { 'content-type': 'application/json', 'x-request-id': 'req_mod_1' },
            }),
        });
        const res = await ai.response({ 'model': 'test-model', 'input': 'hi' });
        assert.equal(res, false);
        const err = ai.getError();
        assert.ok(err);
        assert.equal(err.moderated, true);
        assert.equal(err.requestId, 'req_mod_1');
    }
});

test('Ai.poll records local validation error for unsupported service', async () => {
    const ai = lAi.get({ 'skey': 'test-key-err-3' }, {
        'service': lAi.ESERVICE.OFOX,
        'secretKey': 'test-key-err-3',
    });

    const res = await ai.poll({
        'type': 'video',
        'task': 'task_123',
    });
    assert.equal(res, false);

    const err = ai.getError();
    assert.ok(err);
    assert.equal(err.action, 'poll');
    assert.equal(err.service, lAi.ESERVICE.OFOX);
    assert.equal(err.status, 0);
    assert.equal(err.message, 'Unsupported service');
});
