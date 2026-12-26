[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/sql](../index.md) / parseVector

# Function: parseVector()

> **parseVector**(`val`): `number`[] \| `null`

Defined in: [lib/sql.ts:2143](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L2143)

将 pgvector 文本格式或数值数组解析为 number[]

## Parameters

### val

`unknown`

数据库返回的向量字符串或已有数值数组

## Returns

`number`[] \| `null`

合法向量数组，非合法向量或空值返回 null
