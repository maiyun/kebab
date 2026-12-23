[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / globalConfig

# Variable: globalConfig

> `const` **globalConfig**: [`IConfig`](../../../index/interfaces/IConfig.md) & `object`

Defined in: [lib/core.ts:114](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L114)

全局参数

## Type Declaration

### debug

> **debug**: `boolean`

### hosts

> **hosts**: `string`[]

### httpPort

> **httpPort**: `number`

### httpsPort

> **httpsPort**: `number`

### ind

> **ind**: [`TIndEntry`](../type-aliases/TIndEntry.md)[]

### logFormat

> **logFormat**: `"csv"` \| `"jsonl"`

日志格式，csv 或 jsonl，默认 jsonl

### logRetention?

> `optional` **logRetention?**: [`ILogRetentionConfig`](../interfaces/ILogRetentionConfig.md) \| `false`

日志自动清理策略，设为 false 关闭自动清理

### max

> **max**: `number`

### rpcPort

> **rpcPort**: `number`

### rpcSecret

> **rpcSecret**: `string`

### slowRequestMs?

> `optional` **slowRequestMs?**: `number`

慢接口日志阈值（ms），默认 1000，0 表示关闭

### slowSqlMs?

> `optional` **slowSqlMs?**: `number`

慢 SQL 告警阈值（ms），默认 200，0 表示关闭
