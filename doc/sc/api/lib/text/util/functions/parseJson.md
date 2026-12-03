[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/text/util](../index.md) / parseJson

# Function: parseJson()

> **parseJson**\<`T`\>(`str`): `false` \| `T`

Defined in: [lib/text/util.ts:73](https://github.com/maiyunnet/kebab/blob/master/lib/text/util.ts#L73)

解析 JSON 字符串，超出安全整数范围的整数自动转为 BigInt

## Type Parameters

### T

`T`

## Parameters

### str

`string`

JSON 字符串

## Returns

`false` \| `T`

解析结果；解析失败返回 false
