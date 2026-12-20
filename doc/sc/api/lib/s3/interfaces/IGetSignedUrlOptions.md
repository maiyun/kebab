[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/s3](../index.md) / IGetSignedUrlOptions

# Interface: IGetSignedUrlOptions

Defined in: [lib/s3.ts:83](https://github.com/maiyunnet/kebab/blob/master/lib/s3.ts#L83)

预签名 URL 选项

## Properties

### bucket?

> `optional` **bucket?**: `string`

Defined in: [lib/s3.ts:89](https://github.com/maiyunnet/kebab/blob/master/lib/s3.ts#L89)

bucket 名，省略时使用预定义 bucket

***

### disposition?

> `optional` **disposition?**: `string`

Defined in: [lib/s3.ts:95](https://github.com/maiyunnet/kebab/blob/master/lib/s3.ts#L95)

覆盖下载响应头 Content-Disposition（对应 response-content-disposition）

***

### domain?

> `optional` **domain?**: `string`

Defined in: [lib/s3.ts:91](https://github.com/maiyunnet/kebab/blob/master/lib/s3.ts#L91)

自定义访问域名或源站地址（如 file.example.com 或 https://file.example.com），省略时使用当前服务商默认域名

***

### expiresIn?

> `optional` **expiresIn?**: `number`

Defined in: [lib/s3.ts:87](https://github.com/maiyunnet/kebab/blob/master/lib/s3.ts#L87)

有效期（秒），范围 1–604800，默认 300

***

### headers?

> `optional` **headers?**: `Record`\<`string`, `string`\>

Defined in: [lib/s3.ts:101](https://github.com/maiyunnet/kebab/blob/master/lib/s3.ts#L101)

附加参与签名的请求头（调用方请求时须携带完全一致的值），host 自动签入

***

### method?

> `optional` **method?**: `"GET"` \| `"HEAD"` \| `"PUT"`

Defined in: [lib/s3.ts:85](https://github.com/maiyunnet/kebab/blob/master/lib/s3.ts#L85)

HTTP 方法，默认 GET

***

### pathStyle?

> `optional` **pathStyle?**: `boolean`

Defined in: [lib/s3.ts:93](https://github.com/maiyunnet/kebab/blob/master/lib/s3.ts#L93)

是否使用路径风格（/<bucket>/<key>）；传入 domain 时默认 false，CF 默认 true，其余服务商默认 false

***

### query?

> `optional` **query?**: `Record`\<`string`, `string`\>

Defined in: [lib/s3.ts:99](https://github.com/maiyunnet/kebab/blob/master/lib/s3.ts#L99)

附加查询参数，统一参与 SigV4 签名

***

### type?

> `optional` **type?**: `string`

Defined in: [lib/s3.ts:97](https://github.com/maiyunnet/kebab/blob/master/lib/s3.ts#L97)

覆盖响应头 Content-Type（对应 response-content-type）
