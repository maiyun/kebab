[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / IEventStreamOptions

# Interface: IEventStreamOptions

Defined in: [lib/core.ts:1771](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1771)

单条 SSE 事件帧选项

## Properties

### event?

> `optional` **event?**: `string`

Defined in: [lib/core.ts:1773](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1773)

可选事件名（对应 event: 字段，自动去除换行）

***

### id?

> `optional` **id?**: `string` \| `number`

Defined in: [lib/core.ts:1775](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1775)

可选事件 ID（对应 id: 字段，供断线续传）

***

### retry?

> `optional` **retry?**: `number`

Defined in: [lib/core.ts:1777](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1777)

可选客户端建议重连毫秒数（对应 retry: 字段）
