[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/core/rpc](../index.md) / reject

# Function: reject()

> **reject**(`req`): `boolean`

Defined in: [lib/core/rpc.ts:162](https://github.com/maiyunnet/kebab/blob/master/lib/core/rpc.ts#L162)

记录 socket IP 的失败次数

## Parameters

### req

`IncomingMessage`

被拒绝的请求

## Returns

`boolean`

每个限速窗口仅首次失败返回 true，供审计
