# 快速开始

## 安装

执行 `npm i @maiyunnet/kebab` 安装最新版，安装后，执行 `npx kebab init` 进行初始化，然后执行 `npx kebab` 启动项目。

也可以使用 pm2 启动项目，执行 `pm2 start npx --name "kebab" -- kebab` 即可。

内置示例仅在全局 `conf/config.json` 的 `debug` 为布尔值 `true` 时开放。为 `false` 或未设置时，示例的 HTTP 请求返回 403，WebSocket 连接关闭；检查早于示例中间件、代理及静态资源处理。普通业务项目不受此限制。

初始化命令默认设置 `debug: true`。生产环境应改为 `false` 并重载配置；开发环境开启示例时，仍应通过本机或受控开发网络访问，Host 限制不能替代身份认证。

## 目录

项目初始化后，会生成一些基础文件和目录，介绍如下：

- `conf/`: 配置
  - `cert/`: 证书
  - `vhost/`: 虚拟主机配置
  - `cert.json`: 框架自动引入的证书配置
  - `config.json`: 框架的所有配置内容（如 db、kv 等连接信息也在本文件）
- `ftmp/`: 上传文件的临时存放
- `ind/`: 后台独立应用，可随 Kebab 托管启动，也可用 `npx kebab --ind xxx` 独立启动
- `lib/`: 用户编写的库
- `log/`: 日志
- `mod/`: 用户定义的模型

## 日志清理与慢接口日志

在全局 `conf/config.json` 中可配置以下可选参数（`npx kebab init` 会自动补齐默认值，也可查阅 API 文档中的 `globalConfig`）：

- `logFormat`: 日志格式，`'jsonl'`（默认）或 `'csv'`。
- `slowRequestMs`: 慢接口日志阈值（ms），默认 `1000`，`0` 关闭。超过阈值或 504 超时的动态请求与反向代理会写入 `log/<hostname>-slow/`；静态文件直出不记慢日志。访问日志 `-visit` 在请求结束时写入，JSONL 附带 `method`、`status`、`costMs`（不含 `_asyncTask` 耗时）、`asyncMs`、`aborted`、`rproxy`。
- `slowSqlMs`: 慢 SQL 告警阈值（ms），默认 `200`，`0` 关闭。
- `logRetention`: Master 定时日志清理策略，默认每 `intervalHours`（`12` 小时）巡检一次，按 `YYYY/MM/DD` 整天删除过期目录并跳过 `log/cron/`、`log/lock.txt` 与符号链接；传 `false` 关闭自动清理：
  - `visitDays`: `*-visit` 保留天数，默认 `14`（`0` 不清理）；
  - `defaultDays`: 其他日志（`-error`、`-warning`、`-slow`、`system-*` 等）保留天数，默认 `30`（`0` 不清理）；
  - `monitorDays`: `log/monitor/` 保留天数，默认 `14`（`0` 不按天清理）；
  - `monitorMaxMb`: `log/monitor/` 总容量上限（MB），默认 `1024`（`0` 不按容量清理），超限时按时间从旧到新淘汰事件目录。

单个接口（含 `onReqStart` 中的 `rproxy`）可在 `middle` 或控制器内通过 `this._slowMs` 独立覆盖阈值，与 `this._cacheTTL` 用法一致：设为具体毫秒数（如 `this._slowMs = 5000`）放宽该接口阈值，设为 `0` 关闭该接口慢日志。
- `www/`: 网站根目录
  - `站点名或网址` - 例如 example.com、example，可多层
    - `ctr/`: 控制器目录
    - `data/`: 数据目录，存放语言文件等
      - `locale/`: 语言文件目录
    - `stc/`: 静态资源目录
    - `view/`: 视图目录，存放 ejs 文件
    - `ws/`: WebSocket 目录

## RPC 管理通信

管理端和被管理节点须使用相同的当前 RPC 协议；旧版 ECB 请求不再接受，升级时需同时更新两端。`rpcSecret` 至少 32 个字符，拒绝空白、占位值和明显重复值。初始化缺省值由 32 个随机字节生成，已有配置不会自动替换；各管理节点使用约定的密钥。

