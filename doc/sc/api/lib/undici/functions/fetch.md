[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/undici](../index.md) / fetch

# Function: fetch()

> **fetch**(`input`, `init?`): `Promise`\<`Response`\>

Defined in: [lib/undici.ts:333](https://github.com/maiyunnet/kebab/blob/master/lib/undici.ts#L333)

发起一个完全兼容 fetch 的请求

## Parameters

### input

`string` \| `Request` \| `URL`

请求的 URL 或 Request 对象

### init?

`RequestInit` & `object` = `{}`

增加 mproxy、hosts、family、retry、keepAliveTimeout、reuseTimeout

## Returns

`Promise`\<`Response`\>
