[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/text/util](../index.md) / redact

# Function: redact()

> **redact**(`value`, `secrets`, `replacement`, `encoded`): `string`

Defined in: [lib/text/util.ts:24](https://github.com/maiyunnet/kebab/blob/master/lib/text/util.ts#L24)

将文本中出现的敏感值替换为占位串，可选同时匹配 JSON 转义和 URI 编码形式

## Parameters

### value

`string`

待脱敏文本

### secrets

readonly `string`[]

敏感值列表

### replacement

`string`

替换后的占位文本

### encoded

`boolean`

是否同时匹配 JSON 转义与 URI 编码后的敏感值

## Returns

`string`

脱敏后的文本