命令使用 AES-256-GCM 认证加密，绑定 HTTP 方法及完整请求体的 SHA-256 摘要。接收端在执行动作前验证正文；时间戳允许前后 5 秒，同一 master 进程内的 nonce 在有效期内只接受一次。认证失败统一返回 401，按直连 IP 限制失败尝试并限制审计输出频率。

`updateCode()` 通过独立文件流向各节点发送 ZIP，压缩包上限 512 MiB；上传先保存到受限临时文件，摘要校验通过后部署，失败或处理结束后清理。`sendVhost()` 的 JSON 正文上限为 50 MiB。

RPC 仍使用 HTTP，正文和响应不提供传输保密，nonce 缓存不跨 master 完全重启或共享密钥的其他节点。管理端口应处于受控网络，或经 VPN/TLS 隧道访问；认证协议不替代网络隔离。

批量管理使用发起节点的 `rpcPort` 连接各目标。HTTP RPC 的逐节点结果以 `主机:端口` 为键，包括通过本机回环地址发送的请求。调用时 `hosts` 仍传主机名或 IP。连接被拒绝、连接超时、等待响应头超时和读取正文超时会分别返回对应的错误。通过进程间通信执行的本机命令仍以本机回环地址为键。

`lCore.ls()` 的路径相对运行根目录，首尾 `/` 可省略；接收端校验真实文件路径，拒绝越界的 `..` 和指向根目录外的软链接。根目录内的软链接仍可使用。

## 全量更新代码目录

`updateCode(zip, path, hosts, config, strict, fullDirs)` 可用第六个参数指定要全量同步的目录。每一项都相对部署路径 `path`。

- `path` 为 `'/aa/bb/'`，`fullDirs` 为 `['ctr/']`，同步 `/aa/bb/ctr/`。
- `path` 为 `'/aa/bb/'`，`fullDirs` 为 `['.']`，同步整个 `/aa/bb/`。
- `path` 为 `'/'`，只能指定 Kebab 运行根下的子目录。

省略 `fullDirs` 或传入 `[]` 时沿用覆盖部署。下面是从运行根目录一次同步两个子目录的示例。

```ts
const results = await lCore.updateCode(zip, '/', 'config', '1', false, [
    'www/app/ctr/',
    'www/app/stc/',
]);
```

全量目录应由部署独占，每个目录至少包含一个通过过滤的非配置文件。所有文件写入成功后，节点删除全量目录里本次未发布的旧文件，同时移除 ZIP 中没有且清理后为空的子目录。上传过滤（开发文件、开发目录、`abox/`、`.cga` 同名源码目录与项目子目录白名单）仅用于跳过 ZIP 写入；全量清理只保留软链接、本地配置文件（`config.json`、`kebab.json`）和 `node_modules/`，其余未随本次发布的旧文件与遗留目录都会在选中范围内清理。写入或清理失败可在排除故障后用同一包重试。

## 全量更新虚拟主机配置

`lCore.sendVhost(files, hosts?)` 全量替换目标节点的 `conf/vhost/`，未提交的旧文件及子目录会被移除。`files` 是文件名到 JSON 原文的非空集合，仅接受直接 `.json` 文件名，不允许路径及大小写重名；每份 JSON 为 `IVhost` 或 `IVhost[]`。文件原文会被保留。

```ts
import * as lCore from '@maiyunnet/kebab/lib/core.js';

const results = await lCore.sendVhost({
    'default.json': '{"domains":["*"],"root":"default/"}',
    'sites.json': '[{"domains":["example.com"],"root":"example.com/"}]',
}, 'config');
```

省略 `hosts` 或传入空列表时更新本机；传入 `'config'` 使用全局 `hosts`，也可指定节点列表。各节点独立返回 `{ result, return }`，失败节点可单独重试。接收端复用 RPC 鉴权，通过 POST body 接收配置，不传输证书或全局配置。

