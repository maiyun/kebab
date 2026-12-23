[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / ICookieOptions

# Interface: ICookieOptions

Defined in: [lib/core.ts:141](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L141)

Cookie 设置的选项

## Properties

### domain?

> `optional` **domain?**: `string`

Defined in: [lib/core.ts:147](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L147)

生效域名

***

### httponly?

> `optional` **httponly?**: `boolean`

Defined in: [lib/core.ts:151](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L151)

是否禁止前端脚本读取

***

### path?

> `optional` **path?**: `string`

Defined in: [lib/core.ts:145](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L145)

生效路径，默认 /

***

### samesite?

> `optional` **samesite?**: `"Strict"` \| `"Lax"` \| `"None"`

Defined in: [lib/core.ts:153](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L153)

跨站发送策略

***

### ssl?

> `optional` **ssl?**: `boolean`

Defined in: [lib/core.ts:149](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L149)

是否仅 HTTPS 发送

***

### ttl?

> `optional` **ttl?**: `number`

Defined in: [lib/core.ts:143](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L143)

有效期秒数，不设或 undefined 表示关闭浏览器失效
