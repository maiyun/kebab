[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/core](../index.md) / updateCode

# Function: updateCode()

> **updateCode**(`sourcePath`, `path`, `hosts?`, `config?`, `strict?`, `fullDirs?`): `Promise`\<`Record`\<`string`, \{ `result`: `boolean`; `return`: `string`; \}\>\>

Defined in: [lib/core.ts:1061](https://github.com/maiyunnet/kebab/blob/master/lib/core.ts#L1061)

上传并覆盖代码文件，写入成功后清理 fullDirs 内本次未发布的旧文件
上传时跳过 ZIP 内的 conf/config.json、含 pwd 或 skey 的 kebab.json、.js.map、.ts/.tsx/.scss、
.gitignore、AGENTS.md 及 abox/ 等非发布目录。全量清理时保留目标目录里的 config.json 和 kebab.json。

## Parameters

### sourcePath

`string`

zip 文件

### path

`string`

要更新的目标路径，无所谓是否 / 开头 / 结尾，是对方 kebab 的根据路径开始算起

### hosts?

`string`[] \| `"config"`

局域网多机部署，不设置默认本机部署

### config?

`string` \| `boolean` = `true`

是否自动更新 config 的 set.staticVer 为最新，默认更新，'0'|false-不更新,'1'|true-更新kebab.json若有,'2'|true-更新全局

### strict?

`boolean` = `true`

严格模式，只有存在的文件才会被覆盖，不存在则中途直接报错，默认为 true

### fullDirs?

readonly `string`[] = `[]`

要全量同步的目录列表，每项相对 path。
path 为 '/aa/bb/' 时，['ctr/'] 同步 '/aa/bb/ctr/'，['.'] 同步 '/aa/bb/'。
部署到 Kebab 运行根目录时只能指定子目录。省略 fullDirs 或传 [] 时只覆盖文件。

## Returns

`Promise`\<`Record`\<`string`, \{ `result`: `boolean`; `return`: `string`; \}\>\>

逐节点部署结果；文件写入、旧文件清理或配置更新失败时，该节点返回失败
