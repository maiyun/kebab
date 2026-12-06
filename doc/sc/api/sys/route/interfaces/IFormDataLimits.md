[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [sys/route](../index.md) / IFormDataLimits

# Interface: IFormDataLimits

Defined in: [sys/route.ts:1143](https://github.com/maiyunnet/kebab/blob/master/sys/route.ts#L1143)

multipart 上传限制

## Properties

### allowedExts?

> `optional` **allowedExts?**: `string`[]

Defined in: [sys/route.ts:1147](https://github.com/maiyunnet/kebab/blob/master/sys/route.ts#L1147)

允许的文件扩展名（含点号），如 ['.jpg', '.png', '.pdf']

***

### maxFieldSize?

> `optional` **maxFieldSize?**: `number`

Defined in: [sys/route.ts:1149](https://github.com/maiyunnet/kebab/blob/master/sys/route.ts#L1149)

单个字段（非文件）最大字节数，默认 1 MB

***

### maxFileSize?

> `optional` **maxFileSize?**: `number`

Defined in: [sys/route.ts:1145](https://github.com/maiyunnet/kebab/blob/master/sys/route.ts#L1145)

单个文件最大字节数

***

### maxHeaderSize?

> `optional` **maxHeaderSize?**: `number`

Defined in: [sys/route.ts:1153](https://github.com/maiyunnet/kebab/blob/master/sys/route.ts#L1153)

每个字段或文件的 multipart 头部最多多少字节，默认 16 KB

***

### maxParts?

> `optional` **maxParts?**: `number`

Defined in: [sys/route.ts:1155](https://github.com/maiyunnet/kebab/blob/master/sys/route.ts#L1155)

multipart 字段与文件总数量，默认 1000

***

### maxTotalSize?

> `optional` **maxTotalSize?**: `number`

Defined in: [sys/route.ts:1151](https://github.com/maiyunnet/kebab/blob/master/sys/route.ts#L1151)

整体请求最大字节数，不设置或设为 0 则不限制

***

### timeout?

> `optional` **timeout?**: `number`

Defined in: [sys/route.ts:1157](https://github.com/maiyunnet/kebab/blob/master/sys/route.ts#L1157)

整体请求超时时间（毫秒），默认 5 分钟，设为 0 禁用超时
