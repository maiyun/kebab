[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [sys/ctr](../index.md) / Ctr

# Class: Ctr

Defined in: [sys/ctr.ts:185](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L185)

## Constructors

### Constructor

> **new Ctr**(`config`, `req`, `res?`): `Ctr`

Defined in: [sys/ctr.ts:275](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L275)

#### Parameters

##### config

[`IConfig`](../../../index/interfaces/IConfig.md)

##### req

`IncomingMessage` \| `Http2ServerRequest`

##### res?

`Http2ServerResponse`\<`Http2ServerRequest`\> \| `ServerResponse`\<`IncomingMessage`\>

#### Returns

`Ctr`

## Properties

### \_action

> `protected` **\_action**: `string` = `''`

Defined in: [sys/ctr.ts:191](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L191)

当前的 action 名

***

### \_cacheTTL

> `protected` **\_cacheTTL**: `number`

Defined in: [sys/ctr.ts:221](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L221)

页面浏览器客户端缓存（单位：秒）

***

### \_config

> `protected` `readonly` **\_config**: [`IConfig`](../../../index/interfaces/IConfig.md)

Defined in: [sys/ctr.ts:261](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L261)

vhost 的 kebab.json 以及全局常量

***

### \_cookie

> `protected` **\_cookie**: `Record`\<`string`, `string`\> = `{}`

Defined in: [sys/ctr.ts:212](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L212)

Cookie 数组

***

### \_files

> `protected` **\_files**: `Record`\<`string`, [`IPostFile`](../../../index/interfaces/IPostFile.md) \| [`IPostFile`](../../../index/interfaces/IPostFile.md)[]\> = `{}`

Defined in: [sys/ctr.ts:209](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L209)

上传的文件列表

***

### \_get

> `protected` **\_get**: `Record`\<`string`, `string`\>

Defined in: [sys/ctr.ts:197](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L197)

GET 数据

***

### \_headers

> `protected` **\_headers**: `IncomingHttpHeaders` = `{}`

Defined in: [sys/ctr.ts:194](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L194)

请求的 header 列表，key 均为小写

***

### \_httpCode

> `protected` **\_httpCode**: `number` = `0`

Defined in: [sys/ctr.ts:255](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L255)

自定义 http code

***

### \_input

> `protected` **\_input**: `string` = `''`

Defined in: [sys/ctr.ts:206](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L206)

原始 input 字符串

***

### \_locale

> `protected` **\_locale**: `string` = `'en'`

Defined in: [sys/ctr.ts:258](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L258)

当前语言名

***

### \_localeData

> `protected` **\_localeData**: `Record`\<`string`, `Record`\<`string`, `string`\>\> = `{}`

Defined in: [sys/ctr.ts:273](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L273)

本 ctr 的 locale data

***

### \_localeFiles

> `protected` **\_localeFiles**: `string`[] = `[]`

Defined in: [sys/ctr.ts:270](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L270)

本 ctr 已加载的语言文件列表

***

### \_param

> `protected` **\_param**: `string`[] = `[]`

Defined in: [sys/ctr.ts:188](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L188)

路由参数序列数组

***

### \_perf?

> `protected` `optional` **\_perf?**: `object`

Defined in: [sys/ctr.ts:224](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L224)

请求级性能与慢日志追踪对象，由 child 传入并在 middle 与控制器间共享

#### rproxy?

> `optional` **rproxy?**: `boolean`

#### slowMs?

> `optional` **slowMs?**: `number`

#### staticFile?

> `optional` **staticFile?**: `boolean`

***

### \_post

> `protected` **\_post**: `Record`\<`string`, [`Json`](../../../index/type-aliases/Json.md)\> = `{}`

Defined in: [sys/ctr.ts:203](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L203)

POST 数据

***

### \_rawPost

> `protected` **\_rawPost**: `Record`\<`string`, [`Json`](../../../index/type-aliases/Json.md)\> = `{}`

Defined in: [sys/ctr.ts:200](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L200)

原始 POST 数据

***

### \_req

> `protected` `readonly` **\_req**: `IncomingMessage` \| `Http2ServerRequest`

Defined in: [sys/ctr.ts:263](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L263)

***

### \_res

> `protected` `readonly` **\_res**: `Http2ServerResponse`\<`Http2ServerRequest`\> \| `ServerResponse`\<`IncomingMessage`\>

Defined in: [sys/ctr.ts:265](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L265)

***

### \_responseRate

> `protected` **\_responseRate**: `number` = `0`

Defined in: [sys/ctr.ts:249](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L249)

单个 HTTP 响应的正文限速，单位为字节/秒，默认 0 表示不限速

***

### \_sess

> `protected` **\_sess**: [`Session`](../../../lib/session/classes/Session.md) \| `null` = `null`

Defined in: [sys/ctr.ts:218](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L218)

Session --- 对象

***

### \_session

> `protected` **\_session**: `Record`\<`string`, `any`\> = `{}`

Defined in: [sys/ctr.ts:215](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L215)

Session 数组

***

### \_socket

> `protected` `readonly` **\_socket**: [`Socket`](../../../lib/ws/classes/Socket.md)

Defined in: [sys/ctr.ts:267](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L267)

***

### \_timer?

> `protected` `optional` **\_timer?**: `object`

Defined in: [sys/ctr.ts:300](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L300)

timeout 的 timer

#### callback

> **callback**: () => `void`

##### Returns

`void`

#### timeout

> **timeout**: `number`

#### timer

> **timer**: `Timeout`

***

### \_xsrf

> `protected` **\_xsrf**: `string` = `''`

Defined in: [sys/ctr.ts:252](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L252)

XSRF TOKEN 值

## Accessors

### \_isAvail

#### Get Signature

> **get** `protected` **\_isAvail**(): `boolean`

Defined in: [sys/ctr.ts:289](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L289)

当前用户连接是否还在连接中

##### Returns

`boolean`

***

### \_slowMs

#### Get Signature

> **get** `protected` **\_slowMs**(): `number` \| `undefined`

Defined in: [sys/ctr.ts:234](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L234)

获取当前请求的慢接口日志阈值（单位：毫秒），undefined 沿用全局 slowRequestMs，0 表示不记录慢日志

##### Returns

`number` \| `undefined`

#### Set Signature

> **set** `protected` **\_slowMs**(`ms`): `void`

Defined in: [sys/ctr.ts:239](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L239)

设置当前请求的慢接口日志阈值（单位：毫秒），0 表示不记录慢日志

##### Parameters

###### ms

`number` \| `undefined`

##### Returns

`void`

***

### timeout

#### Get Signature

> **get** **timeout**(): `number`

Defined in: [sys/ctr.ts:307](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L307)

获取当前过期时间（毫秒）

##### Returns

`number`

#### Set Signature

> **set** **timeout**(`num`): `void`

Defined in: [sys/ctr.ts:314](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L314)

设置当前过期时间（毫秒）

##### Parameters

###### num

`number`

##### Returns

`void`

## Methods

### \_asyncTask()

> `protected` **\_asyncTask**(`func`): `void`

Defined in: [sys/ctr.ts:348](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L348)

执行一段跳出堆栈的异步代码，代码执行完成前，热更新不会杀死当面进程 且 ftmp 临时文件不会被清除

#### Parameters

##### func

() => `void` \| `Promise`\<`void`\>

异步代码

#### Returns

`void`

***

### \_checkInput()

> `protected` **\_checkInput**(`input`, `rule`, `rtn`): `boolean`

Defined in: [sys/ctr.ts:823](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L823)

检测提交的数据类型

#### Parameters

##### input

`Record`\<`string`, [`Json`](../../../index/type-aliases/Json.md)\>

要校验的输入项

##### rule

`Record`\<`string`, [`Json`](../../../index/type-aliases/Json.md)[]\>

规则, int, double, num(可字符串), array, bool, string, ascii

##### rtn

`any`[]

返回值

#### Returns

`boolean`

***

### \_checkXInput()

> `protected` **\_checkXInput**(`input`, `rule`, `rtn`, `ignore?`): `boolean`

Defined in: [sys/ctr.ts:1011](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L1011)

检测提交的数据类型（会检测 XSRF）

#### Parameters

##### input

`Record`\<`string`, [`Json`](../../../index/type-aliases/Json.md)\>

要校验的输入项

##### rule

`Record`\<`string`, [`Json`](../../../index/type-aliases/Json.md)[]\>

规则, int, double, num(可字符串), array, bool, string, ascii

##### rtn

`any`[]

返回值

##### ignore?

`boolean` = `false`

忽略 xsrf 判断

#### Returns

`boolean`

***

### \_cross()

> `protected` **\_cross**(`opt?`): `boolean`

Defined in: [sys/ctr.ts:1273](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L1273)

开启跨域请求

#### Parameters

##### opt?

可选 CORS 配置
返回 true 接续执行，返回 false 需要中断用户本次访问（options 请求）

###### credentials?

`boolean`

是否允许发送凭据（cookie），默认 false

###### headers?

`string`

允许的请求头，默认 '*'

###### methods?

`string`

允许的方法，默认 '*'

###### origins?

`string`[]

允许的来源列表，默认 '*'

#### Returns

`boolean`

***

### \_device()

> `protected` **\_device**(): `"unknown"` \| `"android"` \| `"linux"` \| `"windows"` \| `"macintosh"` \| `"ipad"`

Defined in: [sys/ctr.ts:1064](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L1064)

根据用户 ua 获取当前用户的设备类型

#### Returns

`"unknown"` \| `"android"` \| `"linux"` \| `"windows"` \| `"macintosh"` \| `"ipad"`

***

### \_enabledXsrf()

> `protected` **\_enabledXsrf**(`opt?`): `void`

Defined in: [sys/ctr.ts:1031](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L1031)

当前页面开启 XSRF 支持（主要检测 cookie 是否存在）
如果当前页面有 CDN，请不要使用

#### Parameters

##### opt?

###### domain?

`string`

#### Returns

`void`

***

### \_end()

> `protected` **\_end**(`code?`, `reason?`): `void`

Defined in: [sys/ctr.ts:1384](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L1384)

主动关闭当前 socket 连接

#### Parameters

##### code?

`number` = `1000`

WebSocket 关闭码

##### reason?

`string` = `''`

关闭原因

#### Returns

`void`

***

### \_getBasicAuth()

> `protected` **\_getBasicAuth**(`user`, `pwd`): `string`

Defined in: [sys/ctr.ts:1057](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L1057)

获取 Auth 字符串，用于客户端提交

#### Parameters

##### user

`string`

用户名

##### pwd

`string`

密码

#### Returns

`string`

***

### \_getLocale()

> `protected` **\_getLocale**(): `string`

Defined in: [sys/ctr.ts:1264](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L1264)

获取当前语言名

#### Returns

`string`

***

### \_getLocaleJsonString()

> `protected` **\_getLocaleJsonString**(): `string`

Defined in: [sys/ctr.ts:1252](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L1252)

根据当前后台语言包设置情况获取 JSON 字符串传输到前台

#### Returns

`string`

string

***

### \_getMemoryUsage()

> `protected` **\_getMemoryUsage**(): `number`

Defined in: [sys/ctr.ts:498](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L498)

获取截止当前内存的使用情况

#### Returns

`number`

***

### \_getRunTime()

> `protected` **\_getRunTime**(`ms?`): `number`

Defined in: [sys/ctr.ts:490](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L490)

获取截止当前时间的总运行时间

#### Parameters

##### ms?

`boolean` = `false`

为 true 为毫秒，否则为秒

#### Returns

`number`

***

### \_handleFormData()

> `protected` **\_handleFormData**(`events?`, `limits?`): `Promise`\<`boolean`\>

Defined in: [sys/ctr.ts:1394](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L1394)

获取 formdata 的信息

#### Parameters

##### events?

[`IFormDataEvents`](../../route/interfaces/IFormDataEvents.md) = `{}`

文件处理情况

##### limits?

[`IFormDataLimits`](../../route/interfaces/IFormDataLimits.md) = `{}`

上传限制

#### Returns

`Promise`\<`boolean`\>

是否解析成功；失败原因通过 events.onerror 通知，连接中断时可能无法发送响应

***

### \_l()

> **\_l**(`key`, `data?`): `string`

Defined in: [sys/ctr.ts:1317](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L1317)

获取语言包值

#### Parameters

##### key

`string`

##### data?

`string`[]

要替换的数据

#### Returns

`string`

***

### \_loadData()

> `protected` **\_loadData**\<`T`\>(`dataPath`): `Promise`\<`false` \| `T` \| `null`\>

Defined in: [sys/ctr.ts:1137](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L1137)

获取 data JSON 数据

#### Type Parameters

##### T

`T`

#### Parameters

##### dataPath

`string`

data 目录下的文件路径（不含 .json 扩展名）

#### Returns

`Promise`\<`false` \| `T` \| `null`\>

***

### \_loadLocale()

> `protected` **\_loadLocale**(`loc`, `pkg?`): `Promise`\<`boolean`\>

Defined in: [sys/ctr.ts:1196](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L1196)

设定语言并加载语言包

#### Parameters

##### loc

`string`

要加载的目标语言

##### pkg?

`string` = `'default'`

包名，为空自动填充为 default

#### Returns

`Promise`\<`boolean`\>

***

### \_loadReactPage()

> `protected` **\_loadReactPage**(`path`, `props?`, `opt?`): `Promise`\<`string`\>

Defined in: [sys/ctr.ts:538](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L538)

加载 React 全页面进行 SSR 渲染，组件需渲染完整 HTML 文档（含 html/head/body），无需 EJS
框架自动注入 props：_urlBase/_urlFull/_urlStc/_staticVer/_staticPath/_staticPathFull
多语言：自动注入 _locale（当前语言名）和 _localeData（当前语种已载语言包的合并键值对）
组件内创建：const l = (key: string, ...args: string[]): string => { let i = 0; return (_localeData[key] ?? key).replace(/\?/g, () => args[i++] ?? ''); };

#### Parameters

##### path

`string`

页面组件路径（相对于 stc/ 目录，不含扩展名，tsx 编译后的 .js）

##### props?

`Record`\<`string`, [`Json`](../../../index/type-aliases/Json.md)\> = `{}`

传入组件的 props，框架常量自动合并，整体序列化为内联 JSON 供客户端水合复用

##### opt?

[`IReactPageOptions`](../interfaces/IReactPageOptions.md) = `{}`

可选配置

#### Returns

`Promise`\<`string`\>

***

### \_loadView()

> `protected` **\_loadView**(`viewPath`, `data?`): `Promise`\<`string`\>

Defined in: [sys/ctr.ts:507](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L507)

加载视图

#### Parameters

##### viewPath

`string`

视图目录下的文件路径（不含 .ejs 扩展名）

##### data?

`any` = `{}`

#### Returns

`Promise`\<`string`\>

***

### \_location()

> `protected` **\_location**(`location`, `httpCode?`): `false`

Defined in: [sys/ctr.ts:1162](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L1162)

跳转，支持相对本项目根路径的路径或绝对路径

#### Parameters

##### location

`string`

相对或绝对网址

##### httpCode?

[`TRedirectHttpCode`](../type-aliases/TRedirectHttpCode.md) = `302`

HTTP 重定向状态码，默认 302

#### Returns

`false`

***

### \_ping()

> `protected` **\_ping**(`data?`): `boolean`

Defined in: [sys/ctr.ts:1367](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L1367)

发送 socket ping

#### Parameters

##### data?

`string` \| `Buffer`\<`ArrayBufferLike`\>

要发送的信息

#### Returns

`boolean`

***

### \_pong()

> `protected` **\_pong**(`data?`): `boolean`

Defined in: [sys/ctr.ts:1375](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L1375)

发送 socket pong

#### Parameters

##### data?

`string` \| `Buffer`\<`ArrayBufferLike`\>

要发送的信息

#### Returns

`boolean`

***

### \_startSession()

> `protected` **\_startSession**(`link`, `auth?`, `opt?`): `Promise`\<`boolean`\>

Defined in: [sys/ctr.ts:1178](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L1178)

开启 Session

#### Parameters

##### link

[`Pool`](../../../lib/db/pool/classes/Pool.md) \| [`Kv`](../../../lib/kv/classes/Kv.md)

Kv 或 Db 实例

##### auth?

`boolean` = `false`

开启请求凭据读取，使用 opt.header 或 Authorization / GET、POST 的 _auth；提供无效凭据不回退 Cookie

##### opt?

[`IOptions`](../../../lib/session/interfaces/IOptions.md) = `{}`

Session 选项，cookie 为 false 时不读取或写入 Cookie

#### Returns

`Promise`\<`boolean`\>

是否初始化成功，匿名会话也返回 true

***

### \_valibot()

> `protected` **\_valibot**\<`TSchema`\>(`schema`, `input`, `options?`): [`TValibotResult`](../type-aliases/TValibotResult.md)\<`TSchema`\>

Defined in: [sys/ctr.ts:742](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L742)

使用 Valibot schema 校验并解析输入，成功后 output 会自动推导类型

#### Type Parameters

##### TSchema

`TSchema` *extends* [`GenericSchema`](../../../lib/core/namespaces/v/type-aliases/GenericSchema.md)

#### Parameters

##### schema

`TSchema`

Valibot 同步 schema

##### input

`unknown`

待校验的输入

##### options?

[`IValibotOptions`](../interfaces/IValibotOptions.md)\<[`InferIssue`](../../../lib/core/namespaces/v/type-aliases/InferIssue.md)\<`TSchema`\>\>

Valibot 配置和自定义客户端返回值

#### Returns

[`TValibotResult`](../type-aliases/TValibotResult.md)\<`TSchema`\>

可判别的校验结果

***

### \_valibotx()

> `protected` **\_valibotx**\<`TSchema`\>(`schema`, `input`, `options?`): [`TValibotResult`](../type-aliases/TValibotResult.md)\<`TSchema`, [`IValibotXsrfIssue`](../interfaces/IValibotXsrfIssue.md) \| [`InferIssue`](../../../lib/core/namespaces/v/type-aliases/InferIssue.md)\<`TSchema`\>\>

Defined in: [sys/ctr.ts:766](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L766)

使用 Valibot schema 校验并解析输入，同时检测 XSRF

#### Type Parameters

##### TSchema

`TSchema` *extends* [`GenericSchema`](../../../lib/core/namespaces/v/type-aliases/GenericSchema.md)

#### Parameters

##### schema

`TSchema`

Valibot 同步 schema

##### input

`unknown`

待校验的输入

##### options?

[`IValibotXOptions`](../interfaces/IValibotXOptions.md)\<[`InferIssue`](../../../lib/core/namespaces/v/type-aliases/InferIssue.md)\<`TSchema`\>\>

Valibot 配置、自定义客户端返回值和 XSRF 选项

#### Returns

[`TValibotResult`](../type-aliases/TValibotResult.md)\<`TSchema`, [`IValibotXsrfIssue`](../interfaces/IValibotXsrfIssue.md) \| [`InferIssue`](../../../lib/core/namespaces/v/type-aliases/InferIssue.md)\<`TSchema`\>\>

可判别的校验结果

***

### \_writeBinary()

> `protected` **\_writeBinary**(`data`): `boolean`

Defined in: [sys/ctr.ts:1359](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L1359)

发送 socket 二进制

#### Parameters

##### data

`string` \| `Buffer`\<`ArrayBufferLike`\> \| (`string` \| `Buffer`\<`ArrayBufferLike`\>)[]

要发送的信息

#### Returns

`boolean`

***

### \_writeResult()

> `protected` **\_writeResult**(`data`): `boolean`

Defined in: [sys/ctr.ts:1351](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L1351)

发送结果对象文本

#### Parameters

##### data

`any`

要发送的结果对象，如 [0, 'Failed.']

#### Returns

`boolean`

***

### \_writeText()

> `protected` **\_writeText**(`data`): `boolean`

Defined in: [sys/ctr.ts:1343](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L1343)

发送 socket 文本

#### Parameters

##### data

`string` \| `Buffer`\<`ArrayBufferLike`\> \| (`string` \| `Buffer`\<`ArrayBufferLike`\>)[]

要发送的信息

#### Returns

`boolean`

***

### getAuthorization()

> **getAuthorization**(): `false` \| \{ `pwd`: `string`; `type`: `"basic"`; `user`: `string`; \} \| \{ `token`: `string`; `type`: `"bearer"`; \}

Defined in: [sys/ctr.ts:1086](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L1086)

按 Authorization、GET _auth、POST _auth 顺序读取鉴权信息，空值或格式错误不回退

#### Returns

`false` \| \{ `pwd`: `string`; `type`: `"basic"`; `user`: `string`; \} \| \{ `token`: `string`; `type`: `"bearer"`; \}

Basic Auth、Bearer Token 或 false（未提供或格式无效）

***

### getPrototype()

#### Call Signature

> **getPrototype**(`name`): [`IConfig`](../../../index/interfaces/IConfig.md)

Defined in: [sys/ctr.ts:372](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L372)

获取类内部的 prototype

##### Parameters

###### name

`"_config"`

##### Returns

[`IConfig`](../../../index/interfaces/IConfig.md)

#### Call Signature

> **getPrototype**(`name`): [`Session`](../../../lib/session/classes/Session.md) \| `null`

Defined in: [sys/ctr.ts:373](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L373)

获取类内部的 prototype

##### Parameters

###### name

`"_sess"`

##### Returns

[`Session`](../../../lib/session/classes/Session.md) \| `null`

#### Call Signature

> **getPrototype**(`name`): `IncomingHttpHeaders`

Defined in: [sys/ctr.ts:374](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L374)

获取类内部的 prototype

##### Parameters

###### name

`"_headers"`

##### Returns

`IncomingHttpHeaders`

#### Call Signature

> **getPrototype**(`name`): `IncomingMessage` \| `Http2ServerRequest`

Defined in: [sys/ctr.ts:375](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L375)

获取类内部的 prototype

##### Parameters

###### name

`"_req"`

##### Returns

`IncomingMessage` \| `Http2ServerRequest`

#### Call Signature

> **getPrototype**(`name`): `Http2ServerResponse`\<`Http2ServerRequest`\> \| `ServerResponse`\<`IncomingMessage`\>

Defined in: [sys/ctr.ts:376](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L376)

获取类内部的 prototype

##### Parameters

###### name

`"_res"`

##### Returns

`Http2ServerResponse`\<`Http2ServerRequest`\> \| `ServerResponse`\<`IncomingMessage`\>

#### Call Signature

> **getPrototype**(`name`): [`Socket`](../../../lib/ws/classes/Socket.md)

Defined in: [sys/ctr.ts:377](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L377)

获取类内部的 prototype

##### Parameters

###### name

`"_socket"`

##### Returns

[`Socket`](../../../lib/ws/classes/Socket.md)

#### Call Signature

> **getPrototype**(`name`): `Record`\<`string`, [`Json`](../../../index/type-aliases/Json.md)\>

Defined in: [sys/ctr.ts:378](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L378)

获取类内部的 prototype

##### Parameters

###### name

`"_get"` \| `"_rawPost"` \| `"_post"` \| `"_session"`

##### Returns

`Record`\<`string`, [`Json`](../../../index/type-aliases/Json.md)\>

#### Call Signature

> **getPrototype**(`name`): `string`

Defined in: [sys/ctr.ts:379](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L379)

获取类内部的 prototype

##### Parameters

###### name

`"_input"`

##### Returns

`string`

#### Call Signature

> **getPrototype**(`name`): `any`

Defined in: [sys/ctr.ts:380](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L380)

获取类内部的 prototype

##### Parameters

###### name

`string`

##### Returns

`any`

***

### onClose()

> **onClose**(): `void` \| `Promise`\<`void`\>

Defined in: [sys/ctr.ts:474](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L474)

WebSocket 下连接被终止后会自动被调用的事件，可重写此方法

#### Returns

`void` \| `Promise`\<`void`\>

***

### onData()

> **onData**(`data`, `opcode`): `any`

Defined in: [sys/ctr.ts:439](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L439)

WebSocket 下当收到数据时会自动被调用的事件，即只文本和二进制数据，返回内容会被发送给 socket

#### Parameters

##### data

`string` \| `Buffer`\<`ArrayBufferLike`\>

数据

##### opcode

[`EOpcode`](../../../lib/ws/enumerations/EOpcode.md)

操作码

#### Returns

`any`

返回内容会被发送给 socket；若返回 false 则连接会被中断；不返回则不发送任何内容

***

### onDrain()

> **onDrain**(): `void` \| `Promise`\<`void`\>

Defined in: [sys/ctr.ts:460](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L460)

WebSocket 下连接恢复可写入状态后会调用此事件，可重写此方法

#### Returns

`void` \| `Promise`\<`void`\>

***

### onEnd()

> **onEnd**(): `void` \| `Promise`\<`void`\>

Defined in: [sys/ctr.ts:467](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L467)

WebSocket 下连接被 end 后会自动被调用的事件，可重写此方法

#### Returns

`void` \| `Promise`\<`void`\>

***

### onLoad()

> **onLoad**(): `string` \| `boolean` \| [`DbValue`](../../../index/type-aliases/DbValue.md)[] \| `Promise`\<`string` \| `boolean` \| [`DbValue`](../../../index/type-aliases/DbValue.md)[]\>

Defined in: [sys/ctr.ts:398](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L398)

实例化后会执行的方法，可重写此方法

#### Returns

`string` \| `boolean` \| [`DbValue`](../../../index/type-aliases/DbValue.md)[] \| `Promise`\<`string` \| `boolean` \| [`DbValue`](../../../index/type-aliases/DbValue.md)[]\>

返回 true 或 undefined 则继续执行 onReady，否则中止且对应的返回值将作为输出结果（WebSocket 下中止将断开连接）

***

### onMessage()

> **onMessage**(`data`, `opcode`): `boolean` \| `Promise`\<`boolean` \| `undefined`\> \| `undefined`

Defined in: [sys/ctr.ts:451](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L451)

包含所有 opcode 的消息，若要发送数据需自行调用 write 方法，data 恒定为原始 buffer
返回 false 则不会执行默认方法，一般请什么都不要返回
返回 false 链接也不会中断

#### Parameters

##### data

`Buffer`

数据

##### opcode

[`EOpcode`](../../../lib/ws/enumerations/EOpcode.md)

opcode

#### Returns

`boolean` \| `Promise`\<`boolean` \| `undefined`\> \| `undefined`

***

### onReady()

> **onReady**(): `string` \| `boolean` \| [`DbValue`](../../../index/type-aliases/DbValue.md)[] \| `Promise`\<`string` \| `boolean` \| [`DbValue`](../../../index/type-aliases/DbValue.md)[]\>

Defined in: [sys/ctr.ts:407](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L407)

onLoad 执行后会执行的方法，可重写此方法

#### Returns

`string` \| `boolean` \| [`DbValue`](../../../index/type-aliases/DbValue.md)[] \| `Promise`\<`string` \| `boolean` \| [`DbValue`](../../../index/type-aliases/DbValue.md)[]\>

返回 true 或 undefined 则继续执行 action，否则中止且对应的返回值将作为输出结果（WebSocket 下中止将断开连接）

***

### onReqStart()

> **onReqStart**(): `number` \| `Promise`\<`number`\>

Defined in: [sys/ctr.ts:482](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L482)

请求发送开始时调用（仅会在 middle 内触发）

#### Returns

`number` \| `Promise`\<`number`\>

1-自动处理 POST (默认)，0-框架不自动处理 POST，-1-流程中断 (通常用于代理/反代场景)

***

### onUnload()

> **onUnload**(`rtn`): `string` \| `boolean` \| [`DbValue`](../../../index/type-aliases/DbValue.md)[] \| `Promise`\<`string` \| `boolean` \| [`DbValue`](../../../index/type-aliases/DbValue.md)[]\>

Defined in: [sys/ctr.ts:417](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L417)

整个结束前会执行本方法，可重写此方法对输出结果再处理一次（Websocket 模式无效）

#### Parameters

##### rtn

`string` \| `boolean` \| [`DbValue`](../../../index/type-aliases/DbValue.md)[]

之前用户的输出结果

#### Returns

`string` \| `boolean` \| [`DbValue`](../../../index/type-aliases/DbValue.md)[] \| `Promise`\<`string` \| `boolean` \| [`DbValue`](../../../index/type-aliases/DbValue.md)[]\>

处理后的输出结果，将作为最终发送给客户端的内容

***

### onUpgrade()

> **onUpgrade**(): `object`

Defined in: [sys/ctr.ts:426](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L426)

WebSocket 下在建立 Server 连接之前可对 WebSocket 的信息进行配置

#### Returns

`object`

WebSocket 配置参数，包含自定义 header 和超时时间

##### headers?

> `optional` **headers?**: `OutgoingHttpHeaders`

##### timeout?

> `optional` **timeout?**: `number`

***

### setPrototype()

> **setPrototype**(`name`, `val`): `void`

Defined in: [sys/ctr.ts:386](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L386)

设置类内部的 prototype

#### Parameters

##### name

`string`

##### val

`string` \| `string`[] \| `Record`\<`string`, `any`\> \| `IncomingHttpHeaders` \| [`Session`](../../../lib/session/classes/Session.md) \| [`Socket`](../../../lib/ws/classes/Socket.md) \| `null`

#### Returns

`void`
