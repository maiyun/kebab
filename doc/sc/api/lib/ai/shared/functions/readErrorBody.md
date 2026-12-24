[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/ai/shared](../index.md) / readErrorBody

# Function: readErrorBody()

> **readErrorBody**(`res`): `Promise`\<`unknown`\>

Defined in: [lib/ai/shared.ts:152](https://github.com/maiyunnet/kebab/blob/master/lib/ai/shared.ts#L152)

读取非 2xx HTTP 响应体，优先按 JSON 解析以便保留结构化错误

## Parameters

### res

`Response`

Fetch 响应对象

## Returns

`Promise`\<`unknown`\>

解析后的错误对象或原始文本
