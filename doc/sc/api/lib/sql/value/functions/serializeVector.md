[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/sql/value](../index.md) / serializeVector

# Function: serializeVector()

> **serializeVector**(`value`): `string` \| `null`

Defined in: [lib/sql/value.ts:93](https://github.com/maiyunnet/kebab/blob/master/lib/sql/value.ts#L93)

校验并序列化数值向量为 pgvector 文本格式，如 [0.1,0.2]

## Parameters

### value

`unknown`

待序列化的向量数组

## Returns

`string` \| `null`

合法时返回 pgvector 文本字符串，否则返回 null
