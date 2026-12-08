[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [sys/route](../index.md) / IRequestPerf

# Interface: IRequestPerf

Defined in: [sys/route.ts:147](https://github.com/maiyunnet/kebab/blob/master/sys/route.ts#L147)

单次请求的性能与慢日志追踪对象，由 child 传入并在 middle 与控制器间共享

## Properties

### rproxy?

> `optional` **rproxy?**: `boolean`

Defined in: [sys/route.ts:151](https://github.com/maiyunnet/kebab/blob/master/sys/route.ts#L151)

是否经过反向代理

***

### slowMs?

> `optional` **slowMs?**: `number`

Defined in: [sys/route.ts:149](https://github.com/maiyunnet/kebab/blob/master/sys/route.ts#L149)

当前请求的慢接口阈值（ms），undefined 沿用全局 slowRequestMs，0 表示不记录慢日志

***

### staticFile?

> `optional` **staticFile?**: `boolean`

Defined in: [sys/route.ts:153](https://github.com/maiyunnet/kebab/blob/master/sys/route.ts#L153)

是否由静态文件直出处理
