[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/ai/shared](../index.md) / readSseEvents

# Function: readSseEvents()

> **readSseEvents**(`body`): `AsyncGenerator`\<[`ISseEvent`](../interfaces/ISseEvent.md)\>

Defined in: [lib/ai/shared.ts:279](https://github.com/maiyunnet/kebab/blob/master/lib/ai/shared.ts#L279)

按 WHATWG SSE 规范逐帧解析二进制响应流

## Parameters

### body

`ReadableStream`\<`Uint8Array`\<`ArrayBufferLike`\>\>

Fetch 响应体的 ReadableStream

## Returns

`AsyncGenerator`\<[`ISseEvent`](../interfaces/ISseEvent.md)\>

异步迭代的 SSE 帧序列