同一节点串行执行替换。全部文件校验、写入临时目录成功后，才备份旧目录并切换；切换失败会恢复旧目录。若恢复也失败，返回信息会给出保留的备份目录，需人工恢复；目标 `vhost` 本身是软链接或普通文件时拒绝更新。替换包含两次目录重命名，过程中不要同时执行 reload 或手动修改该目录。

此方法不自动 reload，成功仅表示磁盘目录替换完成。确认各节点结果后，自行调用 `sendReload()`；部分节点失败时只向成功节点发送 reload。现有 reload 返回成功表示通知已发送，不代表所有 worker 已加载完成。

## 请求主机与完整 URL

控制器通过 `this._config.const.hostCanonical` 获取用于 URL 的主机地址：HTTPS 的 443 和 HTTP 的 80 端口会省略，其余端口及 IPv6 方括号保留。`host`、`hostname` 和 `hostport` 保留原有含义。`urlOrigin`、`urlFull` 和 `urlStcFull` 使用 `hostCanonical` 生成，SSR 注入的 `_urlFull`、默认 `_staticPathFull` 同步省略默认端口。

`lText.urlAtom()` 按完整路径段处理 `.` 和 `..`，保留普通文件名、查询串和片段中的文本；相对路径中无法抵消的 `..` 会保留。`urlResolve(from, to, true)` 将 `from` 视为目录，越界时返回基准目录；文件系统访问仍须校验真实路径及软链接。

查询串和表单解析中的 `+` 表示空格，需要传递字面加号时使用 `%2B`；重复参数仍返回字符串数组。

## 访问日志

HTTP 和 WebSocket 请求匹配有效 vhost 后即写入一条 `-visit` 日志，覆盖反代、静态文件、404 和中间件提前响应。记录发生在路由和控制器执行前；`onReqStart()` 返回 `-1` 不影响记录，控制器与 `rproxy()` 不再额外记录。

访问 URL 使用本次连接的协议、请求 Host（HTTP/2 为 `:authority`）及原始路径、查询串；UA 和来源 IP 直接从请求头与连接获取，无需解析请求体。此记录表示请求到达，不包含最终响应状态或耗时。

`Core.log` 不采集 Cookie、Session 或请求体。JSONL 和 CSV 均不包含 Cookie、Session 字段。旧日志内容不变。

## HTTP 响应限速

在控制器中设置 `_responseRate` 即可限制单个响应正文的输出速度。单位为字节/秒，使用正数，默认 `0`（或非正数）表示不限速。中间控制器可以设置默认值，实际控制器可以覆盖。

```ts
public download() {
    this._responseRate = 2 * 1024 * 1024;
    this._res.setHeader('content-type', 'application/octet-stream');
    return lFs.createReadStream(filePath);
}
```

返回字符串、Buffer、JSON 或可读流时，框架按压缩后发送的正文字节计量。文件生成器需要主动写入流时，直接创建 `stream.PassThrough` 交给生成器写入并返回该流，即可复用框架的响应头、压缩与限速管道；直接写入原生 `_res` 会绕过限速管道。

## React 页面与浏览器资源

控制器负责业务数据与权限判断，再将可公开的 props 传入 `_loadReactPage()`。`stc/` 中的 React 页面及组件用于 SSR 和浏览器水合；Node 加载 TypeScript 生成的 `.page.js`，浏览器加载构建生成的 `.page.bundle.js`、共享 chunk 和 CSS。静态资源仍可公开访问，不应在这些组件或水合 props 中放置服务端秘密。

水合数据以 JSON 嵌入页面，框架会转义 `<`，浏览器解析后恢复原始值。`hydrate: false` 仅输出渲染后的 HTML。

## 代理请求头模式

HTTP `rproxy` 会校验拼接后的目标 URL；协议必须为 HTTP 或 HTTPS，且 origin 必须与配置的上游一致，否则返回 `false`。

`lib/undici` 和 `lib/ws` 的 `rproxy` 支持三种 `proxyMode`，`mproxy` 支持 `passthrough` 和 `request`：

