[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / sendRestart

# Function: sendRestart()

> **sendRestart**(`hosts?`): `Promise`\<`Record`\<`string`, \{ `result`: `boolean`; `return`: `string`; \}\>\>

Defined in: [lib/core.ts:890](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L890)

向本机或局域网主进程 RPC 发送 restart 操作，停止监听并启动新进程，老进程在连接全部断开后自行销毁
主要用作不间断的代码热更新

## Parameters

### hosts?

`string`[] \| `"config"`

局域网主机列表，config 表示使用全局配置；省略或为空时发送到本机 RPC

## Returns

`Promise`\<`Record`\<`string`, \{ `result`: `boolean`; `return`: `string`; \}\>\>

各主机发送结果
