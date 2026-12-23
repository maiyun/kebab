[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / writeEventStream

# Function: writeEventStream()

> **writeEventStream**(`res`, `data`, `opt?`): `void`

Defined in: [lib/core.ts:1977](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1977)

向 SSE 响应写入单条标准事件帧

## Parameters

### res

`Socket` \| `Http2ServerResponse`\<`Http2ServerRequest`\> \| `ServerResponse`\<`IncomingMessage`\>

响应对象或 PassThrough/Socket 流

### data

`string` \| `unknown`[] \| `Record`\<`string`, `unknown`\>

事件载荷

### opt?

[`IEventStreamOptions`](../interfaces/IEventStreamOptions.md)

可选 event / id / retry 字段

## Returns

`void`

无返回值
