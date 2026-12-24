[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/ai/shared](../index.md) / buildRequestSignal

# Function: buildRequestSignal()

> **buildRequestSignal**(`defaultTimeout?`, `requestOptions?`): `AbortSignal` \| `undefined`

Defined in: [lib/ai/shared.ts:70](https://github.com/maiyunnet/kebab/blob/master/lib/ai/shared.ts#L70)

组合超时信号与调用方传入的 AbortSignal

## Parameters

### defaultTimeout?

`number`

实例默认超时毫秒数

### requestOptions?

`RequestOptions`

单次调用选项

## Returns

`AbortSignal` \| `undefined`

组合后的 AbortSignal；均未配置时返回 undefined
