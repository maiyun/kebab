[**Documents for @maiyunnet/kebab**](../../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../../index.md) / [lib/ai/shared](../index.md) / buildResponseObject

# Function: buildResponseObject()

> **buildResponseObject**(`opt`): `Response`

Defined in: [lib/ai/shared.ts:234](https://github.com/maiyunnet/kebab/blob/master/lib/ai/shared.ts#L234)

构造归一化后的 OpenAI Responses 对象

## Parameters

### opt

响应核心字段

#### error?

\{ `code`: `string`; `message`: `string`; \}

#### error.code

`string`

#### error.message

`string`

#### id

`string`

#### incompleteReason?

`"content_filter"` \| `"max_output_tokens"`

#### model

`string`

#### output

`Record`\<`string`, `unknown`\>[]

#### outputText

`string`

#### status

`"failed"` \| `"completed"` \| `"in_progress"` \| `"incomplete"`

#### usage?

\{ `input_tokens`: `number`; `input_tokens_details?`: \{ `cached_tokens`: `number`; \}; `output_tokens`: `number`; `output_tokens_details?`: \{ `reasoning_tokens`: `number`; \}; `total_tokens`: `number`; \}

#### usage.input_tokens

`number`

#### usage.input_tokens_details?

\{ `cached_tokens`: `number`; \}

#### usage.input_tokens_details.cached_tokens

`number`

#### usage.output_tokens

`number`

#### usage.output_tokens_details?

\{ `reasoning_tokens`: `number`; \}

#### usage.output_tokens_details.reasoning_tokens

`number`

#### usage.total_tokens

`number`

## Returns

`Response`

符合 OpenAI Responses 契约的响应对象