| 值 | 请求头行为 |
|---|---|
| `passthrough`（默认） | 使用目标 Host，其余通过基础过滤的头继续透传，包括已有代理及 CDN 来源头，不自动生成来源头 |
| `request` | 使用目标 Host，清理已有代理来源头，不主动提供原始访问的主机、协议或 IP |
| `reverse` | 使用外部 Host（HTTP/2 优先 `:authority`），设置 `X-Forwarded-Host`、`X-Forwarded-Proto`、`X-Forwarded-For`、`X-Real-IP` |

不传 `proxyMode` 等同于 `passthrough`，保留既有行为。透传仍经过基础过滤及业务 `filter`，连接控制头和 HTTP/2 伪头不直接转发。

`reverse` 的协议和 IP 默认来自实际连接；`request` 和 `reverse` 均清理已有来源头，避免把来路自报的信息当成可信代理信息。清理范围见 [getProxyHeaders](api/lib/undici/proxy/variables/getProxyHeaders.md)。原 Host 的非默认端口和 IPv6 方括号原样保留，目标 URL 仍决定连接地址和 TLS 目标名称。

`mproxy` 的入站 Host 是代理入口，目标地址来自 `url` 参数，因此不支持 `reverse`。在提供 `mproxy` 服务的控制器中设置 `proxyMode`；它不属于客户端 `request` 或 `connect` 的 `mproxy` 连接配置。

```ts
await lUndici.rproxy(this, {
    '': 'http://origin.example.test/',
}, {
    'proxyMode': 'reverse',
});
```

`headers` 是业务显式覆盖，优先于模式结果，头名不区分大小写。经过可信 CDN 时，先验证 CDN 身份，再通过 `headers` 提供已验证的外部协议和客户端 IP；不能直接信任公网传入的 `X-Forwarded-*`。Gitea 等应用仍须正确设置自身对外 URL。

`filter` 继续负责来路及响应头过滤；模式仅处理发往上游的请求头，不改变响应头。Cookie、Authorization、Origin、Referer 保留原有业务语义，业务可显式过滤或覆盖。`request` 不保证无法识别代理；旧调用迁入此模式前应确认没有依赖 CDN 来源头。

`lib/undici/proxy.getProxyHeaders(req, opt)` 统一完成请求头的基础过滤、业务 `filter`、模式处理和 `headers` 覆盖。`lib/undici.filterProxyHeaders(headers, res?, filter?)` 仅做基础过滤，也可直接设置响应头；它不处理请求来源模式。

## 集成 JSON Schema

控制器的 `_checkInput` 方法已集成 JSON Schema（ajv、ajv-formats），可通过 `schema` 参数使用，例如：

```ts
const retur: kebab.Json[] = [];
if (!this._checkInput(this._post, {
  'sdata': [{
    'schema': {
      'type': 'object',
      'properties': {
        'foo': { 'type': 'integer' },
        'bar': { 'type': 'string' }
      },
      'required': ['foo']
    }
  }, [0, 'The sdata param is incorrect.']],
}, retur)) {
  return retur;
}
```

## 使用 Valibot 进行类型安全校验

新接口推荐使用 `_valibot`；修改数据的接口使用带 XSRF 检测的 `_valibotx`。schema 应定义在模块级，避免每次请求重复创建。校验结果是以 `success` 区分的联合类型：成功时 `output` 会自动推导为 schema 的输出类型，失败时可读取完整 `issues`，并通过 `response` 直接返回自定义内容。

```ts
import * as lCore from '@maiyunnet/kebab/lib/core.js';

const v = lCore.v;
const createSchema = v.strictObject({
    'title': v.pipe(v.string(), v.nonEmpty()),
    'count': v.pipe(v.string(), v.toNumber(), v.integer()),
});

public create(): kebab.Json[] {
    const parsed = this._valibotx(createSchema, this._post, {
        'translate': key => this._l(key),
        'response': issues => [0, issues[0].message, {
            'issues': v.flatten(issues),
        }],
    });
    if (!parsed.success) {
        return parsed.response;
    }

    // parsed.output 的类型为 { title: string; count: number }
    return [1, {
        'title': parsed.output.title,
        'count': parsed.output.count,
    }];
}
```

