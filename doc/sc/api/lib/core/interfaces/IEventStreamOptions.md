[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / IEventStreamOptions

# Interface: IEventStreamOptions

Defined in: [lib/core.ts:1929](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1929)

单条 SSE 事件帧选项

## Properties

### event?

> `optional` **event?**: `string`

Defined in: [lib/core.ts:1931](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1931)

可选事件名（对应 event: 字段，自动去除换行）

***

### id?

> `optional` **id?**: `string` \| `number`

Defined in: [lib/core.ts:1933](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1933)

可选事件 ID（对应 id: 字段，供断线续传）

***

### retry?

> `optional` **retry?**: `number`

Defined in: [lib/core.ts:1935](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1935)

可选客户端建议重连毫秒数（对应 retry: 字段）
