[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/ai/anthropic](../index.md) / callResponse

# Function: callResponse()

> **callResponse**(`ctx`, `body`): `Promise`\<[`TProtocolResult`](../../shared/type-aliases/TProtocolResult.md)\<`Response` \| `AsyncIterable`\<`ResponseStreamEvent`, `any`, `any`\>\>\>

Defined in: lib/ai/anthropic.ts:79

通过 Anthropic Messages 原生 REST 协议执行 Responses API 请求
同时支持非流式与 SSE 流式；流式调用在 HTTP 建连失败时直接返回失败结果。

## Parameters

### ctx

[`IProtocolContext`](../../shared/interfaces/IProtocolContext.md)

协议连接上下文

### body

`ResponseCreateParams`

OpenAI Responses API 请求体

## Returns

`Promise`\<[`TProtocolResult`](../../shared/type-aliases/TProtocolResult.md)\<`Response` \| `AsyncIterable`\<`ResponseStreamEvent`, `any`, `any`\>\>\>

成功返回归一化响应对象或流事件迭代器，失败返回结构化错误
