[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/text](../index.md) / sanitizeSvg

# Function: sanitizeSvg()

> **sanitizeSvg**(`raw`): `string` \| `null`

Defined in: [lib/text.ts:968](https://github.com/maiyunnet/kebab/blob/master/lib/text.ts#L968)

清洗 SVG 文本，剥离脚本、事件属性、外链与危险标签并保留矢量图形与内部引用

## Parameters

### raw

`string`

原始 SVG 字符串

## Returns

`string` \| `null`

清洗后的安全 SVG 字符串；输入非合法 SVG 或残留危险协议时返回 null
