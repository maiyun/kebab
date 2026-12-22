[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/ai](../index.md) / IError

# Interface: IError

Defined in: [lib/ai.ts:70](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L70)

AI 调用错误详情

## Properties

### aborted?

> `optional` **aborted?**: `boolean`

Defined in: [lib/ai.ts:90](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L90)

是否为调用方主动通过 signal 中止请求（属于正常取消，不写服务端错误日志）

***

### action

> **action**: `"video"` \| `"image"` \| `"response"` \| `"embedding"` \| `"chat"` \| `"poll"`

Defined in: [lib/ai.ts:72](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L72)

触发错误的方法

***

### code

> **code**: `string`

Defined in: [lib/ai.ts:80](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L80)

上游错误码（如 model_not_found、DataInspectionFailed）

***

### message

> **message**: `string`

Defined in: [lib/ai.ts:86](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L86)

错误消息摘要

***

### model?

> `optional` **model?**: `string`

Defined in: [lib/ai.ts:76](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L76)

请求模型名（如可用）

***

### moderated

> **moderated**: `boolean`

Defined in: [lib/ai.ts:88](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L88)

是否为模型服务商内容安全/审核拦截（属于已知业务拦截，不写服务端错误日志）

***

### raw?

> `optional` **raw?**: `unknown`

Defined in: [lib/ai.ts:92](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L92)

上游原始错误体（如有）

***

### requestId

> **requestId**: `string`

Defined in: [lib/ai.ts:84](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L84)

上游请求追踪 ID（x-request-id / request_id）

***

### service

> **service**: [`ESERVICE`](../enumerations/ESERVICE.md)

Defined in: [lib/ai.ts:74](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L74)

服务商

***

### status

> **status**: `number`

Defined in: [lib/ai.ts:78](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L78)

HTTP 状态码，无 HTTP 响应时为 0

***

### type

> **type**: `string`

Defined in: [lib/ai.ts:82](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L82)

上游错误类型（如 invalid_request_error）
