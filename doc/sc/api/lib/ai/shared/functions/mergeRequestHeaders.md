[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/ai/shared](../index.md) / mergeRequestHeaders

# Function: mergeRequestHeaders()

> **mergeRequestHeaders**(`base`, `extra?`): `Record`\<`string`, `string`\>

Defined in: [lib/ai/shared.ts:97](https://github.com/maiyunnet/kebab/blob/master/lib/ai/shared.ts#L97)

合并协议默认请求头与单次调用传入的自定义请求头

## Parameters

### base

`Record`\<`string`, `string`\>

协议默认请求头（键名小写）

### extra?

`HeadersLike`

调用方在 RequestOptions.headers 中传入的请求头

## Returns

`Record`\<`string`, `string`\>

合并后的请求头映射
