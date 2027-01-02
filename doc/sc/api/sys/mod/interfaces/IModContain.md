[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [sys/mod](../index.md) / IModContain

# Interface: IModContain

Defined in: [sys/mod.ts:35](https://github.com/maiyunnet/kebab/blob/master/sys/mod.ts#L35)

必包含记录补查配置（仅单表模式有效）

## Properties

### key

> **key**: `string`

Defined in: [sys/mod.ts:37](https://github.com/maiyunnet/kebab/blob/master/sys/mod.ts#L37)

匹配字段名

***

### list

> **list**: `string`[]

Defined in: [sys/mod.ts:39](https://github.com/maiyunnet/kebab/blob/master/sys/mod.ts#L39)

必须包含的字段值列表

***

### where?

> `optional` **where?**: `any`

Defined in: [sys/mod.ts:41](https://github.com/maiyunnet/kebab/blob/master/sys/mod.ts#L41)

可选，补查时的显式安全范围条件；省略时默认继承主查询全部 WHERE
