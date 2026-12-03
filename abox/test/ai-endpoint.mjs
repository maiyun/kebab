import assert from 'node:assert/strict';
import test from 'node:test';
import * as lAi from '../../lib/ai.js';
import { Ctr } from '../../sys/ctr.js';

test('Bailian native requests use the workspace without initializing the OpenAI client', async () => {
    const ctr = new Ctr({
        set: {},
        ai: { ALICN: { endpoint: 'workspace.example', skey: 'test-key' } },
    }, {});
    const requests = [];
    const replies = [
        { output: { choices: [{ message: { content: [{ image: 'https://media.example/image.png' }] } }] } },
        { output: { task_id: 'task', task_status: 'PENDING' } },
        { output: { task_status: 'SUCCEEDED', video_url: 'https://media.example/video.mp4' } },
        { choices: [] },
        { id: 'response' },
        { data: [] },
    ];
    const ai = lAi.get(ctr, {
        service: lAi.ESERVICE.ALICN,
        fetch: async (input, init) => {
            requests.push([init.method, String(input), new Headers(init.headers).get('authorization')]);
            return Response.json(replies.shift());
        },
    });

    assert.equal(ai._link, undefined);
    const image = await ai.image({ model: 'test', prompt: 'test', size: [1280, 720], seed: 1 });
    assert.equal(image.list?.[0].url, 'https://media.example/image.png');
    const video = await ai.video({ model: 'test', prompt: 'test', seed: 1 });
    assert.equal(video.task, 'task');
    const result = await ai.poll({ type: 'video', task: video.task });
    assert.equal(result.status, 'SUCCEEDED');
    assert.equal(ai._link, undefined);

    assert.notEqual(await ai.chat({ model: 'test', messages: [{ role: 'user', content: 'test' }] }), false);
    assert.equal(ai._link, ai.link);
    assert.notEqual(await ai.response({ model: 'test', input: 'test' }), false);
    assert.notEqual(await ai.embedding({ model: 'test', input: 'test' }), false);

    assert.deepEqual(requests, [
        ['POST', 'https://workspace.example/api/v1/services/aigc/multimodal-generation/generation', 'Bearer test-key'],
        ['POST', 'https://workspace.example/api/v1/services/aigc/video-generation/video-synthesis', 'Bearer test-key'],
        ['GET', 'https://workspace.example/api/v1/tasks/task', 'Bearer test-key'],
        ['POST', 'https://workspace.example/compatible-mode/v1/chat/completions', 'Bearer test-key'],
        ['POST', 'https://workspace.example/compatible-mode/v1/responses', 'Bearer test-key'],
        ['POST', 'https://workspace.example/compatible-mode/v1/embeddings', 'Bearer test-key'],
    ]);
});

test('Bailian overrides take precedence and clients are reused only for matching connection options', async () => {
    const config = { endpoint: 'config.example', skey: 'test-key' };
    const requests = [];
    const options = {
        service: lAi.ESERVICE.ALIAS,
        fetch: async input => {
            requests.push(String(input));
            return Response.json({ output: { task_status: 'RUNNING' } });
        },
    };
    const first = lAi.get(config, options);
    const override = { ...options, endpoint: 'override.example' };
    const second = lAi.get(config, override);
    assert.equal(second._link, undefined);
    assert.equal(first.link.baseURL, 'https://config.example/compatible-mode/v1');
    assert.equal(second.link.baseURL, 'https://override.example/compatible-mode/v1');
    assert.notEqual(first.link, second.link);
    assert.equal(lAi.get(config, override).link, second.link);
    assert.equal(lAi.get(config, { ...override, endpoint: ' OVERRIDE.EXAMPLE ' }).link, second.link);
    assert.notEqual(lAi.get(config, { ...override, timeout: 500 }).link, second.link);
    assert.notEqual(lAi.get(config, { ...override, fetch: async (...args) => options.fetch(...args) }).link, second.link);

    await second.poll({ type: 'video', task: 'task' });
    assert.deepEqual(requests, ['https://override.example/api/v1/tasks/task']);
});

test('Bailian rejects missing hosts, schemes and paths through the request error contract', async () => {
    let requests = 0;
    const opts = {
        service: lAi.ESERVICE.ALINE,
        fetch: async () => {
            requests += 1;
            return Response.json({});
        },
    };
    for (const endpoint of [undefined, ' ', 42, 'https://workspace.example', 'workspace.example/compatible-mode/v1']) {
        const ai = lAi.get({ endpoint, skey: 'test-key' }, opts);
        assert.equal(await ai.embedding({ model: 'test', input: 'test' }), false);
        assert.equal(ai.getError()?.action, 'embedding');
        assert.match(ai.getError()?.message, /ai\.ALINE\.endpoint/);
        assert.equal(await ai.poll({ type: 'video', task: 'task' }), false);
        assert.equal(ai.getError()?.action, 'poll');
        assert.match(ai.getError()?.message, /ai\.ALINE\.endpoint/);
    }

    const unconfigured = lAi.get({ endpoint: '', skey: '' }, opts);
    assert.equal(await unconfigured.response({ model: 'test', input: 'test' }), false);
    assert.match(unconfigured.getError()?.message, /ai\.ALINE\.endpoint/);
    const noKey = lAi.get({ endpoint: 'workspace.example', skey: '' }, opts);
    assert.equal(await noKey.response({ model: 'test', input: 'test' }), false);
    assert.equal(noKey.getError()?.message, 'Missing API key');
    assert.equal(requests, 0);
});
