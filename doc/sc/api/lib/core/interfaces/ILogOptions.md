[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / ILogOptions

# Interface: ILogOptions

Defined in: [lib/core.ts:1388](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1388)

log 设置的选项

## Properties

### aborted?

> `optional` **aborted?**: `boolean`

Defined in: [lib/core.ts:1410](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1410)

客户端是否中途断开

***

### asyncMs?

> `optional` **asyncMs?**: `number`

Defined in: [lib/core.ts:1408](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1408)

_asyncTask 等响应后收尾耗时（ms）

***

### costMs?

> `optional` **costMs?**: `number`

Defined in: [lib/core.ts:1406](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1406)

响应耗时（ms，不含 _asyncTask 后台等待）

***

### get?

> `optional` **get?**: `Record`\<`string`, `any`\>

Defined in: [lib/core.ts:1398](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1398)

GET 查询参数

***

### headers?

> `optional` **headers?**: `IncomingHttpHeaders`

Defined in: [lib/core.ts:1400](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1400)

请求头

***

### hostname?

> `optional` **hostname?**: `string`

Defined in: [lib/core.ts:1394](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1394)

主机名，用于日志分目录，默认 system

***

### method?

> `optional` **method?**: `string`

Defined in: [lib/core.ts:1402](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1402)

HTTP 请求方法，如 GET、POST

***

### path?

> `optional` **path?**: `string`

Defined in: [lib/core.ts:1390](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1390)

当前请求路径

***

### req?

> `optional` **req?**: `IncomingMessage` \| `Http2ServerRequest` \| `null`

Defined in: [lib/core.ts:1396](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1396)

原始 HTTP 请求对象

***

### rproxy?

> `optional` **rproxy?**: `boolean`

Defined in: [lib/core.ts:1412](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1412)

是否经过反向代理

***

### status?

> `optional` **status?**: `number`

Defined in: [lib/core.ts:1404](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1404)

HTTP 响应状态码

***

### urlFull?

> `optional` **urlFull?**: `string`

Defined in: [lib/core.ts:1392](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1392)

站点完整基础 URL
