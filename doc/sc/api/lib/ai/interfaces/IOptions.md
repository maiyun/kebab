[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/ai](../index.md) / IOptions

# Interface: IOptions

Defined in: [lib/ai.ts:70](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L70)

选项

## Properties

### endpoint?

> `optional` **endpoint?**: `string`

Defined in: [lib/ai.ts:76](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L76)

覆盖配置的接入点。百炼只填 API Host（域名）

***

### fetch?

> `optional` **fetch?**: (`input`, `init?`) => `Promise`\<`Response`\>

Defined in: [lib/ai.ts:80](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L80)

自定义 fetch 函数

#### Parameters

##### input

`string` \| `Request` \| `URL`

##### init?

`RequestInit`

#### Returns

`Promise`\<`Response`\>

***

### protocol?

> `optional` **protocol?**: [`EPROTOCOL`](../enumerations/EPROTOCOL.md)

Defined in: [lib/ai.ts:74](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L74)

接口协议，不传时按服务商使用默认协议

***

### secretKey?

> `optional` **secretKey?**: `string`

Defined in: [lib/ai.ts:78](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L78)

密钥

***

### service

> **service**: [`ESERVICE`](../enumerations/ESERVICE.md)

Defined in: [lib/ai.ts:72](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L72)

服务商 -

***

### timeout?

> `optional` **timeout?**: `number`

Defined in: [lib/ai.ts:82](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L82)

请求超时，毫秒
