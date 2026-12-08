[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / setGlobal

# Function: setGlobal()

> **setGlobal**(`key`, `data`, `hosts?`): `Promise`\<`Record`\<`string`, \{ `result`: `boolean`; `return`: `string`; \}\>\>

Defined in: [lib/core.ts:1017](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1017)

设置跨线程/指定的局域网主机的全局变量

## Parameters

### key

`string`

变量名

### data

`any`

变量值

### hosts?

`string`[] \| `"config"`

局域网列表

## Returns

`Promise`\<`Record`\<`string`, \{ `result`: `boolean`; `return`: `string`; \}\>\>