多语言接口必须在校验前加载当前请求的语言包。上例会根据字段路径和 Valibot issue 类型读取语言键，例如 `validation.title.non_empty`、`validation.count.to_number` 和 `validation._xsrf.xsrf`：

```json
{
  "validation": {
    "strict_object": "提交内容格式不正确或包含不支持的字段。",
    "_xsrf": {
      "xsrf": "请求无效或无权限。"
    },
    "title": {
      "strict_object": "缺少标题。",
      "string": "标题必须是字符串。",
      "non_empty": "请输入标题。"
    },
    "count": {
      "strict_object": "缺少数量。",
      "string": "数量必须是字符串。",
      "to_number": "数量必须是数字。",
      "integer": "数量必须是整数。"
    }
  }
}
```

`lCore.v` 是 Kebab 核心库提供的 Valibot 对象，业务项目不需要再直接导入或声明 `valibot` 依赖。既可以像上例赋给局部变量，也可以用 `import { v } from '@maiyunnet/kebab/lib/core.js'` 直接取得具名导出，或在少量调用时直接写 `lCore.v.safeParse(...)`。Kebab 会在 Valibot 完成父级路径组装后生成语言键，再调用 `translate`；因此 `non_empty` 可以得到完整的 `validation.title.non_empty`，XSRF 可以得到 `validation._xsrf.xsrf`。

当 `translate` 返回精确的 `[LocaleError]语言键`（例如 `_l()` 找不到该键）时，框架会自动回退为 `[语言键] Valibot 原始英文原因`，例如 `[validation.title.non_empty] Invalid length: Expected !0 but received 0`。这样语言包漏配不会把 `[LocaleError]` 直接返回给前端，同时仍能看出缺少的键和具体校验原因。

模块级 schema 不得写入已经翻译的固定消息，例如 `v.nonEmpty('请输入标题。')`。规则留在模块级，翻译放在每次调用的 `translate` 中，只会创建很小的回调，不会重复创建整棵 schema，也不会使用可能在并发请求间互相覆盖的全局语言状态。Valibot 原生的 `config.message` 仍可用于不依赖字段路径的通用消息；基于 Kebab 语言包的路径翻译应使用 `translate`。

不传 `response` 时，失败响应默认为 `[0, issues[0].message]`。也可以传固定数组，例如 `{ 'response': [0, '提交参数有误。'] }`。`issues` 含输入上下文，只应在服务端按需记录；返回前端时建议使用 `v.flatten(issues)` 等方式仅提取路径和消息，不要直接回传完整问题对象。

`_valibotx` 默认先校验 `_xsrf`，通过后才运行 schema，且 `_xsrf` 不会被自动加入 schema 输出。仅在已有等效安全机制时才可使用 `{ 'ignoreXsrf': true }`。只读请求使用 `_valibot`。


## 原生分区表模型

模型通过 `_$partition` 声明数据库原生分区字段，RANGE、HASH、LIST 采用相同写法；支持多个字段。数据库仍负责根据字段值选择分区，框架不查询分区目录，也不自动创建分区。

```ts
export default class Order extends sMod {
    protected static _$table = 'order';
    protected static _$primary = 'id';
    protected static _$partition = ['time_push'];
}
```

读取模型后，`save()`、`remove()`、`refresh()` 的默认条件自动包含主键与分区字段。例如上面的模型使用 `id = ? AND time_push = ?`。`set()` 仍用于指定待写数据，调用方不必反复填写分区条件。

