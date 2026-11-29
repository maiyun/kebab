[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / ILogOptions

# Interface: ILogOptions

Defined in: [lib/core.ts:1228](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1228)

log 设置的选项

## Properties

### get?

> `optional` **get?**: `Record`\<`string`, `any`\>

Defined in: [lib/core.ts:1238](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1238)

GET 查询参数

***

### headers?

> `optional` **headers?**: `IncomingHttpHeaders`

Defined in: [lib/core.ts:1240](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1240)

请求头

***

### hostname?

> `optional` **hostname?**: `string`

Defined in: [lib/core.ts:1234](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1234)

主机名，用于日志分目录，默认 system

***

### path?

> `optional` **path?**: `string`

Defined in: [lib/core.ts:1230](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1230)

当前请求路径

***

### req?

> `optional` **req?**: `IncomingMessage` \| `Http2ServerRequest` \| `null`

Defined in: [lib/core.ts:1236](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1236)

原始 HTTP 请求对象

***

### urlFull?

> `optional` **urlFull?**: `string`

Defined in: [lib/core.ts:1232](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1232)

站点完整基础 URL
