[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / IMonitorFile

# Interface: IMonitorFile

Defined in: [lib/core.ts:1465](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1465)

监控文件元数据；复杂格式或超过 1 MiB 的文件不提供预览

## Properties

### mtime

> **mtime**: `number`

Defined in: [lib/core.ts:1473](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1473)

最后修改时间，单位 ms

***

### name

> **name**: `string`

Defined in: [lib/core.ts:1469](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1469)

文件名

***

### path

> **path**: `string`

Defined in: [lib/core.ts:1467](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1467)

文件相对路径

***

### preview

> **preview**: `"text"` \| `"json"` \| `null`

Defined in: [lib/core.ts:1475](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1475)

支持的在线预览格式，不可预览时为 null

***

### size

> **size**: `number`

Defined in: [lib/core.ts:1471](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1471)

文件字节数
