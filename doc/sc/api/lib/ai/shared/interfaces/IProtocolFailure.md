[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/ai/shared](../index.md) / IProtocolFailure

# Interface: IProtocolFailure

Defined in: [lib/ai/shared.ts:26](https://github.com/maiyunnet/kebab/blob/master/lib/ai/shared.ts#L26)

协议适配器的统一失败返回结构

## Properties

### error

> **error**: `unknown`

Defined in: [lib/ai/shared.ts:30](https://github.com/maiyunnet/kebab/blob/master/lib/ai/shared.ts#L30)

原始错误对象、上游 JSON 或错误文本

***

### ok

> **ok**: `false`

Defined in: [lib/ai/shared.ts:28](https://github.com/maiyunnet/kebab/blob/master/lib/ai/shared.ts#L28)

请求是否成功

***

### requestId

> **requestId**: `string`

Defined in: [lib/ai/shared.ts:34](https://github.com/maiyunnet/kebab/blob/master/lib/ai/shared.ts#L34)

上游响应头中的追踪 ID

***

### status

> **status**: `number`

Defined in: [lib/ai/shared.ts:32](https://github.com/maiyunnet/kebab/blob/master/lib/ai/shared.ts#L32)

HTTP 状态码，无响应时为 0
