[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / ILogRetentionConfig

# Interface: ILogRetentionConfig

Defined in: [lib/core.ts:36](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L36)

Master 定时日志清理策略

## Properties

### defaultDays?

> `optional` **defaultDays?**: `number`

Defined in: [lib/core.ts:40](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L40)

其他日志（-error/-warning/-slow/system-* 等）保留天数，默认 30，0 表示不清理

***

### intervalHours?

> `optional` **intervalHours?**: `number`

Defined in: [lib/core.ts:46](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L46)

清理巡检周期（小时），默认 12

***

### monitorDays?

> `optional` **monitorDays?**: `number`

Defined in: [lib/core.ts:42](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L42)

log/monitor 诊断目录保留天数，默认 14，0 表示不按天清理

***

### monitorMaxMb?

> `optional` **monitorMaxMb?**: `number`

Defined in: [lib/core.ts:44](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L44)

log/monitor 总容量上限（MB），默认 1024，0 表示不按容量清理

***

### visitDays?

> `optional` **visitDays?**: `number`

Defined in: [lib/core.ts:38](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L38)

*-visit 访问日志保留天数，默认 14，0 表示不清理
