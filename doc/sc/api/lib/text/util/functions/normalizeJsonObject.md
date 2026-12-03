[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/text/util](../index.md) / normalizeJsonObject

# Function: normalizeJsonObject()

> **normalizeJsonObject**(`value`): `false` \| [`IJsonObject`](../../interfaces/IJsonObject.md)

Defined in: [lib/text/util.ts:106](https://github.com/maiyunnet/kebab/blob/master/lib/text/util.ts#L106)

校验并深拷贝为键名有序的无原型纯 JSON 对象
拒绝非普通对象、循环引用、Symbol 键、访问器属性、非有限数值与数组稀疏属性。

## Parameters

### value

`unknown`

待校验值

## Returns

`false` \| [`IJsonObject`](../../interfaces/IJsonObject.md)

规范化后的无原型对象；不合法返回 false
