[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / IIndStatus

# Interface: IIndStatus

Defined in: [lib/core.ts:77](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L77)

单个托管 ind 的运行状态快照

## Properties

### instances

> **instances**: `number`

Defined in: [lib/core.ts:85](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L85)

目标实例数

***

### lastError

> **lastError**: `string`

Defined in: [lib/core.ts:95](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L95)

最近一次错误信息，无错误时为空字符串

***

### leader

> **leader**: `boolean`

Defined in: [lib/core.ts:87](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L87)

cluster 模式下当前节点是否持有主锁，node 模式恒为 false

***

### mode

> **mode**: [`TIndMode`](../type-aliases/TIndMode.md)

Defined in: [lib/core.ts:81](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L81)

运行模式

***

### name

> **name**: `string`

Defined in: [lib/core.ts:79](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L79)

ind 目录名

***

### pids

> **pids**: `number`[]

Defined in: [lib/core.ts:89](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L89)

当前存活的子进程 PID 列表

***

### restarts

> **restarts**: `number`

Defined in: [lib/core.ts:91](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L91)

累计自动拉起次数

***

### startedAt

> **startedAt**: `number`

Defined in: [lib/core.ts:93](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L93)

最近一次启动时间戳（毫秒），未启动时为 0

***

### state

> **state**: [`TIndState`](../type-aliases/TIndState.md)

Defined in: [lib/core.ts:83](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L83)

当前状态
