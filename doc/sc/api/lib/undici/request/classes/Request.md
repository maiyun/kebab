[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/undici/request](../index.md) / Request

# Class: Request

Defined in: [lib/undici/request.ts:11](https://github.com/maiyunnet/kebab/blob/master/lib/undici/request.ts#L11)

## Constructors

### Constructor

> **new Request**(`url`): `Request`

Defined in: [lib/undici/request.ts:22](https://github.com/maiyunnet/kebab/blob/master/lib/undici/request.ts#L22)

#### Parameters

##### url

`string`

#### Returns

`Request`

## Methods

### data()

> **data**(`data`): `this`

Defined in: [lib/undici/request.ts:30](https://github.com/maiyunnet/kebab/blob/master/lib/undici/request.ts#L30)

设置 get 或 post 的数据

#### Parameters

##### data

`string` \| `Record`\<`string`, `any`\> \| `Buffer`\<`ArrayBufferLike`\> \| `Readable`

数据

#### Returns

`this`

***

### family()

> **family**(`family`): `this`

Defined in: [lib/undici/request.ts:151](https://github.com/maiyunnet/kebab/blob/master/lib/undici/request.ts#L151)

强制指定解析与连接使用的 IP 协议族

#### Parameters

##### family

`4` \| `6`

4 为 IPv4，6 为 IPv6

#### Returns

`this`

当前请求对象

***

### follow()

> **follow**(`follow?`): `this`

Defined in: [lib/undici/request.ts:114](https://github.com/maiyunnet/kebab/blob/master/lib/undici/request.ts#L114)

设置是否跟随请求方的 location，留空为跟随，不设置为不跟随

#### Parameters

##### follow?

`number` = `5`

#### Returns

`this`

***

### get()

> **get**(): `this`

Defined in: [lib/undici/request.ts:47](https://github.com/maiyunnet/kebab/blob/master/lib/undici/request.ts#L47)

method get 方法别名

#### Returns

`this`

***

### headers()

> **headers**(`headers`): `this`

Defined in: [lib/undici/request.ts:160](https://github.com/maiyunnet/kebab/blob/master/lib/undici/request.ts#L160)

批量设置提交的 headers

#### Parameters

##### headers

[`THttpHeaders`](../../type-aliases/THttpHeaders.md)

#### Returns

`this`

***

### hosts()

> **hosts**(`hosts`): `this`

Defined in: [lib/undici/request.ts:123](https://github.com/maiyunnet/kebab/blob/master/lib/undici/request.ts#L123)

设置域名 -> ip的对应键值，就像电脑里的 hosts 一样

#### Parameters

##### hosts

`string` \| `Record`\<`string`, `string`\>

#### Returns

`this`

***

### json()

> **json**(): `this`

Defined in: [lib/undici/request.ts:70](https://github.com/maiyunnet/kebab/blob/master/lib/undici/request.ts#L70)

type json 方法别名

#### Returns

`this`

***

### keepAliveTimeout()

> **keepAliveTimeout**(`timeout`): `this`

Defined in: [lib/undici/request.ts:87](https://github.com/maiyunnet/kebab/blob/master/lib/undici/request.ts#L87)

设置空闲连接允许复用的最长时间

#### Parameters

##### timeout

`number`

秒数；非正数或无效值按未设置处理；默认无服务端提示时为 4 秒，有提示时采用提示值减 2 秒且最多 600 秒

#### Returns

`this`

***

### local()

> **local**(`addr`): `this`

Defined in: [lib/undici/request.ts:141](https://github.com/maiyunnet/kebab/blob/master/lib/undici/request.ts#L141)

设置使用的本地网卡 IP

#### Parameters

##### addr

`string`

#### Returns

`this`

***

### method()

> **method**(`method`): `this`

Defined in: [lib/undici/request.ts:39](https://github.com/maiyunnet/kebab/blob/master/lib/undici/request.ts#L39)

设置 get 或 post 请求

#### Parameters

##### method

`"GET"` \| `"POST"`

#### Returns

`this`

***

### post()

> **post**(): `this`

Defined in: [lib/undici/request.ts:54](https://github.com/maiyunnet/kebab/blob/master/lib/undici/request.ts#L54)

method post 方法别名

#### Returns

`this`

***

### request()

> **request**(`cookie?`): `Promise`\<[`Response`](../../response/classes/Response.md)\>

Defined in: [lib/undici/request.ts:180](https://github.com/maiyunnet/kebab/blob/master/lib/undici/request.ts#L180)

发起请求

#### Parameters

##### cookie?

`Record`\<`string`, [`ICookie`](../../../cookie/interfaces/ICookie.md)\>

#### Returns

`Promise`\<[`Response`](../../response/classes/Response.md)\>

***

### retry()

> **retry**(`retry?`): `this`

Defined in: [lib/undici/request.ts:105](https://github.com/maiyunnet/kebab/blob/master/lib/undici/request.ts#L105)

设置网络异常后的重试次数

#### Parameters

##### retry?

`number` = `1`

重试次数，默认为 1；非幂等请求需由调用方保证安全

#### Returns

`this`

***

### reuseTimeout()

> **reuseTimeout**(`timeout`): `this`

Defined in: [lib/undici/request.ts:96](https://github.com/maiyunnet/kebab/blob/master/lib/undici/request.ts#L96)

设置连接建立后允许承接新请求的最长时间

#### Parameters

##### timeout

`number`

秒数；非正数或无效值按未设置处理；达到后不再复用但不会中断在途请求，默认不限制

#### Returns

`this`

***

### save()

> **save**(`save`): `this`

Defined in: [lib/undici/request.ts:132](https://github.com/maiyunnet/kebab/blob/master/lib/undici/request.ts#L132)

设置后将直接保存到本地文件，不会返回，save 为本地实体路径

#### Parameters

##### save

`string`

#### Returns

`this`

***

### setHeader()

> **setHeader**(`name`, `val`): `this`

Defined in: [lib/undici/request.ts:170](https://github.com/maiyunnet/kebab/blob/master/lib/undici/request.ts#L170)

设置单条 header

#### Parameters

##### name

`string`

##### val

`string`

#### Returns

`this`

***

### timeout()

> **timeout**(`timeout`): `this`

Defined in: [lib/undici/request.ts:78](https://github.com/maiyunnet/kebab/blob/master/lib/undici/request.ts#L78)

设置请求有效期

#### Parameters

##### timeout

`number`

秒

#### Returns

`this`

***

### type()

> **type**(`type`): `this`

Defined in: [lib/undici/request.ts:62](https://github.com/maiyunnet/kebab/blob/master/lib/undici/request.ts#L62)

设置提交模式，json 还是普通 form

#### Parameters

##### type

`"form"` \| `"json"`

#### Returns

`this`
