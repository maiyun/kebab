[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / writeEventStreamComment

# Function: writeEventStreamComment()

> **writeEventStreamComment**(`res`, `comment?`): `void`

Defined in: [lib/core.ts:1833](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1833)

向 SSE 响应写入注释保活心跳帧（`: <comment>\n\n`）

## Parameters

### res

`Socket` \| `Http2ServerResponse`\<`Http2ServerRequest`\> \| `ServerResponse`\<`IncomingMessage`\>

响应对象或 Socket

### comment?

`string` = `'ping'`

注释文本，默认 `'ping'`（自动去除换行）

## Returns

`void`

无返回值
