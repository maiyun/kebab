[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / ICookieOptions

# Interface: ICookieOptions

Defined in: [lib/core.ts:77](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L77)

Cookie 设置的选项

## Properties

### domain?

> `optional` **domain?**: `string`

Defined in: [lib/core.ts:83](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L83)

生效域名

***

### httponly?

> `optional` **httponly?**: `boolean`

Defined in: [lib/core.ts:87](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L87)

是否禁止前端脚本读取

***

### path?

> `optional` **path?**: `string`

Defined in: [lib/core.ts:81](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L81)

生效路径，默认 /

***

### samesite?

> `optional` **samesite?**: `"Strict"` \| `"Lax"` \| `"None"`

Defined in: [lib/core.ts:89](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L89)

跨站发送策略

***

### ssl?

> `optional` **ssl?**: `boolean`

Defined in: [lib/core.ts:85](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L85)

是否仅 HTTPS 发送

***

### ttl?

> `optional` **ttl?**: `number`

Defined in: [lib/core.ts:79](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L79)

有效期秒数，不设或 undefined 表示关闭浏览器失效
