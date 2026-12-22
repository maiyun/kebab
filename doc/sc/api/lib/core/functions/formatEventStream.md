[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / formatEventStream

# Function: formatEventStream()

> **formatEventStream**(`data`, `opt?`): `string`

Defined in: [lib/core.ts:1787](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1787)

按 WHATWG Server-Sent Events 协议格式化单条事件帧
对象与数组自动 JSON 序列化；字符串按行拆分为多条 `data:`，并剥离 event/id 中的换行防止帧注入。

## Parameters

### data

`string` \| `unknown`[] \| `Record`\<`string`, `unknown`\>

事件载荷（字符串或可 JSON 序列化的值）

### opt?

[`IEventStreamOptions`](../interfaces/IEventStreamOptions.md)

可选 event / id / retry 字段

## Returns

`string`

以双换行结尾的标准 SSE 文本帧
