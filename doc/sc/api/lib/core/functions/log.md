[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / log

# Function: log()

> **log**(`opt`, `msg`, `fend?`): `void`

Defined in: [lib/core.ts:1306](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1306)

写入文件日志，不采集 Cookie、Session 或请求体
通过缓冲队列聚合写盘以降低高频目录检查与文件开关开销，必要时可调用 flushLog 等待落盘。

## Parameters

### opt

[`Ctr`](../../../sys/ctr/classes/Ctr.md) \| [`ILogOptions`](../interfaces/ILogOptions.md)

选项

### msg

`string`

自定义内容

### fend?

`string` = `''`

文件名追加

## Returns

`void`

无返回值