- 查询时须选出主键及全部分区字段。读取记录后不要修改这些字段，包括通过 `set()` 赋值或直接修改 Date、Buffer 等对象；框架直接使用模型中的当前值构造 WHERE，不保存旧值，也不检查这些字段是否被改动。
- 创建记录时设置分区字段，主键使用数据库返回的自增 ID；使用数据库默认值、生成列、触发器或 SQL 表达式赋值时，须重新查询取得实际字段值后再使用默认实例操作。`upsert()` 用于更新已有记录时，同样不能改变其分区字段。
- 缺少主键或分区字段时，默认实例操作返回 `false`。`save()` 没有待写字段时仍直接返回 `true`。
- 显式 `save(where)` 完整采用调用方提供的条件，不自动附加分区或业务条件。
- 未声明 `_$partition` 的模型保持仅按主键定位的原行为。静态查询、批量更新、删除等方法仍使用显式条件；租户、软删除和业务状态约束由应用负责。

`_$partition` 用于数据库原生分区，与 `index` 选项按表名后缀访问分表的机制不同。事务提交、回滚及连接生命周期保持原约定。

## 密码散列

`lib/crypto` 提供异步 Argon2id 密码散列和验证，需要 Node.js 24.7.0+ 的原生 `crypto.argon2` 支持。

```ts
import * as lCrypto from '@maiyunnet/kebab/lib/crypto.js';

const encoded = await lCrypto.passwordHash(password);
if (encoded !== false) {
    const matched = await lCrypto.passwordVerify(password, encoded);
    // matched 为 true：匹配；false：不匹配或格式无效；null：计算失败。
}

// 可选：根据服务器资源调整计算成本，未传入的字段仍使用默认值。
const custom = await lCrypto.passwordHash(password, {
    'memory': 65536,
    'passes': 3,
    'parallelism': 1,
});
```

默认使用 64 MiB 内存、3 轮、并行度 1、16 字节随机盐和 32 字节散列。`memory` 单位为 KiB；只开放内存、轮数和并行度，取值范围见 `IPasswordOptions`。这些参数控制每次计算成本，内存和轮数越高，正常登录也越耗资源；调整前应在目标机器测试并发负载。默认值高于 [OWASP 的最低配置](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)，通常可直接使用。自定义低成本参数不保证相同的抗破解强度。

数据库保存完整的 `$argon2id$v=19$...` 字符串即可，不需要另存盐或参数。验证从该字符串读取参数，默认值调整不会影响旧密码；需要提升旧密码成本时，在验证成功后重新调用 `passwordHash()` 并保存结果。只从可信存储读取待验证散列，不让客户端提供散列或计算参数。

`passwordHash()` 成功返回 PHC 字符串；选项无效、环境不支持、随机数生成或计算失败返回 `false`。`passwordVerify()` 匹配返回 `true`，密码不匹配、格式无效、算法不支持或参数越界返回 `false`，环境不支持或计算失败返回 `null`。调用方用 `=== false`、`=== null` 区分结果，不能把验证时的系统故障当作密码错误。方法不截断、去空格或归一化密码；密码策略、登录限速和数据库更新由应用负责。

## 多客户端登录管理

`lSession.Login` 是基于单节点 Redis 的可选登录授权管理器，可以搭配 Header 或 Cookie Session，也可以用于 SQL Session 配合 Redis 授权记录。它不修改 Session 数据、不签发 Session 凭据、不验证密码或权限，不自动限制一个账号的登录数量。

```ts
import * as lSession from '@maiyunnet/kebab/lib/session.js';

const logins = new lSession.Login(kv, this, { 'ttl': 172800 });
// 先初始化控制器的 Session；无控制器时，第二个参数可直接传已验证的 token，并在选项中指定 name。
// 仅在业务已经验证账号后创建授权；无租户项目可省略 scope。
const login = await logins.create({
    'subject': account.uid,
    'scope': tenant.uid,
    'version': account.authVersion,
    'data': { 'ip': clientIp, 'client': clientName },
});
// login === false 表示创建失败；成功后由各业务请求分别调用读取、续期或清退方法。
```

