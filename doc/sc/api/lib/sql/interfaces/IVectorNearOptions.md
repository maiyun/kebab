[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/sql](../index.md) / IVectorNearOptions

# Interface: IVectorNearOptions

Defined in: [lib/sql.ts:53](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L53)

near() 向量相似度检索选项

## Properties

### as?

> `optional` **as?**: `string` \| `false`

Defined in: [lib/sql.ts:57](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L57)

追加到 SELECT 的距离列别名，默认 'distance'；传 false 不追加

***

### maxDistance?

> `optional` **maxDistance?**: `number`

Defined in: [lib/sql.ts:59](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L59)

最大距离阈值，自动追加 WHERE 距离 < maxDistance

***

### metric?

> `optional` **metric?**: [`EVECTOR`](../enumerations/EVECTOR.md) \| `"cosine"` \| `"l2"` \| `"inner"` \| `"l1"`

Defined in: [lib/sql.ts:55](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L55)

距离度量，默认 EVECTOR.COSINE (<=>)

***

### order?

> `optional` **order?**: `boolean`

Defined in: [lib/sql.ts:61](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L61)

是否追加 ORDER BY 距离 ASC（用于命中 HNSW 索引），默认 true
