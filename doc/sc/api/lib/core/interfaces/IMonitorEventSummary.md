[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / IMonitorEventSummary

# Interface: IMonitorEventSummary

Defined in: [lib/core.ts:1449](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1449)

已保存监控事件的简短摘要，path 相对于 log/monitor/

## Properties

### path

> **path**: `string`

Defined in: [lib/core.ts:1451](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1451)

事件目录相对路径

***

### pid

> **pid**: `number`

Defined in: [lib/core.ts:1453](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1453)

触发事件的进程 PID

***

### reasons

> **reasons**: `string`[]

Defined in: [lib/core.ts:1461](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1461)

触发告警的指标原因列表

***

### source

> **source**: `"main"` \| `"watchdog"`

Defined in: [lib/core.ts:1457](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1457)

事件来源：主线程监控或看门狗线程

***

### status

> **status**: `string`

Defined in: [lib/core.ts:1459](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1459)

事件当前状态或结束原因

***

### time

> **time**: `number`

Defined in: [lib/core.ts:1455](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1455)

事件确认时间戳，单位 ms
