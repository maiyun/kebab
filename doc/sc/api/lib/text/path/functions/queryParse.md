[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/text/path](../index.md) / queryParse

# Function: queryParse()

> **queryParse**(`query`): `Record`\<`string`, `string` \| `string`[]\>

Defined in: [lib/text/path.ts:76](https://github.com/maiyunnet/kebab/blob/master/lib/text/path.ts#L76)

解析 URL 查询字符串，重复键合并为数组，避免原型污染

## Parameters

### query

`string`

不含前导 ? 的查询字符串

## Returns

`Record`\<`string`, `string` \| `string`[]\>

键值对象
