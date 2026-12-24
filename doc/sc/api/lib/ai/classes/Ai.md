[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/ai](../index.md) / Ai

# Class: Ai

Defined in: [lib/ai.ts:120](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L120)

## Constructors

### Constructor

> **new Ai**(`ctrEtc`, `opt`): `Ai`

Defined in: [lib/ai.ts:145](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L145)

#### Parameters

##### ctrEtc

[`IConfigAi`](../../../index/interfaces/IConfigAi.md) \| [`Ctr`](../../../sys/ctr/classes/Ctr.md)

##### opt

[`IOptions`](../interfaces/IOptions.md)

#### Returns

`Ai`

## Accessors

### link

#### Get Signature

> **get** **link**(): `OpenAI`

Defined in: [lib/ai.ts:244](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L244)

首次访问时获取或创建 OpenAI SDK 客户端

##### Returns

`OpenAI`

***

### protocol

#### Get Signature

> **get** **protocol**(): [`EPROTOCOL`](../enumerations/EPROTOCOL.md)

Defined in: [lib/ai.ts:280](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L280)

获取当前接口协议

##### Returns

[`EPROTOCOL`](../enumerations/EPROTOCOL.md)

***

### service

#### Get Signature

> **get** **service**(): [`ESERVICE`](../enumerations/ESERVICE.md)

Defined in: [lib/ai.ts:275](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L275)

获取当前服务商

##### Returns

[`ESERVICE`](../enumerations/ESERVICE.md)

## Methods

### chat()

创建 Chat Completions 对话，支持非流式与流式以及传入 AbortSignal 等请求选项

#### Param

**body**

OpenAI Chat Completions 请求体

#### Param

**options**

可选 OpenAI SDK 请求选项（如 signal、timeout、headers）

#### Call Signature

> **chat**(`body`, `options?`): `Promise`\<`false` \| `APIPromise`\<`ChatCompletion`\>\>

Defined in: [lib/ai.ts:448](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L448)

创建非流式对话

##### Parameters

###### body

`ChatCompletionCreateParamsNonStreaming`

###### options?

`RequestOptions`

##### Returns

`Promise`\<`false` \| `APIPromise`\<`ChatCompletion`\>\>

#### Call Signature

> **chat**(`body`, `options?`): `Promise`\<`false` \| `APIPromise`\<`Stream`\<`ChatCompletionChunk`\>\>\>

Defined in: [lib/ai.ts:453](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L453)

创建流式对话

##### Parameters

###### body

`ChatCompletionCreateParamsStreaming`

###### options?

`RequestOptions`

##### Returns

`Promise`\<`false` \| `APIPromise`\<`Stream`\<`ChatCompletionChunk`\>\>\>

***

### embedding()

> **embedding**(`body`, `options?`): `Promise`\<`false` \| `APIPromise`\<`CreateEmbeddingResponse`\>\>

Defined in: [lib/ai.ts:562](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L562)

创建文本向量，支持传入 AbortSignal 等请求选项

#### Parameters

##### body

`EmbeddingCreateParams`

OpenAI Embeddings 请求体

##### options?

`RequestOptions`

可选 OpenAI SDK 请求选项

#### Returns

`Promise`\<`false` \| `APIPromise`\<`CreateEmbeddingResponse`\>\>

上游向量响应；失败或主动中止时返回 false

***

### getError()

> **getError**(): [`IError`](../interfaces/IError.md) \| `null`

Defined in: [lib/ai.ts:289](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L289)

获取最近一次 AI 调用失败的错误详情
每次发起新调用前会自动清空；仅当最近一次调用返回 false 时有值。

#### Returns

[`IError`](../interfaces/IError.md) \| `null`

错误详情对象，未发生错误时返回 null

***

### image()

> **image**(`opt`): `Promise`\<`false` \| \{ `list`: `object`[]; `request`: `string`; `seed`: `number`; \}\>

Defined in: [lib/ai.ts:587](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L587)

生成图像，不支持 GEMINI、GROK 服务商

#### Parameters

##### opt

###### extend?

`boolean`

模型是否自动优化提示词，默认为 false，但有些服务商可能无效

###### imgs?

`string`[]

参考图，请注意模型是否支持，以及是否支持多张，仅支持 ALICN、ALIAS、ALINE、VOLCN、VOLAS 服务商

###### model

`string`

###### n?

`number`

生成图片的数量，默认为 1

###### negative?

`string`

负面提示词，用于引导模型避免生成某些内容

