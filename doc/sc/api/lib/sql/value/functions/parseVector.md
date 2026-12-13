[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/sql/value](../index.md) / parseVector

# Function: parseVector()

> **parseVector**(`value`): `number`[] \| `null`

Defined in: [lib/sql/value.ts:110](https://github.com/maiyunnet/kebab/blob/master/lib/sql/value.ts#L110)

将 pgvector 文本格式或数值数组解析为 number[]

## Parameters

### value

`unknown`

数据库返回的向量字符串或已有数值数组

## Returns

`number`[] \| `null`

合法向量数组，非合法向量或空值返回 null
