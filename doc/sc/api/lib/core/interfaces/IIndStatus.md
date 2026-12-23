[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / IIndStatus

# Interface: IIndStatus

Defined in: [lib/core.ts:80](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L80)

单个托管 ind 的运行状态快照

## Properties

### instances

> **instances**: `number`

Defined in: [lib/core.ts:88](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L88)

目标实例数

***

### lastError

> **lastError**: `string`

Defined in: [lib/core.ts:98](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L98)

最近一次错误信息，无错误时为空字符串

***

### leader

> **leader**: `boolean`

Defined in: [lib/core.ts:90](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L90)

cluster 模式下当前节点是否持有主锁，node 模式恒为 false

***

### mode

> **mode**: [`TIndMode`](../type-aliases/TIndMode.md)

Defined in: [lib/core.ts:84](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L84)

运行模式

***

### name

> **name**: `string`

Defined in: [lib/core.ts:82](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L82)

ind 目录名

***

### pids

> **pids**: `number`[]

Defined in: [lib/core.ts:92](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L92)

当前存活的子进程 PID 列表

***

### restarts

> **restarts**: `number`

Defined in: [lib/core.ts:94](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L94)

累计自动拉起次数

***

### startedAt

> **startedAt**: `number`

Defined in: [lib/core.ts:96](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L96)

最近一次启动时间戳（毫秒），未启动时为 0

***

### state

> **state**: [`TIndState`](../type-aliases/TIndState.md)

Defined in: [lib/core.ts:86](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L86)

当前状态
