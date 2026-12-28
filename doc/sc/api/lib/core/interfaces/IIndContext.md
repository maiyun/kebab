[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / IIndContext

# Interface: IIndContext

Defined in: [lib/core.ts:99](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L99)

传入 ind/<name>/index.js 可选 start(ctx) 的运行上下文

## Properties

### mode

> **mode**: `"standalone"` \| [`TIndMode`](../type-aliases/TIndMode.md)

Defined in: [lib/core.ts:103](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L103)

运行模式，独立命令行启动时为 standalone

***

### name

> **name**: `string`

Defined in: [lib/core.ts:101](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L101)

ind 目录名

***

### signal

> **signal**: `AbortSignal`

Defined in: [lib/core.ts:107](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L107)

收到停机指令或终止信号时自动触发中断

***

### slot

> **slot**: `number`

Defined in: [lib/core.ts:105](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L105)

单机实例槽位编号（从 0 起）
