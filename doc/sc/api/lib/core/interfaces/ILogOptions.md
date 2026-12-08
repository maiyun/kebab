[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / ILogOptions

# Interface: ILogOptions

Defined in: [lib/core.ts:1259](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1259)

log 设置的选项

## Properties

### aborted?

> `optional` **aborted?**: `boolean`

Defined in: [lib/core.ts:1281](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1281)

客户端是否中途断开

***

### asyncMs?

> `optional` **asyncMs?**: `number`

Defined in: [lib/core.ts:1279](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1279)

_asyncTask 等响应后收尾耗时（ms）

***

### costMs?

> `optional` **costMs?**: `number`

Defined in: [lib/core.ts:1277](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1277)

响应耗时（ms，不含 _asyncTask 后台等待）

***

### get?

> `optional` **get?**: `Record`\<`string`, `any`\>

Defined in: [lib/core.ts:1269](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1269)

GET 查询参数

***

### headers?

> `optional` **headers?**: `IncomingHttpHeaders`

Defined in: [lib/core.ts:1271](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1271)

请求头

***

### hostname?

> `optional` **hostname?**: `string`

Defined in: [lib/core.ts:1265](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1265)

主机名，用于日志分目录，默认 system

***

### method?

> `optional` **method?**: `string`

Defined in: [lib/core.ts:1273](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1273)

HTTP 请求方法，如 GET、POST

***

### path?

> `optional` **path?**: `string`

Defined in: [lib/core.ts:1261](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1261)

当前请求路径

***

### req?

> `optional` **req?**: `IncomingMessage` \| `Http2ServerRequest` \| `null`

Defined in: [lib/core.ts:1267](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1267)

原始 HTTP 请求对象

***

### rproxy?

> `optional` **rproxy?**: `boolean`

Defined in: [lib/core.ts:1283](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1283)

是否经过反向代理

***

### status?

> `optional` **status?**: `number`

Defined in: [lib/core.ts:1275](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1275)

HTTP 响应状态码

***

### urlFull?

> `optional` **urlFull?**: `string`

Defined in: [lib/core.ts:1263](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1263)

站点完整基础 URL
