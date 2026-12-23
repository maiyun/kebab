[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / getIndStatus

# Function: getIndStatus()

> **getIndStatus**(`hosts?`): `Promise`\<`Record`\<`string`, \{ `error?`: `string`; `list`: [`IIndStatus`](../interfaces/IIndStatus.md)[]; `result`: `boolean`; \}\>\>

Defined in: [lib/core.ts:1051](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1051)

向本机或局域网主进程 RPC 查询托管 ind 的实时运行状态

## Parameters

### hosts?

`string`[] \| `"config"`

局域网主机列表，config 表示使用全局配置；省略或为空时查询本机 RPC

## Returns

`Promise`\<`Record`\<`string`, \{ `error?`: `string`; `list`: [`IIndStatus`](../interfaces/IIndStatus.md)[]; `result`: `boolean`; \}\>\>

各主机返回的托管 ind 状态列表
