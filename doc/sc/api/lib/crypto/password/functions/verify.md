[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/crypto/password](../index.md) / verify

# Function: verify()

> **verify**(`password`, `encoded`): `Promise`\<`boolean` \| `null`\>

Defined in: [lib/crypto/password.ts:49](https://github.com/maiyunnet/kebab/blob/master/lib/crypto/password.ts#L49)

校验明文密码与 PHC 格式 Argon2id 散列是否匹配

## Parameters

### password

`string`

明文密码

### encoded

`string`

已存储的 PHC 编码串

## Returns

`Promise`\<`boolean` \| `null`\>

true 匹配，false 不匹配或格式非法，null 运行时不支持或计算异常
