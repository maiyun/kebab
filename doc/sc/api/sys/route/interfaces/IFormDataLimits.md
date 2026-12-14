[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [sys/route](../index.md) / IFormDataLimits

# Interface: IFormDataLimits

Defined in: [sys/route.ts:1159](https://github.com/maiyunnet/kebab/blob/master/sys/route.ts#L1159)

multipart 上传限制

## Properties

### allowedExts?

> `optional` **allowedExts?**: `string`[]

Defined in: [sys/route.ts:1163](https://github.com/maiyunnet/kebab/blob/master/sys/route.ts#L1163)

允许的文件扩展名（不带点号或含点号均可，忽略大小写），如 ['jpg', 'png', 'pdf']

***

### maxFieldSize?

> `optional` **maxFieldSize?**: `number`

Defined in: [sys/route.ts:1165](https://github.com/maiyunnet/kebab/blob/master/sys/route.ts#L1165)

单个字段（非文件）最大字节数，默认 1 MB

***

### maxFileSize?

> `optional` **maxFileSize?**: `number`

Defined in: [sys/route.ts:1161](https://github.com/maiyunnet/kebab/blob/master/sys/route.ts#L1161)

单个文件最大字节数

***

### maxHeaderSize?

> `optional` **maxHeaderSize?**: `number`

Defined in: [sys/route.ts:1169](https://github.com/maiyunnet/kebab/blob/master/sys/route.ts#L1169)

每个字段或文件的 multipart 头部最多多少字节，默认 16 KB

***

### maxParts?

> `optional` **maxParts?**: `number`

Defined in: [sys/route.ts:1171](https://github.com/maiyunnet/kebab/blob/master/sys/route.ts#L1171)

multipart 字段与文件总数量，默认 1000

***

### maxTotalSize?

> `optional` **maxTotalSize?**: `number`

Defined in: [sys/route.ts:1167](https://github.com/maiyunnet/kebab/blob/master/sys/route.ts#L1167)

整体请求最大字节数，不设置或设为 0 则不限制

***

### timeout?

> `optional` **timeout?**: `number`

Defined in: [sys/route.ts:1173](https://github.com/maiyunnet/kebab/blob/master/sys/route.ts#L1173)

整体请求超时时间（毫秒），默认 5 分钟，设为 0 禁用超时
