[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/ai/shared](../index.md) / parseBase64DataUrl

# Function: parseBase64DataUrl()

> **parseBase64DataUrl**(`url`): [`IParsedDataUrl`](../interfaces/IParsedDataUrl.md) \| `null`

Defined in: [lib/ai/shared.ts:174](https://github.com/maiyunnet/kebab/blob/master/lib/ai/shared.ts#L174)

解析 base64 编码的 Data URL

## Parameters

### url

`string`

原始地址字符串

## Returns

[`IParsedDataUrl`](../interfaces/IParsedDataUrl.md) \| `null`

解析成功返回 mimeType 与 base64 数据，否则返回 null
