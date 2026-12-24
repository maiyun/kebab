[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/ai/anthropic](../index.md) / callResponse

# Function: callResponse()

> **callResponse**(`ctx`, `body`): `Promise`\<[`TProtocolResult`](../../shared/type-aliases/TProtocolResult.md)\<`Response` \| `AsyncIterable`\<`ResponseStreamEvent`, `any`, `any`\>\>\>

Defined in: [lib/ai/anthropic.ts:95](https://github.com/maiyunnet/kebab/blob/master/lib/ai/anthropic.ts#L95)

通过 Anthropic Messages 原生 REST 协议（/v1/messages）执行 Responses API 请求
启用最新 Adaptive Thinking（thinking.type = 'adaptive' + output_config.effort），
并自动捕获与原样回放多轮工具调用所需的 thinking / redacted_thinking 签名块。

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
