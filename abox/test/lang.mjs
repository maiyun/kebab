import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getCodeByAccept } from '../../lib/lang.js';

test('matches Chinese language markers in map order', () => {
    for (const [accept, expected] of [
        ['zh', 'sc'], ['zh-CN', 'sc'], ['zh-SG', 'sc'], ['zh-Hans', 'sc'], ['zh-Hant', 'tc'],
        ['zh-HK', 'tc'], ['zh-MO', 'tc'], ['zh-TW', 'tc'], ['ZH-hAnT-tW', 'tc'],
        ['zh-Hans-HK', 'sc'], ['zh-Hant-CN', 'tc'], ['zh-Hant-x-hk', 'tc'],
        ['zh-Hant,zh-CN;q=0.8', 'tc'], ['zh-Hans,zh-TW;q=0.8', 'sc'],
        ['zh-HK,zh-CN;q=0.8', 'tc'], ['zh,zh-TW;q=0.8', 'tc'],
        ['en-US', 'en'], ['ja-JP', 'ja'], ['*', 'sc'],
    ]) {
        assert.equal(getCodeByAccept(accept), expected, accept);
    }
});
