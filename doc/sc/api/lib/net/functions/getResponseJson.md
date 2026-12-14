[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/net](../index.md) / getResponseJson

# Function: getResponseJson()

> **getResponseJson**(`u`, `opt?`): `Promise`\<`any`\>

Defined in: [lib/net.ts:84](https://github.com/maiyunnet/kebab/blob/master/lib/net.ts#L84)

发起 GET 请求并解析 JSON 响应

## Parameters

### u

`string`

网址

### opt?

[`IRequestOptions`](../../undici/interfaces/IRequestOptions.md) = `{}`

选项

## Returns

`Promise`\<`any`\>

JSON 数据，请求失败或解析失败时返回 null
