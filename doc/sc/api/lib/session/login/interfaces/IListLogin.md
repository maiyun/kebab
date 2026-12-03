[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/session/login](../index.md) / IListLogin

# Interface: IListLogin

Defined in: [lib/session/login.ts:48](https://github.com/maiyunnet/kebab/blob/master/lib/session/login.ts#L48)

登录列表中的记录

## Extends

- [`ILoginRecord`](ILoginRecord.md)

## Properties

### current

> **current**: `boolean`

Defined in: [lib/session/login.ts:50](https://github.com/maiyunnet/kebab/blob/master/lib/session/login.ts#L50)

是否为当前登录

***

### data

> **data**: `Record`\<`string`, [`LoginValue`](../type-aliases/LoginValue.md)\>

Defined in: [lib/session/login.ts:44](https://github.com/maiyunnet/kebab/blob/master/lib/session/login.ts#L44)

登录时保存的附加信息

#### Inherited from

[`ILoginRecord`](ILoginRecord.md).[`data`](ILoginRecord.md#data)

***

### scope

> **scope**: `string`

Defined in: [lib/session/login.ts:36](https://github.com/maiyunnet/kebab/blob/master/lib/session/login.ts#L36)

账号作用域

#### Inherited from

[`ILoginRecord`](ILoginRecord.md).[`scope`](ILoginRecord.md#scope)

***

### subject

> **subject**: `string`

Defined in: [lib/session/login.ts:34](https://github.com/maiyunnet/kebab/blob/master/lib/session/login.ts#L34)

账号标识

#### Inherited from

[`ILoginRecord`](ILoginRecord.md).[`subject`](ILoginRecord.md#subject)

***

### timeAdd

> **timeAdd**: `number`

Defined in: [lib/session/login.ts:40](https://github.com/maiyunnet/kebab/blob/master/lib/session/login.ts#L40)

登录时间，Redis 服务端 UTC Unix 秒，0 表示未记录

#### Inherited from

[`ILoginRecord`](ILoginRecord.md).[`timeAdd`](ILoginRecord.md#timeadd)

***

### timeLast

> **timeLast**: `number`

Defined in: [lib/session/login.ts:42](https://github.com/maiyunnet/kebab/blob/master/lib/session/login.ts#L42)

最后访问时间，创建及成功 touch 时更新；Redis 服务端 UTC Unix 秒，0 表示未记录

#### Inherited from

[`ILoginRecord`](ILoginRecord.md).[`timeLast`](ILoginRecord.md#timelast)

***

### uid

> **uid**: `string`

Defined in: [lib/session/login.ts:32](https://github.com/maiyunnet/kebab/blob/master/lib/session/login.ts#L32)

本次登录 UID，每次成功登录重新生成

#### Inherited from

[`ILoginRecord`](ILoginRecord.md).[`uid`](ILoginRecord.md#uid)

***

### version

> **version**: `string`

Defined in: [lib/session/login.ts:38](https://github.com/maiyunnet/kebab/blob/master/lib/session/login.ts#L38)

业务授权版本，框架不查询业务数据验证此值

#### Inherited from

[`ILoginRecord`](ILoginRecord.md).[`version`](ILoginRecord.md#version)
