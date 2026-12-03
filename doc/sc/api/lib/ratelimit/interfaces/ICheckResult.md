[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/ratelimit](../index.md) / ICheckResult

# Interface: ICheckResult

Defined in: [lib/ratelimit.ts:25](https://github.com/maiyunnet/kebab/blob/master/lib/ratelimit.ts#L25)

限速检查结果

## Properties

### allowed

> **allowed**: `boolean`

Defined in: [lib/ratelimit.ts:27](https://github.com/maiyunnet/kebab/blob/master/lib/ratelimit.ts#L27)

是否允许通过

***

### limit

> **limit**: `number`

Defined in: [lib/ratelimit.ts:31](https://github.com/maiyunnet/kebab/blob/master/lib/ratelimit.ts#L31)

总限额

***

### remaining

> **remaining**: `number`

Defined in: [lib/ratelimit.ts:29](https://github.com/maiyunnet/kebab/blob/master/lib/ratelimit.ts#L29)

当前剩余可用次数

***

### reset

> **reset**: `number`

Defined in: [lib/ratelimit.ts:33](https://github.com/maiyunnet/kebab/blob/master/lib/ratelimit.ts#L33)

预计恢复额度的 Unix 秒，滑动窗口按此后没有新请求估算

***

### unavailable?

> `optional` **unavailable?**: `true`

Defined in: [lib/ratelimit.ts:35](https://github.com/maiyunnet/kebab/blob/master/lib/ratelimit.ts#L35)

Redis 无法检查限额时为 true
