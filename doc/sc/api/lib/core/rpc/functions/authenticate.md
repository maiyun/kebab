[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/core/rpc](../index.md) / authenticate

# Function: authenticate()

> **authenticate**(`req`, `secret`): `false` \| [`IMessage`](../interfaces/IMessage.md)

Defined in: [lib/core/rpc.ts:109](https://github.com/maiyunnet/kebab/blob/master/lib/core/rpc.ts#L109)

校验密钥、方法及距当前时间不超过 5 秒的命令，并登记未使用的 nonce

## Parameters

### req

`IncomingMessage`

请求，使用 URL、方法和 socket IP

### secret

`unknown`

RPC 密钥

## Returns

`false` \| [`IMessage`](../interfaces/IMessage.md)

认证命令；无效或已用 nonce、限速及缓存满时返回 false
