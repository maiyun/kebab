[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/undici/proxy](../index.md) / filterProxyHeaders

# Function: filterProxyHeaders()

> **filterProxyHeaders**(`headers`, `res?`, `filter?`): `Record`\<`string`, `string` \| `string`[]\>

Defined in: [lib/undici/proxy.ts:52](https://github.com/maiyunnet/kebab/blob/master/lib/undici/proxy.ts#L52)

过滤代理请求或响应的基础头部，不处理来源信息

## Parameters

### headers

`IncomingHttpHeaders` \| `IncomingHttpHeaders` \| [`THttpHeaders`](../../type-aliases/THttpHeaders.md)

待过滤的头部

### res?

`Http2ServerResponse`\<`Http2ServerRequest`\> \| `ServerResponse`\<`IncomingMessage`\>

传入时直接设置响应头并返回空对象，响应头已发送时不再写入

### filter?

(`h`) => `boolean`

业务过滤，返回 true 则保留

## Returns

`Record`\<`string`, `string` \| `string`[]\>

过滤后的头部，不修改输入
