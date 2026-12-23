[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / sendInd

# Function: sendInd()

> **sendInd**(`name`, `action?`, `hosts?`): `Promise`\<`Record`\<`string`, \{ `result`: `boolean`; `return`: `string`; \}\>\>

Defined in: [lib/core.ts:1009](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1009)

向本机或局域网主进程 RPC 发送托管 ind 控制命令（start / stop / restart）

## Parameters

### name

`string`

ind 目录名

### action?

[`TIndAction`](../type-aliases/TIndAction.md) = `'restart'`

控制动作，默认 restart

### hosts?

`string`[] \| `"config"`

局域网主机列表，config 表示使用全局配置；省略或为空时发送到本机 RPC

## Returns

`Promise`\<`Record`\<`string`, \{ `result`: `boolean`; `return`: `string`; \}\>\>

各主机执行结果
