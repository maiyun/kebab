[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/s3](../index.md) / IPutObjectItem

# Interface: IPutObjectItem

Defined in: [lib/s3.ts:47](https://github.com/maiyunnet/kebab/blob/master/lib/s3.ts#L47)

批量上传单项

## Properties

### bucket?

> `optional` **bucket?**: `string`

Defined in: [lib/s3.ts:59](https://github.com/maiyunnet/kebab/blob/master/lib/s3.ts#L59)

bucket 名，优先级高于 options.bucket

***

### content

> **content**: `string` \| `Buffer`\<`ArrayBufferLike`\> \| `Readable`

Defined in: [lib/s3.ts:51](https://github.com/maiyunnet/kebab/blob/master/lib/s3.ts#L51)

内容

***

### disposition?

> `optional` **disposition?**: `string`

Defined in: [lib/s3.ts:57](https://github.com/maiyunnet/kebab/blob/master/lib/s3.ts#L57)

content-disposition

***

### key

> **key**: `string`

Defined in: [lib/s3.ts:49](https://github.com/maiyunnet/kebab/blob/master/lib/s3.ts#L49)

对象路径

***

### length?

> `optional` **length?**: `number`

Defined in: [lib/s3.ts:53](https://github.com/maiyunnet/kebab/blob/master/lib/s3.ts#L53)

contentLength，流模式需要设置

***

### type?

> `optional` **type?**: `string`

Defined in: [lib/s3.ts:55](https://github.com/maiyunnet/kebab/blob/master/lib/s3.ts#L55)

content-type，如 application/javascript
