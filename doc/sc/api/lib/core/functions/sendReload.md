[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / sendReload

# Function: sendReload()

> **sendReload**(`hosts?`): `Promise`\<`Record`\<`string`, \{ `result`: `boolean`; `return`: `string`; \}\>\>

Defined in: [lib/core.ts:790](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L790)

向本机或局域网主进程 RPC 发送 reload 操作，等待回传
主要作用除代码热更新以外的其他情况

## Parameters

### hosts?

`string`[] \| `"config"`

局域网主机列表，config 表示使用全局配置；省略或为空时发送到本机 RPC

## Returns

`Promise`\<`Record`\<`string`, \{ `result`: `boolean`; `return`: `string`; \}\>\>

各主机发送结果