- 创建管理器时绑定当前 Session token 和实际 name；显式传 token 时必须在选项中提供非空 `name`，否则操作返回 `false`。传控制器时只读取已初始化的 Session，未初始化则操作返回 `false`。实例不随控制器后来切换 Session 而改变凭据，不应跨请求共用。
- 默认使用 `kv.pre + Session name + ":login:"`，可通过 `pre` 更换 `login:` 后缀以隔离后台、用户端等授权体系；不需要重复传 Kv 项目前缀。`Kv.getPre()` 可在使用原生 pipeline 时读取该前缀。
- `subject` 是账号标识，`scope` 是可选作用域；两者共同决定账号归属。`version` 是业务提供的授权版本，例如改密时更新的版本号或密码指纹。框架不从数据库读取版本；业务每次请求调用 `get()`，检查账号状态、当前版本、权限和资源归属，再调用 `touch(uid)` 续期。版本检查与业务写入的强一致性由业务事务决定。
- `create(identity, { 'single': true })` 原子创建并清退同账号、同作用域的全部旧登录，包含不同版本；默认允许多客户端。重复登录也生成新 UID，旧请求不能续期或删除新授权。并发单登录以 Redis 最后执行成功者为准；要持续保证单登录，所有登录入口都须开启此选项，普通创建仍允许新增客户端。其他账号、作用域不受影响；同一 Session 切换账号仍会替换该 Session 原身份。
- `create()` 返回记录或 `false`。`get()` 返回记录、`null`（未登录或过期）、`false`（输入无效或存储失败）；`get()` 不续期。`touch()`、`remove()`、`revoke()` 返回 `true`、`null`（授权失效、被替换或目标不存在）、`false`（输入无效或存储失败）。存储失败时拒绝授权；通信失败不证明写入未执行，需重新读取确认。
- 登录记录包含 `uid`、`subject`、`scope`、`version`、`timeAdd` 和 `data`。`timeAdd` 是 Redis 服务端 UTC Unix 秒。每次创建都产生新的登录 UID，同一 token 的最后一次成功创建替换原身份；旧请求携带旧 UID 时不能续期、退出或清退新身份。并发登录请求按 Redis 执行顺序生效；需要按业务先后顺序限制登录时，由调用方协调。
- `list(uid)` 从当前有效凭据确定账号，只返回同账号、作用域和版本的记录，并用 `current` 标明当前项。结果包含附加信息，业务接口应筛选允许展示的字段，不能直接返回敏感内部数据。该列表适合账号安全页面，不用于全站会话统计或大规模批量任务。
- `revoke(uid, targetUid)` 只能清退同账号、同作用域的目标，也可指定当前 UID；省略目标表示清退其他全部登录，包含旧版本。清退不会删除普通 Session 数据；后续请求必须通过本管理器验证授权，不能仅凭 Session 数据中的旧账号字段放行。
- `ttl` 默认 172800 秒，`0` 表示永久；续期使用管理器配置的 TTL。它不会自动读取业务 Session 的配置，调用方应明确保持二者一致。过期索引会随访问清理，索引有效期覆盖所属登录的最长有效期，支持永久和限时记录混用。
- 存储采用两层结构：每个客户端一个 `record:<token 摘要>` 字符串 Key，保存登录 UID 和身份并独立设置 TTL；同账号同作用域共用一个 `index:<账号归属摘要>` 有序集合，成员为 token 摘要，分数为过期时间。N 个有效客户端通常占 N+1 个 Key，不含普通 Session。指定 UID 清退时遍历该账号索引查找目标，不扫描整个 Redis。
- 登录管理键只使用 token 的 SHA-256 摘要，列表不返回 token；这不改变其他 Session 存储原有的键格式。token 必须是服务端签发并验证的高熵凭据，不能直接拿用户输入作为已验证 Session。凭据轮换与跨端传输安全由应用的 Session 流程负责。

附加 `data` 仅接受 JSON 对象，保留空数组、嵌套对象和 `null`，编码上限为 16 KiB。不得保存密码或 Session 凭据。输入边界见 `ILoginIdentity` 和 `ILoginOptions`；所有 Redis 原子操作由框架实现，不需要业务项目自行编写 Lua。本实现依赖单节点 Redis 脚本，不支持 Redis Cluster 的跨槽操作。

