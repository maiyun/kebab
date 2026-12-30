[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/ws](../index.md) / Socket

# Class: Socket

Defined in: [lib/ws.ts:171](https://github.com/maiyunnet/kebab/blob/master/lib/ws.ts#L171)

## Constructors

### Constructor

> **new Socket**(`request?`, `socket?`, `head?`, `options?`): `Socket`

Defined in: [lib/ws.ts:200](https://github.com/maiyunnet/kebab/blob/master/lib/ws.ts#L200)

#### Parameters

##### request?

`IncomingMessage`

##### socket?

`Socket`

##### head?

`Buffer`\<`ArrayBufferLike`\>

##### options?

###### headers?

`OutgoingHttpHeaders`

###### timeout?

`number`

#### Returns

`Socket`

## Accessors

### ended

#### Get Signature

> **get** **ended**(): `boolean`

Defined in: [lib/ws.ts:696](https://github.com/maiyunnet/kebab/blob/master/lib/ws.ts#L696)

当前是否已经结束读取，并且无法继续读取

##### Returns

`boolean`

***

### finished

#### Get Signature

> **get** **finished**(): `boolean`

Defined in: [lib/ws.ts:701](https://github.com/maiyunnet/kebab/blob/master/lib/ws.ts#L701)

当前是否已经结束写入，并且无法继续写入

##### Returns

`boolean`

***

### isServer

#### Get Signature

> **get** **isServer**(): `boolean`

Defined in: [lib/ws.ts:708](https://github.com/maiyunnet/kebab/blob/master/lib/ws.ts#L708)

当前连接是不是服务器连接

##### Returns

`boolean`

***

### writable

#### Get Signature

> **get** **writable**(): `boolean`

Defined in: [lib/ws.ts:691](https://github.com/maiyunnet/kebab/blob/master/lib/ws.ts#L691)

当前是否是可写状态

##### Returns

`boolean`

## Methods

### connect()

> **connect**(`u`, `opt?`): `Promise`\<`Socket` \| `null`\>

Defined in: [lib/ws.ts:233](https://github.com/maiyunnet/kebab/blob/master/lib/ws.ts#L233)

以客户端形式发起链接

#### Parameters

##### u

`string`

以 ws, wss 开头的地址

##### opt?

[`IConnectOptions`](../interfaces/IConnectOptions.md) = `{}`

参数

#### Returns

`Promise`\<`Socket` \| `null`\>

***

### destroy()

> **destroy**(): `void`

Defined in: [lib/ws.ts:608](https://github.com/maiyunnet/kebab/blob/master/lib/ws.ts#L608)

#### Returns

`void`

***

### end()

> **end**(`code?`, `reason?`): `void`

Defined in: [lib/ws.ts:600](https://github.com/maiyunnet/kebab/blob/master/lib/ws.ts#L600)

正常结束 WebSocket 连接

#### Parameters

##### code?

`number` = `1000`

WebSocket 关闭码

##### reason?

`string` = `''`

关闭原因，超过协议上限时自动安全截断

#### Returns

`void`

***

### off()

> **off**(`event`): `this`

Defined in: [lib/ws.ts:590](https://github.com/maiyunnet/kebab/blob/master/lib/ws.ts#L590)

取消监听

#### Parameters

##### event

`"error"` \| `"message"` \| `"end"` \| `"close"` \| `"timeout"` \| `"drain"`

#### Returns

`this`

***

### on()

#### Call Signature

> **on**(`event`, `cb`): `this`

Defined in: [lib/ws.ts:544](https://github.com/maiyunnet/kebab/blob/master/lib/ws.ts#L544)

绑定监听

##### Parameters

###### event

`"message"`

###### cb

(`msg`) => `void` \| `Promise`\<`void`\>

##### Returns

`this`

#### Call Signature

> **on**(`event`, `cb`): `this`

Defined in: [lib/ws.ts:548](https://github.com/maiyunnet/kebab/blob/master/lib/ws.ts#L548)

绑定监听

##### Parameters

###### event

`"error"`

###### cb

(`error`) => `void` \| `Promise`\<`void`\>

##### Returns

`this`

#### Call Signature

> **on**(`event`, `cb`): `this`

Defined in: [lib/ws.ts:549](https://github.com/maiyunnet/kebab/blob/master/lib/ws.ts#L549)

绑定监听

##### Parameters

###### event

`"close"`

###### cb

(`info`) => `void` \| `Promise`\<`void`\>

##### Returns

`this`

#### Call Signature

> **on**(`event`, `cb`): `this`

Defined in: [lib/ws.ts:550](https://github.com/maiyunnet/kebab/blob/master/lib/ws.ts#L550)

绑定监听

##### Parameters

###### event

`"end"` \| `"timeout"` \| `"drain"`

###### cb

() => `void` \| `Promise`\<`void`\>

##### Returns

`this`

***

### pause()

> **pause**(): `void`

Defined in: [lib/ws.ts:614](https://github.com/maiyunnet/kebab/blob/master/lib/ws.ts#L614)

暂停向消息监听器派发数据，并暂停底层 TCP 读取

#### Returns

`void`

***

### ping()

> **ping**(`data?`): `boolean`

Defined in: [lib/ws.ts:713](https://github.com/maiyunnet/kebab/blob/master/lib/ws.ts#L713)

发送 ping

#### Parameters

##### data?

`string` \| `Buffer`\<`ArrayBufferLike`\>

#### Returns

`boolean`

***

### pong()

> **pong**(`data?`): `boolean`

Defined in: [lib/ws.ts:718](https://github.com/maiyunnet/kebab/blob/master/lib/ws.ts#L718)

发送 pong

#### Parameters

##### data?

`string` \| `Buffer`\<`ArrayBufferLike`\>

#### Returns

`boolean`

***

### resume()

> **resume**(): `void`

Defined in: [lib/ws.ts:620](https://github.com/maiyunnet/kebab/blob/master/lib/ws.ts#L620)

恢复派发缓存消息，并恢复底层 TCP 读取

#### Returns

`void`

***

### writeBinary()

> **writeBinary**(`data`): `boolean`

Defined in: [lib/ws.ts:639](https://github.com/maiyunnet/kebab/blob/master/lib/ws.ts#L639)

发送二进制

#### Parameters

##### data

`string` \| `Buffer`\<`ArrayBufferLike`\> \| (`string` \| `Buffer`\<`ArrayBufferLike`\>)[]

#### Returns

`boolean`

***

### writeResult()

> **writeResult**(`data`): `boolean`

Defined in: [lib/ws.ts:634](https://github.com/maiyunnet/kebab/blob/master/lib/ws.ts#L634)

发送结果对象字符串

#### Parameters

##### data

`any`

#### Returns

`boolean`

***

### writeText()

> **writeText**(`data`): `boolean`

Defined in: [lib/ws.ts:629](https://github.com/maiyunnet/kebab/blob/master/lib/ws.ts#L629)

发送文本

#### Parameters

##### data

`string` \| `Buffer`\<`ArrayBufferLike`\> \| (`string` \| `Buffer`\<`ArrayBufferLike`\>)[]

#### Returns

`boolean`
