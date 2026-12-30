[**Documents for @maiyunnet/kebab**](../../index.md)

***

[Documents for @maiyunnet/kebab](../../index.md) / [index](../index.md) / IConfigDb

# Interface: IConfigDb

Defined in: [index.ts:151](https://github.com/maiyunnet/kebab/blob/master/index.ts#L151)

数据库

## Properties

### charset?

> `optional` **charset?**: `string`

Defined in: [index.ts:154](https://github.com/maiyunnet/kebab/blob/master/index.ts#L154)

***

### connectTimeout?

> `optional` **connectTimeout?**: `number`

Defined in: [index.ts:162](https://github.com/maiyunnet/kebab/blob/master/index.ts#L162)

建连超时毫秒数，默认 3000

***

### host

> **host**: `string`

Defined in: [index.ts:152](https://github.com/maiyunnet/kebab/blob/master/index.ts#L152)

***

### name?

> `optional` **name?**: `string`

Defined in: [index.ts:155](https://github.com/maiyunnet/kebab/blob/master/index.ts#L155)

***

### port

> **port**: `number`

Defined in: [index.ts:153](https://github.com/maiyunnet/kebab/blob/master/index.ts#L153)

***

### pwd

> **pwd**: `string`

Defined in: [index.ts:158](https://github.com/maiyunnet/kebab/blob/master/index.ts#L158)

***

### tls?

> `optional` **tls?**: `boolean` \| `ConnectionOptions`

Defined in: [index.ts:160](https://github.com/maiyunnet/kebab/blob/master/index.ts#L160)

TLS 连接模式：省略时 MySQL 与 PGSQL 均优先尝试加密（跳过自签证书校验），服务端不支持 TLS 时自动回退明文；true 强制启用并严格校验证书；对象透传 tls.ConnectionOptions（如 ca、servername、rejectUnauthorized）；false 显式关闭 TLS

***

### user

> **user**: `string`

Defined in: [index.ts:157](https://github.com/maiyunnet/kebab/blob/master/index.ts#L157)
