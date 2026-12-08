[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [sys/ctr](../index.md) / IValibotOptions

# Interface: IValibotOptions\<TIssue\>

Defined in: [sys/ctr.ts:99](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L99)

Valibot 同步校验选项

## Type Parameters

### TIssue

`TIssue` *extends* [`BaseIssue`](../../../lib/core/namespaces/v/interfaces/BaseIssue.md)\<`unknown`\>

## Properties

### config?

> `optional` **config?**: [`Config`](../../../lib/core/namespaces/v/interfaces/Config.md)\<`TIssue`\>

Defined in: [sys/ctr.ts:101](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L101)

传给 Valibot 的校验配置

***

### response?

> `optional` **response?**: [`TValibotResponse`](../type-aliases/TValibotResponse.md)\<`TIssue`\>

Defined in: [sys/ctr.ts:103](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L103)

校验失败时返回给客户端的内容，默认使用首个 issue 的消息

***

### translate?

> `optional` **translate?**: [`TValibotTranslate`](../type-aliases/TValibotTranslate.md)

Defined in: [sys/ctr.ts:105](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L105)

使用完整 issue 路径翻译消息
