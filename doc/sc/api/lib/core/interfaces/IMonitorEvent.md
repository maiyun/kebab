[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / IMonitorEvent

# Interface: IMonitorEvent

Defined in: [lib/core.ts:1529](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1529)

事件原始数据与可读取的文件；data 为 null 时可下载原始记录复盘

## Properties

### data

> **data**: `Record`\<`string`, `unknown`\> \| `null`

Defined in: [lib/core.ts:1533](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1533)

事件记录 JSON 数据，未成功加载时为 null

***

### files

> **files**: [`IMonitorFile`](IMonitorFile.md)[]

Defined in: [lib/core.ts:1537](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1537)

关联的可下载诊断文件清单

***

### recordStatus

> **recordStatus**: `"loaded"` \| `"invalid"` \| `"missing"` \| `"too-large"` \| `"unreadable"`

Defined in: [lib/core.ts:1535](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1535)

事件记录文件的读取状态

***

### summary

> **summary**: [`IMonitorEventSummary`](IMonitorEventSummary.md)

Defined in: [lib/core.ts:1531](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1531)

事件摘要
