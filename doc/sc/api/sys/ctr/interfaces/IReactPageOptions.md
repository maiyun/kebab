[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [sys/ctr](../index.md) / IReactPageOptions

# Interface: IReactPageOptions

Defined in: [sys/ctr.ts:145](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L145)

React SSR 页面选项

## Properties

### hydrate?

> `optional` **hydrate?**: `boolean`

Defined in: [sys/ctr.ts:147](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L147)

是否注入客户端水合 bundle，默认 true；设为 false 时仅输出服务端渲染的 HTML

***

### router?

> `optional` **router?**: `"browser"`

Defined in: [sys/ctr.ts:153](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L153)

路由模式，不传则不注入任何 Router，组件自行管理路由（如 MemoryRouter）或无路由
'browser'：服务端用 StaticRouter，客户端用 BrowserRouter，地址栏与路由联动
组件本身只需使用 Routes/Route/Link 等，不要包含任何 Router 包裹层

***

### routerBase?

> `optional` **routerBase?**: `string`

Defined in: [sys/ctr.ts:155](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L155)

BrowserRouter 的 basename，相对于 urlBase，默认空字符串

***

### staticPath?

> `optional` **staticPath?**: `string`

Defined in: [sys/ctr.ts:157](https://github.com/maiyunnet/kebab/blob/master/sys/ctr.ts#L157)

静态资源基础路径，覆盖 config.set.staticPath（支持 CDN）
