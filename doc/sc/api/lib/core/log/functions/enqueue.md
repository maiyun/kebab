[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/core/log](../index.md) / enqueue

# Function: enqueue()

> **enqueue**(`dir`, `filePath`, `line`, `isCsv`): `void`

Defined in: [lib/core/log.ts:84](https://github.com/maiyunnet/kebab/blob/master/lib/core/log.ts#L84)

将单条日志加入缓冲队列，满足阈值或超时后批量追加写盘

## Parameters

### dir

`string`

日志目录路径（以 / 结尾）

### filePath

`string`

日志文件完整路径

### line

`string`

已格式化的单行日志（含末尾换行符）

### isCsv

`boolean`

是否为 CSV 格式

## Returns

`void`
