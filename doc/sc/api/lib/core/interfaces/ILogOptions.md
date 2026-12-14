[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / ILogOptions

# Interface: ILogOptions

Defined in: [lib/core.ts:1230](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1230)

log 设置的选项

## Properties

### aborted?

> `optional` **aborted?**: `boolean`

Defined in: [lib/core.ts:1252](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1252)

客户端是否中途断开

***

### asyncMs?

> `optional` **asyncMs?**: `number`

Defined in: [lib/core.ts:1250](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1250)

_asyncTask 等响应后收尾耗时（ms）

***

### costMs?

> `optional` **costMs?**: `number`

Defined in: [lib/core.ts:1248](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1248)

响应耗时（ms，不含 _asyncTask 后台等待）

***

### get?

> `optional` **get?**: `Record`\<`string`, `any`\>

Defined in: [lib/core.ts:1240](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1240)

GET 查询参数

***

### headers?

> `optional` **headers?**: `IncomingHttpHeaders`

Defined in: [lib/core.ts:1242](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1242)

请求头

***

### hostname?

> `optional` **hostname?**: `string`

Defined in: [lib/core.ts:1236](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1236)

主机名，用于日志分目录，默认 system

***

### method?

> `optional` **method?**: `string`

Defined in: [lib/core.ts:1244](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1244)

HTTP 请求方法，如 GET、POST

***

### path?

> `optional` **path?**: `string`

Defined in: [lib/core.ts:1232](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1232)

当前请求路径

***

### req?

> `optional` **req?**: `IncomingMessage` \| `Http2ServerRequest` \| `null`

Defined in: [lib/core.ts:1238](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1238)

原始 HTTP 请求对象

***

### rproxy?

> `optional` **rproxy?**: `boolean`

Defined in: [lib/core.ts:1254](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1254)

是否经过反向代理

***

### status?

> `optional` **status?**: `number`

Defined in: [lib/core.ts:1246](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1246)

HTTP 响应状态码

***

### urlFull?

> `optional` **urlFull?**: `string`

Defined in: [lib/core.ts:1234](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1234)

站点完整基础 URL
