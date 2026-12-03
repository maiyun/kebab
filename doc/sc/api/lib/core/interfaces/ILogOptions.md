[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / ILogOptions

# Interface: ILogOptions

Defined in: [lib/core.ts:1238](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1238)

log 设置的选项

## Properties

### get?

> `optional` **get?**: `Record`\<`string`, `any`\>

Defined in: [lib/core.ts:1248](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1248)

GET 查询参数

***

### headers?

> `optional` **headers?**: `IncomingHttpHeaders`

Defined in: [lib/core.ts:1250](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1250)

请求头

***

### hostname?

> `optional` **hostname?**: `string`

Defined in: [lib/core.ts:1244](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1244)

主机名，用于日志分目录，默认 system

***

### path?

> `optional` **path?**: `string`

Defined in: [lib/core.ts:1240](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1240)

当前请求路径

***

### req?

> `optional` **req?**: `IncomingMessage` \| `Http2ServerRequest` \| `null`

Defined in: [lib/core.ts:1246](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1246)

原始 HTTP 请求对象

***

### urlFull?

> `optional` **urlFull?**: `string`

Defined in: [lib/core.ts:1242](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1242)

站点完整基础 URL