回归：`node abox/test/session-login.mjs`；真实 Redis 测试设置 `KEBAB_LOGIN_REDIS_HOST`，可选 `KEBAB_LOGIN_REDIS_PORT`、`KEBAB_LOGIN_REDIS_USER`、`KEBAB_LOGIN_REDIS_PASSWORD`、`KEBAB_LOGIN_REDIS_INDEX`、`KEBAB_LOGIN_REDIS_PRE`（项目 Kv 前缀），在项目前缀后追加随机测试前缀并仅清理该前缀。

## 托管后台进程（ind）

`ind/<name>/index.js` 支持两种运行方式：

- **独立启动**：目录内无 `ind.json`（或未将 `autoStart` 设为 `true`）时，Kebab Master 不拉起该目录，由用户按需执行 `npx kebab --ind <name>` 独立启动。
- **随主进程托管启动**：在 `ind/<name>/ind.json` 中声明 `"autoStart": true`，Kebab Master 启动、执行 `reload` 或 `restart` 时会自动扫描发现并由 Master 独立拉起子进程，与 HTTP worker 核数隔离，不会因多核重复启动。

```json
{
    "autoStart": true,
    "mode": "cluster",
    "instances": 1,
    "ttl": 30,
    "restartWithWeb": false,
    "autoRestart": true,
    "stopTimeoutMs": 10000
}
```

- `autoStart`: 是否随 Kebab 主进程自动托管启动，默认 `false`；仅显式设为 `true` 时纳管。
- `mode`: 运行模式，支持 `node`（默认）和 `cluster`：
  - `node`: 单机托管，每台服务器按 `instances`（默认 `1`，上限 `64`）启动对应数量的独立子进程，不依赖 KV。
  - `cluster`: 共享同一 KV 实例与前缀的集群内只允许 1 个节点运行，其余节点处于热备（`standby`）状态。主节点定时续租；正常停机时先停止子进程再释放锁由备节点接管；异常宕机或续租失锁时，最多在 `ttl`（默认 `30` 秒，最小 `5` 秒）内完成故障转移并自停原主子进程。未配置 KV 或 KV 不可用时拒绝启动，不降级为本地多活。
- `restartWithWeb`: 是否跟随 Web `restart` 一起重启，默认 `false`。托管 `ind` 重启严格采用先停旧进程再起新进程的顺序。
- `autoRestart`: 异常退出后是否按指数退避自动拉起，默认 `true`；`cluster` 模式连续崩溃达到上限时主动释放锁让其他健康节点接管。
- `stopTimeoutMs`: 优雅退出等待上限（毫秒），默认 `10000`，超时强制终止。

入口文件兼容顶层直接执行，也支持导出 `start(ctx)` 与 `stop()` 生命周期函数（`ctx` 包含 `name`、`mode`、`slot` 和 `signal: AbortSignal`），在托管与 `--ind` 独立模式下行为一致：

```ts
import * as lCore from '@maiyunnet/kebab/lib/core.js';

let timer: NodeJS.Timeout | null = null;

export async function start(ctx: lCore.IIndContext): Promise<void> {
    timer = setInterval(() => {
        if (!ctx.signal.aborted) {
            lCore.display(`[${ctx.name}] running on slot ${ctx.slot}`);
        }
    }, 5_000);
}

export async function stop(): Promise<void> {
    if (timer) {
        clearInterval(timer);
        timer = null;
    }
}
```

命令行与 RPC 管理命令：

- 命令行：`npx kebab ind-status`、`npx kebab ind-start <name>`、`npx kebab ind-stop <name>`、`npx kebab ind-restart <name>`；增删或修改 `ind/<name>/ind.json` 后执行 `npx kebab reload` 或 `npx kebab restart` 均会重新扫描并增量对齐托管列表（新增自动拉起、删除或关闭 `autoStart` 优雅停止）。
- RPC 方法：`lCore.getIndStatus(hosts?)`、`lCore.sendInd(name, action?, hosts?)`。
