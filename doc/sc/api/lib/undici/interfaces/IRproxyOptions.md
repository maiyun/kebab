[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/undici](../index.md) / IRproxyOptions

# Interface: IRproxyOptions

Defined in: [lib/undici.ts:1083](https://github.com/maiyunnet/kebab/blob/master/lib/undici.ts#L1083)

反向代理请求的传入参数选项

## Extends

- [`IProxyHeaderOptions`](../proxy/interfaces/IProxyHeaderOptions.md)

## Properties

### body?

> `optional` **body?**: `string` \| `Buffer`\<`ArrayBufferLike`\> \| `Readable`

Defined in: [lib/undici.ts:1111](https://github.com/maiyunnet/kebab/blob/master/lib/undici.ts#L1111)

手动传入请求体（优先于原始 req 流），用于 req 流已消费后仍需转发 body 的场景

***

### family?

> `optional` **family?**: `4` \| `6`

Defined in: [lib/undici.ts:1093](https://github.com/maiyunnet/kebab/blob/master/lib/undici.ts#L1093)

强制使用的 IP 协议族，4 为 IPv4，6 为 IPv6；不传则由系统/Node 默认决定

***

### filter?

> `optional` **filter?**: (`h`) => `boolean`

Defined in: [lib/undici.ts:1101](https://github.com/maiyunnet/kebab/blob/master/lib/undici.ts#L1101)

过滤 header，返回 true 则留下

#### Parameters

##### h

`string`

#### Returns

`boolean`

***

### follow?

> `optional` **follow?**: `number`

Defined in: [lib/undici.ts:1087](https://github.com/maiyunnet/kebab/blob/master/lib/undici.ts#L1087)

追踪 location 次数，0 为不追踪，默认为 0

***

### headers?

> `optional` **headers?**: [`THttpHeaders`](../type-aliases/THttpHeaders.md)

Defined in: [lib/undici.ts:1095](https://github.com/maiyunnet/kebab/blob/master/lib/undici.ts#L1095)

自定义请求头

***

### hosts?

> `optional` **hosts?**: `string` \| `Record`\<`string`, `string`\>

Defined in: [lib/undici.ts:1089](https://github.com/maiyunnet/kebab/blob/master/lib/undici.ts#L1089)

自定义 host 映射，如 {'www.maiyun.net': '127.0.0.1'}，或全部映射到一个 host

***

### keepAliveTimeout?

> `optional` **keepAliveTimeout?**: `number`

Defined in: [lib/undici.ts:1097](https://github.com/maiyunnet/kebab/blob/master/lib/undici.ts#L1097)

空闲连接允许复用的最长秒数；非正数或无效值按未设置处理；默认无服务端提示时为 4 秒，有提示时采用提示值减 2 秒且最多 600 秒

***

### local?

> `optional` **local?**: `string`

Defined in: [lib/undici.ts:1091](https://github.com/maiyunnet/kebab/blob/master/lib/undici.ts#L1091)

使用的本地网卡 IP

***

### mproxy?

> `optional` **mproxy?**: `object`

Defined in: [lib/undici.ts:1103](https://github.com/maiyunnet/kebab/blob/master/lib/undici.ts#L1103)

正向 mproxy 代理，url 如 https://xxx/abc

#### auth

> **auth**: `string`

#### data?

> `optional` **data?**: `any`

#### hosts?

> `optional` **hosts?**: `string` \| `Record`\<`string`, `string`\>

落地端自定义 host 映射，如 {'www.maiyun.net': '127.0.0.1'}，或全部映射到一个 host

#### url

> **url**: `string`

***

### proxyMode?

> `optional` **proxyMode?**: `"reverse"` \| `"request"` \| `"passthrough"`

Defined in: [lib/undici/proxy.ts:20](https://github.com/maiyunnet/kebab/blob/master/lib/undici/proxy.ts#L20)

默认 passthrough 透传；request 使用目标 Host 并清理代理来源头；reverse 保留外部 Host 并生成来源头
passthrough 使用目标 Host，保留通过基础过滤的来路头，不自动生成来源头。
request/reverse 均清理传入的 Forwarded、X-Forwarded-*、Via、X-Real-IP 及 CDN 来源头。
reverse 的协议和 IP 仅取实际连接，不信任来路代理头；可信代理信息由业务验证后通过 headers 覆盖。

#### Inherited from

[`IProxyHeaderOptions`](../proxy/interfaces/IProxyHeaderOptions.md).[`proxyMode`](../proxy/interfaces/IProxyHeaderOptions.md#proxymode)

***

### querys?

> `optional` **querys?**: `Record`\<`string`, `any`\>

Defined in: [lib/undici.ts:1113](https://github.com/maiyunnet/kebab/blob/master/lib/undici.ts#L1113)

自定义 GET 查询参数，传入后直接替换代理目标 URL 的整个 query string

***

### reuse?

> `optional` **reuse?**: `string` \| `Agent` \| `ProxyAgent`

Defined in: [lib/undici.ts:1115](https://github.com/maiyunnet/kebab/blob/master/lib/undici.ts#L1115)

默认为 default

***

### reuseTimeout?

> `optional` **reuseTimeout?**: `number`

Defined in: [lib/undici.ts:1099](https://github.com/maiyunnet/kebab/blob/master/lib/undici.ts#L1099)

连接建立后允许承接新请求的最长秒数；非正数或无效值按未设置处理；达到后不再复用但不会中断在途请求，默认不限制

***

### timeout?

> `optional` **timeout?**: `number`

Defined in: [lib/undici.ts:1085](https://github.com/maiyunnet/kebab/blob/master/lib/undici.ts#L1085)

秒数，默认 300 秒
