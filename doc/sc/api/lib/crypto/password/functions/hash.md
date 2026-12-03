[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/crypto/password](../index.md) / hash

# Function: hash()

> **hash**(`password`, `options`): `Promise`\<`string` \| `false`\>

Defined in: [lib/crypto/password.ts:21](https://github.com/maiyunnet/kebab/blob/master/lib/crypto/password.ts#L21)

使用 Argon2id 生成 PHC 格式密码散列

## Parameters

### password

`string`

明文密码

### options

[`IPasswordOptions`](../../interfaces/IPasswordOptions.md)

内存、迭代与并行度参数

## Returns

`Promise`\<`string` \| `false`\>

PHC 编码串；运行时不支持或参数非法时返回 false
