[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/session](../index.md) / Session

# Class: Session

Defined in: [lib/session.ts:61](https://github.com/maiyunnet/kebab/blob/master/lib/session.ts#L61)

## Constructors

### Constructor

> **new Session**(): `Session`

#### Returns

`Session`

## Methods

### getName()

> **getName**(): `string`

Defined in: [lib/session.ts:347](https://github.com/maiyunnet/kebab/blob/master/lib/session.ts#L347)

获取当前的 cookie 的 name 值

#### Returns

`string`

***

### getToken()

> **getToken**(): `string`

Defined in: [lib/session.ts:340](https://github.com/maiyunnet/kebab/blob/master/lib/session.ts#L340)

获取当前的 token 值

#### Returns

`string`

***

### init()

> **init**(`ctr`, `link`, `auth?`, `opt?`): `Promise`\<`boolean`\>

Defined in: [lib/session.ts:101](https://github.com/maiyunnet/kebab/blob/master/lib/session.ts#L101)

初始化函数，相当于 construct

#### Parameters

##### ctr

[`Ctr`](../../../sys/ctr/classes/Ctr.md)

模型实例

##### link

[`Pool`](../../db/pool/classes/Pool.md) \| [`Kv`](../../kv/classes/Kv.md)

Kv 或 Db 实例

##### auth?

`boolean` = `false`

开启请求凭据读取，使用 opt.header 或 Authorization / GET、POST 的 _auth；提供无效凭据不回退 Cookie

##### opt?

[`IOptions`](../interfaces/IOptions.md) = `{}`

选项

#### Returns

`Promise`\<`boolean`\>

false 表示系统错误

***

### regenerate()

> **regenerate**(`opt?`): `Promise`\<`boolean`\>

Defined in: [lib/session.ts:243](https://github.com/maiyunnet/kebab/blob/master/lib/session.ts#L243)

轮换当前 Session ID，写入新存储并作废旧 token；用于登录、提权、改密后防会话固定

#### Parameters

##### opt?

###### keepData?

`boolean`

是否保留当前会话数据，默认 true

#### Returns

`Promise`\<`boolean`\>

是否轮换成功；未初始化或写入失败返回 false

***

### update()

> **update**(): `Promise`\<`void`\>

Defined in: [lib/session.ts:354](https://github.com/maiyunnet/kebab/blob/master/lib/session.ts#L354)

页面整体结束时，要写入到 Kv 或 数据库

#### Returns

`Promise`\<`void`\>
