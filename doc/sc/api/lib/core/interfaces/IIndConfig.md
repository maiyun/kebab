[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / IIndConfig

# Interface: IIndConfig

Defined in: [lib/core.ts:59](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L59)

ind/<name>/ind.json 托管配置文件结构

## Properties

### autoRestart?

> `optional` **autoRestart?**: `boolean`

Defined in: [lib/core.ts:71](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L71)

异常退出后是否自动拉起，默认 true

***

### autoStart?

> `optional` **autoStart?**: `boolean`

Defined in: [lib/core.ts:61](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L61)

是否随 Kebab 主进程自动托管启动，默认 false；未设为 true 时仅可通过 --ind 独立运行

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
