[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / IIndConfig

# Interface: IIndConfig

Defined in: [lib/core.ts:59](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L59)

单条 ind 托管配置

## Properties

### autoRestart?

> `optional` **autoRestart?**: `boolean`

Defined in: [lib/core.ts:71](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L71)

异常退出后是否自动拉起，默认 true

***

### instances?

> `optional` **instances?**: `number`

Defined in: [lib/core.ts:65](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L65)

node 模式下的单机实例数，默认 1；cluster 模式固定为 1

***

### mode?

> `optional` **mode?**: [`TIndMode`](../type-aliases/TIndMode.md)

Defined in: [lib/core.ts:63](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L63)

运行模式，默认 node

***

### name

> **name**: `string`

Defined in: [lib/core.ts:61](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L61)

ind 目录名（对应 ind/<name>/index.js），仅允许字母、数字、下划线和短横线

***

### restartWithWeb?

> `optional` **restartWithWeb?**: `boolean`

Defined in: [lib/core.ts:69](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L69)

是否跟随 Web 的 restart 命令一起重启，默认 false

***

### stopTimeoutMs?

> `optional` **stopTimeoutMs?**: `number`

Defined in: [lib/core.ts:73](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L73)

优雅退出等待上限（毫秒），超时强杀，默认 10000

***

### ttl?

> `optional` **ttl?**: `number`

Defined in: [lib/core.ts:67](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L67)

cluster 模式下的 KV 分布式锁租约过期秒数，默认 30，最小 5
