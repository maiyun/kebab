[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/ai/shared](../index.md) / IProtocolContext

# Interface: IProtocolContext

Defined in: [lib/ai/shared.ts:12](https://github.com/maiyunnet/kebab/blob/master/lib/ai/shared.ts#L12)

协议适配器发起请求所需的连接上下文

## Properties

### endpoint

> **endpoint**: `string`

Defined in: [lib/ai/shared.ts:14](https://github.com/maiyunnet/kebab/blob/master/lib/ai/shared.ts#L14)

服务商接入点基础地址

***

### fetch

> **fetch**: (`input`, `init?`) => `Promise`\<`Response`\>

Defined in: [lib/ai/shared.ts:18](https://github.com/maiyunnet/kebab/blob/master/lib/ai/shared.ts#L18)

HTTP 请求实现（默认使用原生 fetch，可通过 opt.fetch 传入包装后的 lUndici.fetch 等自定义实现）

#### Parameters

##### input

`string` \| `Request` \| `URL`

##### init?

`RequestInit`

#### Returns

`Promise`\<`Response`\>

***

### requestOptions?

> `optional` **requestOptions?**: `RequestOptions`

Defined in: [lib/ai/shared.ts:22](https://github.com/maiyunnet/kebab/blob/master/lib/ai/shared.ts#L22)

单次调用传入的请求选项

***

### secretKey

> **secretKey**: `string`

Defined in: [lib/ai/shared.ts:16](https://github.com/maiyunnet/kebab/blob/master/lib/ai/shared.ts#L16)

鉴权密钥

***

### timeout?

> `optional` **timeout?**: `number`

Defined in: [lib/ai/shared.ts:20](https://github.com/maiyunnet/kebab/blob/master/lib/ai/shared.ts#L20)

默认请求超时时间，单位毫秒