###### prompt

`string`

提示词

###### seed?

`number`

随机种子，默认为随机

###### size

`number`[]

长 x 宽，不同模型要求不同，如 [1664, 928]

#### Returns

`Promise`\<`false` \| \{ `list`: `object`[]; `request`: `string`; `seed`: `number`; \}\>

***

### poll()

> **poll**(`opt`): `Promise`\<`false` \| \{ `add?`: `number`; `end?`: `number`; `error?`: `string`; `start?`: `number`; `status`: `"FAILED"` \| `"PENDING"` \| `"RUNNING"` \| `"SUCCEEDED"` \| `"CANCELED"` \| `"UNKNOWN"`; `task`: `string`; `url?`: `string`; \}\>

Defined in: [lib/ai.ts:979](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L979)

轮询任务

#### Parameters

##### opt

###### task

`string`

###### type

`"video"`

#### Returns

`Promise`\<`false` \| \{ `add?`: `number`; `end?`: `number`; `error?`: `string`; `start?`: `number`; `status`: `"FAILED"` \| `"PENDING"` \| `"RUNNING"` \| `"SUCCEEDED"` \| `"CANCELED"` \| `"UNKNOWN"`; `task`: `string`; `url?`: `string`; \}\>

***

### response()

创建 Responses API 对话，支持 OpenAI、Gemini 与 Anthropic 协议，支持非流式与流式以及传入 AbortSignal 等请求选项

#### Param

**body**

OpenAI Responses API 请求体

#### Param

**options**

可选请求选项（如 signal、timeout、headers）

#### Call Signature

> **response**(`body`, `options?`): `Promise`\<`false` \| `Response`\>

Defined in: [lib/ai.ts:490](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L490)

创建非流式 Response

##### Parameters

###### body

`ResponseCreateParamsNonStreaming`

###### options?

`RequestOptions`

##### Returns

`Promise`\<`false` \| `Response`\>

#### Call Signature

> **response**(`body`, `options?`): `Promise`\<`false` \| `AsyncIterable`\<`ResponseStreamEvent`, `any`, `any`\>\>

Defined in: [lib/ai.ts:495](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L495)

创建流式 Response

##### Parameters

###### body

`ResponseCreateParamsStreaming`

###### options?

`RequestOptions`

##### Returns

`Promise`\<`false` \| `AsyncIterable`\<`ResponseStreamEvent`, `any`, `any`\>\>

***

### video()

> **video**(`opt`): `Promise`\<`false` \| \{ `request`: `string`; `seed`: `number`; `status`: `"FAILED"` \| `"PENDING"` \| `"RUNNING"` \| `"SUCCEEDED"` \| `"CANCELED"` \| `"UNKNOWN"`; `task`: `string`; \}\>

Defined in: [lib/ai.ts:796](https://github.com/maiyunnet/kebab/blob/master/lib/ai.ts#L796)

异步生成视频，仅支持 ALICN、ALIAS、ALINE

#### Parameters

##### opt

###### audio?

`string` \| `boolean`

视频声音，默认 false，true 代表自动配音，字符串代表自定义音频网址

###### duration?

`number`

视频时长，默认 2 秒

###### extend?

`boolean`

模型是否自动优化提示词，默认为 false，但有些服务商可能无效

###### imgs?

`string`[]

参考图，1 张为首帧，2 张为首尾帧

###### mode?

`"frame"` \| `"text"` \| `"ref"`

文本(默认)、首尾帧、参考图

###### model

`string`

###### negative?

`string`

负面提示词，用于引导模型避免生成某些内容

###### prompt

`string`

提示词，参考类可用 [I1] 指代图片，如 `[I1] 看向 [I2]`

###### ratio?

`"16:9"` \| `"9:16"` \| `"4:3"` \| `"3:4"` \| `"1:1"` \| `"21:9"`

比例，默认 16:9

###### resolution?

`"480p"` \| `"720p"` \| `"1080p"`

分辨率，默认 720p

###### seed?

`number`

随机种子，默认为随机，范围 0 - 2147483647

###### shot?

`"single"` \| `"multi"`

镜头，默认单镜头 single

#### Returns

`Promise`\<`false` \| \{ `request`: `string`; `seed`: `number`; `status`: `"FAILED"` \| `"PENDING"` \| `"RUNNING"` \| `"SUCCEEDED"` \| `"CANCELED"` \| `"UNKNOWN"`; `task`: `string`; \}\>
