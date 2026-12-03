[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/ratelimit](../index.md) / ICheckOptions

# Interface: ICheckOptions

Defined in: [lib/ratelimit.ts:13](https://github.com/maiyunnet/kebab/blob/master/lib/ratelimit.ts#L13)

限速检查选项

## Properties

### failClosed?

> `optional` **failClosed?**: `boolean`

Defined in: [lib/ratelimit.ts:21](https://github.com/maiyunnet/kebab/blob/master/lib/ratelimit.ts#L21)

Redis 无法检查时是否拒绝请求，默认 false（放行）

***

### max?

> `optional` **max?**: `number`

Defined in: [lib/ratelimit.ts:17](https://github.com/maiyunnet/kebab/blob/master/lib/ratelimit.ts#L17)

窗口内最大请求数，默认 60

***

### pre?

> `optional` **pre?**: `string`

Defined in: [lib/ratelimit.ts:19](https://github.com/maiyunnet/kebab/blob/master/lib/ratelimit.ts#L19)

key 前缀，默认 rl:

***

### window?

> `optional` **window?**: `number`

Defined in: [lib/ratelimit.ts:15](https://github.com/maiyunnet/kebab/blob/master/lib/ratelimit.ts#L15)

窗口时间（秒），默认 60
