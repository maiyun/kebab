[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/ai](../index.md) / IError

# Interface: IError

Defined in: [lib/ai.ts:86](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L86)

AI 调用错误详情

## Properties

### aborted?

> `optional` **aborted?**: `boolean`

Defined in: [lib/ai.ts:106](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L106)

是否为调用方主动通过 signal 中止请求（属于正常取消，不写服务端错误日志）

***

### action

> **action**: `"video"` \| `"image"` \| `"response"` \| `"embedding"` \| `"chat"` \| `"poll"`

Defined in: [lib/ai.ts:88](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L88)

触发错误的方法

***

### code

> **code**: `string`

Defined in: [lib/ai.ts:96](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L96)

上游错误码（如 model_not_found、DataInspectionFailed）

***

### message

> **message**: `string`

Defined in: [lib/ai.ts:102](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L102)

错误消息摘要

***

### model?

> `optional` **model?**: `string`

Defined in: [lib/ai.ts:92](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L92)

请求模型名（如可用）

***

### moderated

> **moderated**: `boolean`

Defined in: [lib/ai.ts:104](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L104)

是否为模型服务商内容安全/审核拦截（属于已知业务拦截，不写服务端错误日志）

***

### raw?

> `optional` **raw?**: `unknown`

Defined in: [lib/ai.ts:108](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L108)

上游原始错误体（如有）

***

### requestId

> **requestId**: `string`

Defined in: [lib/ai.ts:100](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L100)

上游请求追踪 ID（x-request-id / request_id）

***

### service

> **service**: [`ESERVICE`](../enumerations/ESERVICE.md)

Defined in: [lib/ai.ts:90](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L90)

服务商

***

### status

> **status**: `number`

Defined in: [lib/ai.ts:94](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L94)

HTTP 状态码，无 HTTP 响应时为 0

***

### type

> **type**: `string`

Defined in: [lib/ai.ts:98](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L98)

上游错误类型（如 invalid_request_error）
