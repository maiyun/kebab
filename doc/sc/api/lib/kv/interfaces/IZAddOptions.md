[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/kv](../index.md) / IZAddOptions

# Interface: IZAddOptions

Defined in: [lib/kv.ts:1542](https://github.com/maiyunnet/kebab/blob/master/lib/kv.ts#L1542)

ZADD 选项

## Properties

### CH?

> `optional` **CH?**: `boolean`

Defined in: [lib/kv.ts:1548](https://github.com/maiyunnet/kebab/blob/master/lib/kv.ts#L1548)

返回值改为受影响总数（新增 + 分数变化的成员数），默认仅返回新增成员数

***

### comparison?

> `optional` **comparison?**: `"GT"` \| `"LT"`

Defined in: [lib/kv.ts:1546](https://github.com/maiyunnet/kebab/blob/master/lib/kv.ts#L1546)

分数比较条件：GT 仅新分数大于旧分数时更新，LT 仅新分数小于旧分数时更新（不影响新增成员）

***

### condition?

> `optional` **condition?**: `"NX"` \| `"XX"`

Defined in: [lib/kv.ts:1544](https://github.com/maiyunnet/kebab/blob/master/lib/kv.ts#L1544)

写入条件：NX 仅添加不存在的成员，XX 仅更新已存在的成员

***

### INCR?

> `optional` **INCR?**: `boolean`

Defined in: [lib/kv.ts:1550](https://github.com/maiyunnet/kebab/blob/master/lib/kv.ts#L1550)

改为在原分数上累加（类似 ZINCRBY，仅支持单个成员），返回更新后的新分数
