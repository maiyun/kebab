[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/ai](../index.md) / get

# Function: get()

> **get**(`ctrEtc`, `opt`): [`Ai`](../classes/Ai.md)

Defined in: [lib/ai.ts:929](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L929)

创建一个 AI 对象

## Parameters

### ctrEtc

[`IConfigAi`](../../../index/interfaces/IConfigAi.md) \| [`Ctr`](../../../sys/ctr/classes/Ctr.md)

控制器或服务商配置

### opt

[`IOptions`](../interfaces/IOptions.md)

选项，其中 endpoint 优先于服务商配置

## Returns

[`Ai`](../classes/Ai.md)

AI 对象，百炼配置有误时调用方法返回 false，详情见 getError()
