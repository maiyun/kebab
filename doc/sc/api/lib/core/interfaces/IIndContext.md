[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / IIndContext

# Interface: IIndContext

Defined in: [lib/core.ts:102](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L102)

传入 ind/<name>/index.js 可选 start(ctx) 的运行上下文

## Properties

### mode

> **mode**: `"standalone"` \| [`TIndMode`](../type-aliases/TIndMode.md)

Defined in: [lib/core.ts:106](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L106)

运行模式，独立命令行启动时为 standalone

***

### name

> **name**: `string`

Defined in: [lib/core.ts:104](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L104)

ind 目录名

***

### signal

> **signal**: `AbortSignal`

Defined in: [lib/core.ts:110](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L110)

收到停机指令或终止信号时自动触发中断

***

### slot

> **slot**: `number`

Defined in: [lib/core.ts:108](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L108)

单机实例槽位编号（从 0 起）
