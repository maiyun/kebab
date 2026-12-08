/**
 * Project: Kebab, User: JianSuoQiYue
 * Date: 2020-3-14 17:24:38
 * Last: 2020-3-30 15:31:40, 2022-07-22 16:59:00, 2022-09-12 23:51:56, 2022-09-23 15:53:58, 2022-12-29 01:18:08, 2023-2-28 20:07:57, 2023-12-27 18:39:35, 2024-3-1 19:38:53, 2024-4-9 16:03:58, 2025-2-12 18:55:44, 2025-6-12 16:56:08, 2026-8-22
 */
// --- 系统 ---
import * as http from 'http';
import * as http2 from 'http2';
import * as path from 'path';
import * as crypto from 'crypto';
// --- 第三方 ---
import ejs from 'ejs';
import type * as v from 'valibot';
// --- 库和定义 ---
import * as kebab from '#kebab/index.js';
import * as lCore from '#kebab/lib/core.js';
import * as lFs from '#kebab/lib/fs.js';
import * as lCrypto from '#kebab/lib/crypto.js';
import * as lSession from '#kebab/lib/session.js';
import * as lDb from '#kebab/lib/db.js';
import * as lKv from '#kebab/lib/kv.js';
import * as lWs from '#kebab/lib/ws.js';
import * as lText from '#kebab/lib/text.js';
import * as sRoute from '#kebab/sys/route.js';

/** --- 已加载的 DATA 数据缓存（不是语言包）-- */
let loadedData: Record<
    string, // 文件名
    Record<string, kebab.Json>
> = {};

/** --- 已加载的语言文件列表 --- */
let localeFiles: string[] = [];

/** --- 已经加载的语言包（全局） ---  */
let localeData: Record<
    string, // 文件名
    Record<string, string>
> = {};

/** --- 非 debug 模式下已验证存在的 React 页面及水合产物路径，避免每次请求重复 stat --- */
const verifiedReactFiles = new Set<string>();

/**
 * --- 将相对路径安全解析到指定基目录内，禁止目录穿越、空字符与绝对路径 ---
 * @param baseDir 允许的基目录
 * @param relPath 相对路径
 * @returns 位于基目录内的绝对路径；越界或非法返回 null
 */
function resolveInsideBase(baseDir: string, relPath: string): string | null {
    if (!relPath || relPath.includes('\0') || relPath.includes('\\') || path.isAbsolute(relPath)) {
        return null;
    }
    const base = path.resolve(baseDir);
    const target = path.resolve(base, relPath);
    const diff = path.relative(base, target);
    if (!diff || diff === '..' || diff.startsWith(`..${path.sep}`) || path.isAbsolute(diff)) {
        return null;
    }
    return target;
}

/**
 * --- 恒定时间字符串比较，避免时序侧信道泄露令牌 ---
 * @param a 字符串 A
 * @param b 字符串 B
 * @returns 是否完全相等
 */
function safeEqualString(a: string, b: string): boolean {
    const ba = Buffer.from(a);
    const bb = Buffer.from(b);
    if (ba.length !== bb.length) {
        return false;
    }
    return crypto.timingSafeEqual(ba, bb);
}

/**
 * --- 清除已经加载的 data 与语言包文件缓存 ---
 */
export function clearLocaleData(): void {
    loadedData = {};
    localeFiles = [];
    localeData = {};
    verifiedReactFiles.clear();
}

/** --- Valibot 校验失败时可直接返回给客户端的内容或生成函数 --- */
export type TValibotResponse<TIssue extends v.BaseIssue<unknown>> = kebab.Json[] |
((issues: [TIssue, ...TIssue[]]) => kebab.Json[]);

/** --- 在 issue 路径完整后，根据 Kebab 生成的语言键翻译消息 --- */
export type TValibotTranslate = (key: string, issue: v.BaseIssue<unknown>) => string;

/** --- HTTP 重定向状态码 --- */
export type TRedirectHttpCode = 301 | 302 | 303 | 307 | 308;

/** --- Valibot 同步校验选项 --- */
export interface IValibotOptions<TIssue extends v.BaseIssue<unknown>> {
    /** --- 传给 Valibot 的校验配置 --- */
    'config'?: v.Config<TIssue>;
    /** --- 校验失败时返回给客户端的内容，默认使用首个 issue 的消息 --- */
    'response'?: TValibotResponse<TIssue>;
    /** --- 使用完整 issue 路径翻译消息 --- */
    'translate'?: TValibotTranslate;
}

/** --- XSRF 校验失败的问题描述 --- */
export interface IValibotXsrfIssue extends v.BaseIssue<unknown> {
    readonly 'kind': 'validation';
    readonly 'type': 'xsrf';
}

/** --- 带 XSRF 检测的 Valibot 同步校验选项 --- */
export interface IValibotXOptions<TIssue extends v.BaseIssue<unknown>> {
    /** --- 传给 Valibot 的校验配置 --- */
    'config'?: v.Config<TIssue>;
    /** --- 校验失败时返回给客户端的内容，回调同时可能收到 XSRF issue --- */
    'response'?: TValibotResponse<TIssue | IValibotXsrfIssue>;
    /** --- 使用完整 issue 路径翻译消息，包括 XSRF issue --- */
    'translate'?: TValibotTranslate;
    /** --- 是否忽略 XSRF 检测 --- */
    'ignoreXsrf'?: boolean;
}

/** --- Valibot 校验结果：仅成功分支提供 schema 推导后的 output --- */
export type TValibotResult<
    TSchema extends v.GenericSchema,
    TIssue extends v.BaseIssue<unknown> = v.InferIssue<TSchema>
> = {
    readonly 'typed': true;
    readonly 'success': true;
    readonly 'output': v.InferOutput<TSchema>;
    readonly 'issues': undefined;
    readonly 'response': undefined;
} | {
    readonly 'typed': boolean;
    readonly 'success': false;
    readonly 'output': undefined;
    readonly 'issues': [TIssue, ...TIssue[]];
    readonly 'response': kebab.Json[];
};

/** --- React SSR 页面选项 --- */
export interface IReactPageOptions {
    /** --- 是否注入客户端水合 bundle，默认 true；设为 false 时仅输出服务端渲染的 HTML --- */
    'hydrate'?: boolean;
    /**
     * --- 路由模式，不传则不注入任何 Router，组件自行管理路由（如 MemoryRouter）或无路由 ---
     * --- 'browser'：服务端用 StaticRouter，客户端用 BrowserRouter，地址栏与路由联动 ---
     * --- 组件本身只需使用 Routes/Route/Link 等，不要包含任何 Router 包裹层 ---
     */
    'router'?: 'browser';
    /** --- BrowserRouter 的 basename，相对于 urlBase，默认空字符串 --- */
    'routerBase'?: string;
    /** --- 静态资源基础路径，覆盖 config.set.staticPath（支持 CDN） --- */
    'staticPath'?: string;
}

/**
 * --- 判断当前 HTTP 请求是否仍可响应 ---
 * @param req 请求对象
 * @param res 响应对象
 * @returns 客户端对应的请求流仍可响应时返回 true
 */
export function isHttpRequestAvailable(
    req: http2.Http2ServerRequest | http.IncomingMessage,
    res: http2.Http2ServerResponse | http.ServerResponse
): boolean {
    if (req.destroyed && !req.complete) {
        return false;
    }
    if (('stream' in req) && (req.stream.closed || req.stream.destroyed)) {
        return false;
    }
    if (req.socket.destroyed || !req.socket.writable) {
        return false;
    }
    if (res.destroyed || res.closed || res.writableEnded || !res.writable) {
        return false;
    }
    return true;
}

export class Ctr {

    /** --- 路由参数序列数组 --- */
    protected _param: string[] = [];

    /** --- 当前的 action 名 --- */
    protected _action = '';

    /** --- 请求的 header 列表，key 均为小写 --- */
    protected _headers: http.IncomingHttpHeaders = {};

    /** --- GET 数据 --- */
    protected _get!: Record<string, string>;

    /** --- 原始 POST 数据 --- */
    protected _rawPost: Record<string, kebab.Json> = {};

    /** --- POST 数据 --- */
    protected _post: Record<string, kebab.Json> = {};

    /** --- 原始 input 字符串 */
    protected _input: string = '';

    /** --- 上传的文件列表 --- */
    protected _files: Record<string, kebab.IPostFile | kebab.IPostFile[]> = {};

    /** --- Cookie 数组 --- */
    protected _cookie: Record<string, string> = {};

    /** --- Session 数组 --- */
    protected _session: Record<string, any> = {};

    /** --- Session --- 对象 */
    protected _sess: lSession.Session | null = null;

    /** --- 页面浏览器客户端缓存（单位：秒） --- */
    protected _cacheTTL!: number;

    /** --- 请求级性能与慢日志追踪对象，由 child 传入并在 middle 与控制器间共享 --- */
    protected _perf?: {
        'slowMs'?: number;
        'rproxy'?: boolean;
        'staticFile'?: boolean;
    };

    /** --- 未绑定 _perf 时的慢接口阈值兜底 --- */
    private _slowMsValue?: number;

    /** --- 获取当前请求的慢接口日志阈值（单位：毫秒），undefined 沿用全局 slowRequestMs，0 表示不记录慢日志 --- */
    protected get _slowMs(): number | undefined {
        return this._perf ? this._perf.slowMs : this._slowMsValue;
    }

    /** --- 设置当前请求的慢接口日志阈值（单位：毫秒），0 表示不记录慢日志 --- */
    protected set _slowMs(ms: number | undefined) {
        if (this._perf) {
            this._perf.slowMs = ms;
        }
        else {
            this._slowMsValue = ms;
        }
    }

    /** --- 单个 HTTP 响应的正文限速，单位为字节/秒，默认 0 表示不限速 --- */
    protected _responseRate: number = 0;

    /** --- XSRF TOKEN 值 --- */
    protected _xsrf: string = '';

    /** --- 自定义 http code --- */
    protected _httpCode: number = 0;

    /** --- 当前语言名 --- */
    protected _locale: string = 'en';

    /** --- vhost 的 kebab.json 以及全局常量 --- */
    protected readonly _config!: kebab.IConfig;

    protected readonly _req!: http2.Http2ServerRequest | http.IncomingMessage;

    protected readonly _res!: http2.Http2ServerResponse | http.ServerResponse;

    protected readonly _socket!: lWs.Socket;

    /** --- 本 ctr 已加载的语言文件列表 --- */
    protected _localeFiles: string[] = [];

    /** --- 本 ctr 的 locale data --- */
    protected _localeData: Record<string, Record<string, string>> = {};

    public constructor(
        config: kebab.IConfig,
        req: http2.Http2ServerRequest | http.IncomingMessage,
        res?: http2.Http2ServerResponse | http.ServerResponse
    ) {
        this._config = config;
        this._req = req;
        if (res) {
            this._res = res;
        }
        this._cacheTTL = config.set.cacheTtl;
    }

    /** --- 当前用户连接是否还在连接中 --- */
    protected get _isAvail(): boolean {
        if (this._socket) {
            return this._socket.writable;
        }
        if (!this._res) {
            return !this._req.socket.destroyed && this._req.socket.writable;
        }
        return isHttpRequestAvailable(this._req, this._res);
    }

    /** --- timeout 的 timer --- */
    protected _timer?: {
        'timer': NodeJS.Timeout;
        'timeout': number;
        'callback': () => void;
    };

    /** --- 获取当前过期时间（毫秒） --- */
    public get timeout(): number {
        return this._timer?.timeout ?? 30_000;
    }

    /**
     * --- 设置当前过期时间（毫秒） ---
     */
    public set timeout(num: number) {
        if (!this._timer) {
            return;
        }
        if (this._res.headersSent) {
            // --- 已经开始输出的，不能设置 timeout ---
            lCore.debug('[CTR][TIMEOUT][SET] headersSent is true, can not set timeout');
            return;
        }
        this._timer.timeout = num;
        clearTimeout(this._timer.timer);
        this._timer.timer = setTimeout(this._timer.callback, num);
    }

    /** --- 一些需要等待的事项的记录（异步任务、事务） --- */
    private readonly _waitInfo = {
        'asyncTask': {
            'count': 0,
            'resolve': () => {
                // --- NOTHING ---
            },
            'callback': function() {
                return new Promise<void>((resolve) => {
                    this.resolve = resolve;
                });
            }
        },
        'transaction': 0
    };

    /**
     * --- 执行一段跳出堆栈的异步代码，代码执行完成前，热更新不会杀死当面进程 且 ftmp 临时文件不会被清除 ---
     * @param func 异步代码
     */
    protected _asyncTask(func: () => void | Promise<void>): void {
        ++this._waitInfo.asyncTask.count;
        setTimeout((): void => {
            (async () => {
                await func();
                --this._waitInfo.asyncTask.count;
                if (!this._waitInfo.asyncTask.count) {
                    this._waitInfo.asyncTask.resolve();
                }
            })().catch(e => {
                lCore.display('[ERROR][CTR][ASYNCTASK]', e);
                lCore.log(this, '[CTR][_asyncTask] ' + lText.stringifyError(e), '-error');
                --this._waitInfo.asyncTask.count;
                if (!this._waitInfo.asyncTask.count) {
                    this._waitInfo.asyncTask.resolve();
                }
            });
        }, 0);

    }

    // --- Kebab 结束 ---

    /** --- 获取类内部的 prototype --- */
    public getPrototype(name: '_config'): kebab.IConfig;
    public getPrototype(name: '_sess'): lSession.Session | null;
    public getPrototype(name: '_headers'): http.IncomingHttpHeaders;
    public getPrototype(name: '_req'): http2.Http2ServerRequest | http.IncomingMessage;
    public getPrototype(name: '_res'): http2.Http2ServerResponse | http.ServerResponse;
    public getPrototype(name: '_socket'): lWs.Socket;
    public getPrototype(name: '_rawPost' | '_post' | '_get' | '_session'): Record<string, kebab.Json>;
    public getPrototype(name: '_input'): string;
    public getPrototype(name: string): kebab.Json;
    public getPrototype(name: string): kebab.Json {
        return (this as kebab.Json)[name];
    }

    /** --- 设置类内部的 prototype --- */
    public setPrototype(
        name: string,
        val: string | string[] |
        http.IncomingHttpHeaders | Record<string, kebab.Json> | lSession.Session | lWs.Socket | null
    ): void {
        (this as kebab.Json)[name] = val;
    }

    /**
     * --- 实例化后会执行的方法，可重写此方法 ---
     * @returns 返回 true 或 undefined 则继续执行 onReady，否则中止且对应的返回值将作为输出结果（WebSocket 下中止将断开连接）
     */
    public onLoad(): boolean | string | kebab.DbValue[] |
    Promise<boolean | string | kebab.DbValue[]> {
        return true;
    }

    /**
     * --- onLoad 执行后会执行的方法，可重写此方法 ---
     * @returns 返回 true 或 undefined 则继续执行 action，否则中止且对应的返回值将作为输出结果（WebSocket 下中止将断开连接）
     */
    public onReady(): boolean | string | kebab.DbValue[] |
    Promise<boolean | string | kebab.DbValue[]> {
        return true;
    }

    /**
     * --- 整个结束前会执行本方法，可重写此方法对输出结果再处理一次（Websocket 模式无效） ---
     * @param rtn 之前用户的输出结果
     * @returns 处理后的输出结果，将作为最终发送给客户端的内容
     */
    public onUnload(rtn: boolean | string | kebab.DbValue[]): boolean | string | kebab.DbValue[] |
    Promise<boolean | string | kebab.DbValue[]> {
        return rtn;
    }

    /**
     * --- WebSocket 下在建立 Server 连接之前可对 WebSocket 的信息进行配置 ---
     * @returns WebSocket 配置参数，包含自定义 header 和超时时间
     */
    public onUpgrade(): {
        'headers'?: http.OutgoingHttpHeaders;
        'timeout'?: number;
    } {
        return {};
    }

    /**
     * --- WebSocket 下当收到数据时会自动被调用的事件，即只文本和二进制数据，返回内容会被发送给 socket ---
     * @param data 数据
     * @param opcode 操作码
     * @returns 返回内容会被发送给 socket；若返回 false 则连接会被中断；不返回则不发送任何内容
     */
    public onData(data: Buffer | string, opcode: lWs.EOpcode): kebab.Json;
    public onData(): string {
        return '';
    }

    /**
     * --- 包含所有 opcode 的消息，若要发送数据需自行调用 write 方法，data 恒定为原始 buffer ---
     * --- 返回 false 则不会执行默认方法，一般请什么都不要返回 ---
     * --- 返回 false 链接也不会中断 ---
     * @param data 数据
     * @param opcode opcode
     */
    public onMessage(data: Buffer, opcode: lWs.EOpcode): undefined | boolean | Promise<undefined | boolean>;
    public onMessage(): undefined {
        return;

    }

    /**
     * --- WebSocket 下连接恢复可写入状态后会调用此事件，可重写此方法 ---
     */
    public onDrain(): void | Promise<void> {
        return;
    }

    /**
     * --- WebSocket 下连接被 end 后会自动被调用的事件，可重写此方法 ---
     */
    public onEnd(): void | Promise<void> {
        return;
    }

    /**
     * --- WebSocket 下连接被终止后会自动被调用的事件，可重写此方法 ---
     */
    public onClose(): void | Promise<void> {
        return;
    }

    /**
     * --- 请求发送开始时调用（仅会在 middle 内触发） ---
     * @returns 1-自动处理 POST (默认)，0-框架不自动处理 POST，-1-流程中断 (通常用于代理/反代场景)
     */
    public onReqStart(): number | Promise<number> {
        return 1;
    }

    /**
     * --- 获取截止当前时间的总运行时间 ---
     * @param ms 为 true 为毫秒，否则为秒
     */
    protected _getRunTime(ms: boolean = false): number {
        const t = process.hrtime.bigint() - this._config.const.startTime;
        return ms ? Number(t) / 1000000 : Number(t) / 1000000000;
    }

    /**
     * --- 获取截止当前内存的使用情况 ---
     */
    protected _getMemoryUsage(): number {
        return process.memoryUsage().rss - this._config.const.startMemory;
    }

    /**
     * --- 加载视图 ---
     * @param viewPath 视图目录下的文件路径（不含 .ejs 扩展名）
     * @param data
     */
    protected async _loadView(viewPath: string, data: kebab.Json = {}): Promise<string> {
        const target = resolveInsideBase(this._config.const.viewPath, `${viewPath}.ejs`);
        if (!target) {
            return '';
        }
        const content = await lFs.getContent(target, 'utf8');
        if (!content) {
            return '';
        }
        data._urlBase = this._config.const.urlBase;
        data._urlFull = this._config.const.urlFull;
        data._urlStcFill = this._config.const.urlStcFull;
        data._staticVer = this._config.set.staticVer;
        data._staticPath = this._config.set.staticPath;
        data._staticPathFull = this._config.set.staticPathFull;
        // --- 语言包 ---
        data.l = (key: string, data?: string[]): string => {
            return this._l(key, data);
        };
        return lCore.purify(ejs.render(content, data, {}));
    }

    /**
     * --- 加载 React 全页面进行 SSR 渲染，组件需渲染完整 HTML 文档（含 html/head/body），无需 EJS ---
     * --- 框架自动注入 props：_urlBase/_urlFull/_urlStc/_staticVer/_staticPath/_staticPathFull ---
     * --- 多语言：自动注入 _locale（当前语言名）和 _localeData（当前语种已载语言包的合并键值对） ---
     * --- 组件内创建：const l = (key: string, ...args: string[]): string => { let i = 0; return (_localeData[key] ?? key).replace(/\?/g, () => args[i++] ?? ''); }; ---
     * @param path 页面组件路径（相对于 stc/ 目录，不含扩展名，tsx 编译后的 .js）
     * @param props 传入组件的 props，框架常量自动合并，整体序列化为内联 JSON 供客户端水合复用
     * @param opt 可选配置
     */
    protected async _loadReactPage(
        path: string,
        props: Record<string, kebab.Json> = {},
        opt: IReactPageOptions = {}
    ): Promise<string> {
        // --- 校验服务端组件与客户端水合产物（防止路径穿越出 stc/） ---
        const hydrate = opt.hydrate !== false;
        const stcRoot = `${this._config.const.rootPath}stc/`;
        const componentPath = resolveInsideBase(stcRoot, `${path}.page.js`);
        const bundlePath = resolveInsideBase(stcRoot, `${path}.page.bundle.js`);
        if (!componentPath || !bundlePath) {
            return this._reactPageError(`invalid page path: ${path}`);
        }
        const isDebug = Boolean(lCore.globalConfig.debug);
        if (isDebug || !verifiedReactFiles.has(componentPath)) {
            if (!await lFs.isFile(componentPath)) {
                return this._reactPageError(`componentPath ${componentPath} is not a file`);
            }
            if (!isDebug) {
                verifiedReactFiles.add(componentPath);
            }
        }
        if (hydrate && (isDebug || !verifiedReactFiles.has(bundlePath))) {
            if (!await lFs.isFile(bundlePath)) {
                return this._reactPageError(
                    `bundlePath ${bundlePath} is not a file; run "npx kebab build -d ${this._config.const.rootPath}stc"`
                );
            }
            if (!isDebug) {
                verifiedReactFiles.add(bundlePath);
            }
        }

        try {
            // --- 并行加载 SSR 依赖与页面组件 ---
            const importPath = componentPath.startsWith('/')
                ? componentPath
                : `file:///${componentPath.replace(/\\/g, '/')}`;
            const [react, reactDomServer, page] = await Promise.all([
                import('react'),
                import('react-dom/server'),
                import(importPath),
            ]);

            // --- 合并框架 Props 与路由配置 ---
            const staticPath = opt.staticPath ?? this._config.set.staticPath;
            const fullProps: Record<string, kebab.Json> = {
                ...props,
                '_urlBase': this._config.const.urlBase,
                '_urlFull': this._config.const.urlFull,
                '_urlStc': this._config.const.urlStc,
                '_staticVer': this._config.set.staticVer,
                '_staticPath': staticPath,
                '_staticPathFull': this._config.set.staticPathFull,
                '_locale': this._locale,
                '_localeData': { ...(this._localeData[this._locale] ?? {}) },
            };
            if (opt.router === 'browser') {
                const routerBase = `${this._config.const.urlBase}${(opt.routerBase ?? '').replace(/^\//, '')}`;
                fullProps['_routerBase'] = routerBase.replace(/\/$/, '');
            }

            // --- 创建页面元素，BrowserRouter 模式下由 StaticRouter 包裹 ---
            const component = page.default as Parameters<typeof react.createElement>[0];
            const pageElement = react.createElement(component, fullProps);
            let element: Parameters<typeof reactDomServer.renderToString>[0] =
                pageElement;
            if (opt.router === 'browser') {
                const reactRouter = await import('react-router-dom');
                element = react.createElement(
                    reactRouter.StaticRouter,
                    {
                        'location': this._req.url ?? '/',
                        'basename': fullProps['_routerBase'] as string,
                    },
                    pageElement
                );
            }

            // --- 渲染完整 HTML，并按需注入客户端水合数据与 bundle ---
            const html = `<!DOCTYPE html>${reactDomServer.renderToString(element)}`;
            if (!hydrate) {
                return html;
            }
            const propsJson = lText.stringifyJson(fullProps).replace(/</g, '\\u003c');
            const clientUrl = `${staticPath}${path}.page.bundle.js?v=${this._config.set.staticVer}`;
            // --- 转义单引号、反斜杠、换行和 <，避免注入跳出 import 语句或 script 标签 ---
            const safeClientUrl = clientUrl
                .replace(/\\/g, '\\\\')
                .replace(/'/g, '\\\'')
                .replace(/</g, '\\u003c')
                .replace(/\r/g, '\\r')
                .replace(/\n/g, '\\n')
                .replace(/\u2028/g, '\\u2028')
                .replace(/\u2029/g, '\\u2029');
            const propsScript = `<script id="__kebab_props__" type="application/json">${propsJson}</script>`;
            const hydrateScript = `<script type="module">import'${safeClientUrl}';</script>`;
            // --- 使用切片拼接而非 replace，避免 props 中包含 $` / $& / $' 导致 XSS 或水合破坏 ---
            const bodyClose = html.lastIndexOf('</body>');
            if (bodyClose === -1) {
                return html;
            }
            return `${html.slice(0, bodyClose)}${propsScript}${hydrateScript}${html.slice(bodyClose)}`;
        }
        catch (e: kebab.Json) {
            return this._reactPageError(e.message ?? '', lText.stringifyError(e));
        }
    }

    /**
     * --- 记录 React 页面错误并返回脱敏响应 ---
     * @param message 调试信息
     * @param detail 日志详情
     * @returns 脱敏后的 500 页面
     */
    private _reactPageError(message: string, detail: string = message): string {
        lCore.debug(`[CTR][_loadReactPage] ${message}`);
        lCore.log(this, `[CTR][_loadReactPage] ${detail}`, '-error');
        this._httpCode = 500;
        return '<h1>500 Server Error</h1>';
    }

    /**
     * --- 设置校验错误返回值 ---
     * @param rtn 返回值数组
     * @param lastVal 规则最后一项
     * @param msgSuffix 可选的消息后缀
     */
    private _setCheckError(rtn: kebab.Json[], lastVal: kebab.Json, msgSuffix?: string): void {
        rtn[0] = lastVal[0];
        rtn[1] = msgSuffix ? lastVal[1] + msgSuffix : lastVal[1];
        if (lastVal[2]) {
            rtn[2] = lastVal[2];
        }
    }

    /**
     * --- 生成 Valibot 校验失败结果 ---
     * @param issues Valibot 问题列表
     * @param response 自定义客户端返回值或生成函数
     * @returns 校验失败结果
     */
    private _getValibotFailure<TSchema extends v.GenericSchema, TIssue extends v.BaseIssue<unknown>>(
        issues: [TIssue, ...TIssue[]],
        response?: TValibotResponse<TIssue>,
        translate?: TValibotTranslate
    ): TValibotResult<TSchema, TIssue> {
        /** --- 路径已完整且消息已翻译的问题列表 --- */
        const translatedIssues = this._translateValibotIssues(issues, translate);
        const clientResponse = typeof response === 'function' ? response(translatedIssues) : response;
        return {
            'typed': false,
            'success': false,
            'output': undefined,
            'issues': translatedIssues,
            'response': clientResponse ?? [0, translatedIssues[0].message],
        };
    }

    /**
     * --- 根据完整 issue 路径生成 Kebab 语言包键 ---
     * @param issue Valibot 校验问题
     * @returns 语言包键
     */
    private _getValibotLocaleKey(issue: v.BaseIssue<unknown>): string {
        if ((issue.type === 'strict_object') && (issue.expected === 'never')) {
            return 'validation.strict_object';
        }
        const path = lCore.v.getDotPath(issue);
        return path ? `validation.${path}.${issue.type}` : `validation.${issue.type}`;
    }

    /**
     * --- 在 Valibot 完成父级路径组装后翻译问题消息 ---
     * @param issues Valibot 问题列表
     * @param translate 消息翻译函数
     * @returns 翻译后的问题列表
     */
    private _translateValibotIssues<TIssue extends v.BaseIssue<unknown>>(
        issues: [TIssue, ...TIssue[]],
        translate?: TValibotTranslate
    ): [TIssue, ...TIssue[]] {
        if (!translate) {
            return issues;
        }
        const translateIssue = (issue: TIssue): TIssue => {
            const key = this._getValibotLocaleKey(issue);
            const message = translate(key, issue);
            return {
                ...issue,
                /** --- 语言包缺失时保留键名，并回退到 Valibot 原始英文原因 --- */
                'message': message === `[LocaleError]${key}` ? `[${key}] ${issue.message}` : message,
            };
        };
        return [translateIssue(issues[0]), ...issues.slice(1).map(translateIssue)];
    }

    /**
     * --- 使用 Valibot schema 校验并解析输入，成功后 output 会自动推导类型 ---
     * @param schema Valibot 同步 schema
     * @param input 待校验的输入
     * @param options Valibot 配置和自定义客户端返回值
     * @returns 可判别的校验结果
     */
    protected _valibot<const TSchema extends v.GenericSchema>(
        schema: TSchema,
        input: unknown,
        options?: IValibotOptions<v.InferIssue<TSchema>>
    ): TValibotResult<TSchema> {
        const result = lCore.v.safeParse(schema, input, options?.config);
        if (!result.success) {
            return this._getValibotFailure<TSchema, v.InferIssue<TSchema>>(
                result.issues, options?.response, options?.translate
            );
        }
        return {
            ...result,
            'response': undefined,
        };
    }

    /**
     * --- 使用 Valibot schema 校验并解析输入，同时检测 XSRF ---
     * @param schema Valibot 同步 schema
     * @param input 待校验的输入
     * @param options Valibot 配置、自定义客户端返回值和 XSRF 选项
     * @returns 可判别的校验结果
     */
    protected _valibotx<const TSchema extends v.GenericSchema>(
        schema: TSchema,
        input: unknown,
        options?: IValibotXOptions<v.InferIssue<TSchema>>
    ): TValibotResult<TSchema, v.InferIssue<TSchema> | IValibotXsrfIssue> {
        // --- 从输入对象中提取并剥离 _xsrf，避免污染业务 schema ---
        let submittedXsrf: unknown;
        let schemaInput = input;
        if ((typeof input === 'object') && (input !== null) && !Array.isArray(input)) {
            const inputRecord = input as Record<string, unknown>;
            submittedXsrf = inputRecord['_xsrf'];
            schemaInput = { ...inputRecord };
            delete (schemaInput as Record<string, unknown>)['_xsrf'];
        }

        // --- 校验 XSRF token ---
        if (!options?.ignoreXsrf) {
            const expectedXsrf = this._cookie['XSRF-TOKEN'];
            if (typeof expectedXsrf !== 'string' || !expectedXsrf || typeof submittedXsrf !== 'string' || !safeEqualString(submittedXsrf, expectedXsrf)) {
                const issue: IValibotXsrfIssue = {
                    'kind': 'validation',
                    'type': 'xsrf',
                    'input': undefined,
                    'expected': 'valid XSRF token',
                    'received': submittedXsrf === undefined ? 'undefined' : typeof submittedXsrf,
                    'message': 'Bad request, no permission.',
                    'path': [{
                        'type': 'unknown',
                        'origin': 'value',
                        'input': undefined,
                        'key': '_xsrf',
                        'value': undefined,
                    }],
                };
                return this._getValibotFailure<TSchema, v.InferIssue<TSchema> | IValibotXsrfIssue>(
                    [issue], options?.response, options?.translate
                );
            }
        }
        const result = lCore.v.safeParse(schema, schemaInput, options?.config);
        if (!result.success) {
            return this._getValibotFailure<TSchema, v.InferIssue<TSchema> | IValibotXsrfIssue>(
                result.issues, options?.response, options?.translate
            );
        }
        return {
            ...result,
            'response': undefined,
        };
    }

    /**
     * --- 检测提交的数据类型 ---
     * @param input 要校验的输入项
     * @param rule 规则, int, double, num(可字符串), array, bool, string, ascii
     * @param rtn 返回值
     */
    protected _checkInput(
        input: Record<string, kebab.Json>,
        rule: Record<string, kebab.Json[]>, rtn: kebab.Json[]
    ): boolean {
        // --- 遍历规则 ---
        // --- input, {'xx': ['require', '> 6', [0, 'xx 必须大于 6']], 'yy': [], '_xsrf': []], rtn ---
        for (const key in rule) {
            const val = rule[key];
            // --- key 就是上面的 xx ---
            input[key] ??= null;
            // --- 判断是否需要遍历 val ---
            const c = val.length;
            if (c === 0) {
                continue;
            }
            // --- ['require', '> 6', [0, 'xx 必须大于 6']] ---
            const lastK = c - 1;
            const lastVal = val[lastK];
            if ((lastVal[0] === undefined) || (lastVal[1] === undefined) || !Number.isInteger(lastVal[0]) || (typeof lastVal[1] !== 'string')) {
                rtn[0] = 0;
                rtn[1] = `Param error(${key})`;
                return false;
            }
            for (let k = 0; k < lastK; ++k) {
                const v = val[k] ?? '';
                if (Array.isArray(v)) {
                    if (v.length === 0) {
                        this._setCheckError(rtn, lastVal);
                        return false;
                    }
                    // --- 判断提交的数据是否在此 array 之内，若没有提交数据，则自动设置为第一个项 ---
                    if (input[key] === null) {
                        input[key] = v[0];
                    }
                    else if (!v.includes(input[key])) {
                        this._setCheckError(rtn, lastVal);
                        return false;
                    }
                }
                else if (v instanceof RegExp) {
                    // --- 正则 ---
                    if (input[key] !== null && !v.test(input[key])) {
                        this._setCheckError(rtn, lastVal);
                        return false;
                    }
                }
                else if (typeof v === 'object' && v.type !== undefined) {
                    // --- core.checkType ---
                    if (input[key] !== null) {
                        const r = lCore.checkType(input[key], v.type);
                        if (r) {
                            this._setCheckError(rtn, lastVal, typeof lastVal[1] === 'string' ? `(${r})` : undefined);
                            return false;
                        }
                    }
                }
                else if (typeof v === 'object' && v.schema !== undefined) {
                    // --- core.checkSchema ---
                    if (input[key] !== null) {
                        const r = lCore.checkSchema(input[key], v.schema);
                        if (r) {
                            this._setCheckError(rtn, lastVal, typeof lastVal[1] === 'string' ? `(${r})` : undefined);
                            return false;
                        }
                    }
                }
                else {
                    /** --- 是否需要返回错误 --- */
                    let needReturn = false;
                    switch (v) {
                        case 'require': {
                            needReturn = (input[key] === null) || (input[key] === '');
                            break;
                        }
                        case 'int':
                        case 'integer': {
                            // --- 必须是数字型且是整数 ---
                            needReturn = input[key] !== null && input[key] !== '' && !Number.isSafeInteger(input[key]);
                            break;
                        }
                        case 'float':
                        case 'double': {
                            // --- 必须是数字型 ---
                            needReturn = input[key] !== null && input[key] !== '' && (typeof input[key] !== 'number' || !Number.isFinite(input[key]));
                            break;
                        }
                        case 'num':
                        case 'number': {
                            // --- 可字符串数字 ---
                            needReturn = input[key] !== null && input[key] !== '' &&
                                (typeof input[key] !== 'number' || !Number.isFinite(input[key])) &&
                                !(typeof input[key] === 'string' && /^[0-9]+\.?[0-9]*$/.test(input[key]));
                            break;
                        }
                        case 'array': {
                            needReturn = input[key] !== null && !Array.isArray(input[key]);
                            break;
                        }
                        case 'bool':
                        case 'boolean': {
                            // --- 如果不是 bool 直接失败，字符串的 true, false 也会失败 ---
                            needReturn = input[key] !== null && (typeof input[key] !== 'boolean');
                            break;
                        }
                        case 'string': {
                            // --- 如果不是 string 直接失败 ---
                            needReturn = input[key] !== null && (typeof input[key] !== 'string');
                            break;
                        }
                        case 'ascii': {
                            // --- 必须是 ASCII 字符 ---
                            needReturn = input[key] !== null && !lText.isAscii(input[key]);
                            break;
                        }
                        default: {
                            if (input[key] === null) {
                                break;
                            }
                            if (v[0] === '/') {
                                // --- 正则 ---
                                needReturn = !(new RegExp(v.slice(1, -1))).test(input[key]);
                            }
                            else {
                                const match = /^([><=!]+) *([0-9]+)$/.exec(v);
                                if (match) {
                                    // --- 判断表达式：先确保输入是有限数值，防止 NaN 绕过大小比较 ---
                                    const rawVal = input[key];
                                    const validNum = typeof rawVal === 'number' || (typeof rawVal === 'string' && rawVal.trim() !== '');
                                    const inputNum = validNum ? Number(rawVal) : NaN;
                                    const num = Number(match[2]);
                                    if (!Number.isFinite(inputNum)) {
                                        needReturn = true;
                                    }
                                    else {
                                        switch (match[1]) {
                                            case '>': {
                                                needReturn = inputNum <= num;
                                                break;
                                            }
                                            case '<': {
                                                needReturn = inputNum >= num;
                                                break;
                                            }
                                            case '>=': {
                                                needReturn = inputNum < num;
                                                break;
                                            }
                                            case '<=': {
                                                needReturn = inputNum > num;
                                                break;
                                            }
                                            case '=':
                                            case '==':
                                            case '===': {
                                                needReturn = inputNum !== num;
                                                break;
                                            }
                                            case '!=':
                                            case '<>': {
                                                needReturn = inputNum === num;
                                                break;
                                            }
                                        }
                                    }
                                }
                                else {
                                    needReturn = input[key] !== v;
                                }
                            }
                        }
                    }
                    if (needReturn) {
                        this._setCheckError(rtn, lastVal);
                        return false;
                    }
                }
            }
        }
        return true;
    }

    /**
     * --- 检测提交的数据类型（会检测 XSRF） ---
     * @param input 要校验的输入项
     * @param rule 规则, int, double, num(可字符串), array, bool, string, ascii
     * @param rtn 返回值
     * @param ignore 忽略 xsrf 判断
     */
    protected _checkXInput(
        input: Record<string, kebab.Json>,
        rule: Record<string, kebab.Json[]>, rtn: kebab.Json[], ignore: boolean = false
    ): boolean {
        if (!ignore) {
            // --- 直接严格比对 XSRF Token，不把 Cookie 值塞入规则引擎，避免关键字/正则/空规则绕过与 ReDoS ---
            const expected = this._cookie['XSRF-TOKEN'];
            const submitted = input['_xsrf'];
            if (typeof expected !== 'string' || !expected || typeof submitted !== 'string' || !safeEqualString(submitted, expected)) {
                this._setCheckError(rtn, [0, 'Bad request, no permission.']);
                return false;
            }
        }
        return this._checkInput(input, rule, rtn);
    }

    /**
     * --- 当前页面开启 XSRF 支持（主要检测 cookie 是否存在） ---
     * --- 如果当前页面有 CDN，请不要使用 ---
     */
    protected _enabledXsrf(opt?: {
        'domain'?: string;
    }): void {
        // --- 设置 XSRF 值 ---
        if (!this._cookie['XSRF-TOKEN']) {
            const xsrf = lCore.random(16, lCore.RANDOM_LUN);
            this._xsrf = xsrf;
            lCore.setCookie(this, 'XSRF-TOKEN', xsrf, {
                'path': '/',
                'ssl': this._config.const.https,
                'httponly': true,
                'samesite': 'Lax',
                'domain': opt?.domain,
            });
            this._cookie['XSRF-TOKEN'] = xsrf;
        }
        else {
            this._xsrf = this._cookie['XSRF-TOKEN'];
        }
    }

    /**
     * --- 获取 Auth 字符串，用于客户端提交 ---
     * @param user 用户名
     * @param pwd 密码
     */
    protected _getBasicAuth(user: string, pwd: string): string {
        return 'Basic ' + lCrypto.base64Encode(user + ':' + pwd);
    }

    /**
     * --- 根据用户 ua 获取当前用户的设备类型 ---
     */
    protected _device(): 'android' | 'windows' | 'linux' | 'macintosh' | 'ipad' | 'unknown' {
        const ua = this._req.headers['user-agent']?.toLowerCase();
        if (!ua) {
            return 'unknown';
        }
        const list = ['android', 'windows', 'linux', 'macintosh', 'ipad', 'unknown'];
        for (const item of list) {
            if (!ua.includes(item)) {
                continue;
            }
            return item as any;
        }
        return 'unknown';
    }

    /** --- auth 对象 --- */
    private _authorization: { 'type': 'basic'; 'user': string; 'pwd': string; } | { 'type': 'bearer'; 'token': string; } | null = null;

    /**
     * --- 按 Authorization、GET _auth、POST _auth 顺序读取鉴权信息，空值或格式错误不回退 ---
     * @returns Basic Auth、Bearer Token 或 false（未提供或格式无效）
     */
    public getAuthorization():
        { 'type': 'basic'; 'user': string; 'pwd': string; } |
        { 'type': 'bearer'; 'token': string; } | false {
        if (this._authorization !== null) {
            return this._authorization;
        }
        let auth = '';
        if (this._headers['authorization'] !== undefined) {
            auth = this._headers['authorization'];
        }
        else if (this._get['_auth'] !== undefined) {
            auth = this._get['_auth'];
        }
        else if (this._post['_auth'] !== undefined) {
            auth = this._post['_auth'];
        }
        if (typeof auth !== 'string') {
            return false;
        }
        const spaceIdx = auth.indexOf(' ');
        if (spaceIdx === -1) {
            return false;
        }
        const scheme = auth.slice(0, spaceIdx).toLowerCase();
        const credential = auth.slice(spaceIdx + 1).trim();
        if (!credential) {
            return false;
        }
        if (scheme === 'bearer') {
            this._authorization = { 'type': 'bearer', 'token': credential };
            return this._authorization;
        }
        if (scheme !== 'basic') {
            return false;
        }
        // --- Basic Auth: base64(user:pwd) ---
        const decoded = lCrypto.base64Decode(credential);
        if (!decoded) {
            return false;
        }
        const colonIdx = decoded.indexOf(':');
        const user = colonIdx === -1 ? decoded : decoded.slice(0, colonIdx);
        const pwd = colonIdx === -1 ? '' : decoded.slice(colonIdx + 1);
        this._authorization = { 'type': 'basic', 'user': user, 'pwd': pwd };
        return this._authorization;
    }

    /**
     * --- 获取 data JSON 数据 ---
     * @param dataPath data 目录下的文件路径（不含 .json 扩展名）
     */
    protected async _loadData<T>(dataPath: string): Promise<T | false | null> {
        const realPath = resolveInsideBase(this._config.const.dataPath, `${dataPath}.json`);
        if (!realPath) {
            return null;
        }
        if (loadedData[realPath]) {
            return loadedData[realPath] as T;
        }
        const content = await lFs.getContent(realPath, 'utf8');
        if (!content) {
            return null;
        }
        const json = lText.parseJson<T>(content);
        if (!json) {
            return false;
        }
        loadedData[realPath] = json;
        return json;
    }

    /**
     * --- 跳转，支持相对本项目根路径的路径或绝对路径 ---
     * @param location 相对或绝对网址
     * @param httpCode HTTP 重定向状态码，默认 302
     */
    protected _location(location: string, httpCode: TRedirectHttpCode = 302): false {
        this._httpCode = httpCode;
        if (this._res) {
            this._res.setHeader('location', lText.urlResolve(this._config.const.urlBase, location));
            // this._res.writeHead(httpCode); Kebab 中要在最后设置，否则会报错：ERR_HTTP_HEADERS_SENT
        }
        return false;
    }

    /**
     * --- 开启 Session ---
     * @param link Kv 或 Db 实例
     * @param auth 开启请求凭据读取，使用 opt.header 或 Authorization / GET、POST 的 _auth；提供无效凭据不回退 Cookie
     * @param opt Session 选项，cookie 为 false 时不读取或写入 Cookie
     * @returns 是否初始化成功，匿名会话也返回 true
     */
    protected async _startSession(
        link: lDb.Pool | lKv.Kv,
        auth: boolean = false,
        opt: lSession.IOptions = {}
    ): Promise<boolean> {
        const sess = new lSession.Session();
        const ok = await sess.init(this, link, auth, opt);
        this._sess = ok ? sess : null;
        return ok;
    }

    // --- 本地化 ---

    /**
     * --- 设定语言并加载语言包 ---
     * @param loc 要加载的目标语言
     * @param pkg 包名，为空自动填充为 default
     */
    protected async _loadLocale(loc: string, pkg: string = 'default'): Promise<boolean> {
        // --- 校验语言码与包名，防止目录穿越与原型污染 ---
        if (!/^[a-zA-Z0-9_-]+$/.test(loc) || !/^[a-zA-Z0-9_.-]+$/.test(pkg) || pkg.includes('..')) {
            return false;
        }
        if (loc === '__proto__' || loc === 'constructor' || loc === 'prototype') {
            return false;
        }
        const lName = loc + '.' + pkg;
        this._locale = loc;
        if (!this._localeFiles.includes(lName)) {
            // --- 检测全局缓存是否加载 ---
            const lPath = this._config.const.dataPath + 'locale/' + lName;
            if (!localeFiles.includes(lPath)) {
                // --- 全局缓存没有，先加载全局缓存 ---
                const locData = await this._loadData<Record<string, any>>('locale/' + lName);
                if (!locData) {
                    return false;
                }
                this._locale = loc;
                localeData[lPath] ??= {};
                this._loadLocaleDeep(lPath, locData);
                localeFiles.push(lPath);
            }
            else {
                this._locale = loc;
            }
            // --- 缓存中一定有文件 ---
            this._localeData[loc] ??= {};
            for (const key in localeData[lPath]) {
                this._localeData[loc][key] = localeData[lPath][key];
            }
            this._localeFiles.push(lName);
        }
        else {
            this._locale = loc;
        }
        return true;
    }

    private _loadLocaleDeep(lPath: string, locData: Record<string, kebab.Json>, pre: string = ''): void {
        for (const k in locData) {
            const v = locData[k];
            if (typeof v === 'object') {
                this._loadLocaleDeep(lPath, v, pre + k + '.');
            }
            else {
                localeData[lPath][pre + k] = v;
            }
        }
    }

    /**
     * --- 根据当前后台语言包设置情况获取 JSON 字符串传输到前台 ---
     * @return string
     */
    protected _getLocaleJsonString(): string {
        if (this._localeData[this._locale] !== undefined) {
            return lText.stringifyJson(this._localeData[this._locale]);
        }
        else {
            return '{}';
        }
    }

    /**
     * --- 获取当前语言名 ---
     */
    protected _getLocale(): string {
        return this._locale;
    }

    /**
     * --- 开启跨域请求 ---
     * @param opt 可选 CORS 配置
     * 返回 true 接续执行，返回 false 需要中断用户本次访问（options 请求）
     */
    protected _cross(opt: {
        /** --- 允许的来源列表，默认 '*' --- */
        'origins'?: string[];
        /** --- 允许的请求头，默认 '*' --- */
        'headers'?: string;
        /** --- 允许的方法，默认 '*' --- */
        'methods'?: string;
        /** --- 是否允许发送凭据（cookie），默认 false --- */
        'credentials'?: boolean;
    } = {}): boolean {
        if (opt.origins?.length) {
            const reqOrigin = this._headers['origin'] ?? '';
            if (opt.origins.includes(reqOrigin)) {
                this._res.setHeader('access-control-allow-origin', reqOrigin);
            }
            const vary = this._res.getHeader('vary');
            const rawVary = Array.isArray(vary) ? vary.join(',') : String(vary ?? '');
            const varyList = rawVary.split(',').map(item => item.trim()).filter(Boolean);
            if (!varyList.some(item => item === '*' || item.toLowerCase() === 'origin')) {
                varyList.push('Origin');
                this._res.setHeader('vary', varyList.join(', '));
            }
        }
        else if (!opt.credentials) {
            this._res.setHeader('access-control-allow-origin', '*');
        }
        this._res.setHeader('access-control-allow-headers', opt.headers ?? '*');
        this._res.setHeader('access-control-allow-methods', opt.methods ?? '*');
        if (opt.credentials && this._res.getHeader('access-control-allow-origin')) {
            this._res.setHeader('access-control-allow-credentials', 'true');
        }
        if (this._req.method === 'OPTIONS') {
            this._res.setHeader('access-control-max-age', '3600');
            this._httpCode = 204;
            return false;
        }
        return true;
    }

    /**
     * --- 获取语言包值 ---
     * @param key
     * @param data 要替换的数据
     */
    public _l(key: string, data?: string[]): string {
        if (!this._localeData[this._locale]) {
            return '[LocaleError]' + key;
        }
        if (!this._localeData[this._locale][key]) {
            return '[LocaleError]' + key;
        }
        if (data) {
            let i: number = -1;
            return this._localeData[this._locale][key].replace(/\?/g, function() {
                ++i;
                if (!data[i]) {
                    return '';
                }
                return data[i];
            });
        }
        else {
            return this._localeData[this._locale][key];
        }
    }

    /**
     * --- 发送 socket 文本 ---
     * @param data 要发送的信息
     */
    protected _writeText(data: Buffer | string | Array<Buffer | string>): boolean {
        return this._socket.writeText(data);
    }

    /**
     * --- 发送结果对象文本 ---
     * @param data 要发送的结果对象，如 [0, 'Failed.']
     */
    protected _writeResult(data: kebab.Json): boolean {
        return this._socket.writeResult(data);
    }

    /**
     * --- 发送 socket 二进制 ---
     * @param data 要发送的信息
     */
    protected _writeBinary(data: Buffer | string | Array<Buffer | string>): boolean {
        return this._socket.writeBinary(data);
    }

    /**
     * --- 发送 socket ping ---
     * @param data 要发送的信息
     */
    protected _ping(data?: Buffer | string): boolean {
        return this._socket.ping(data);
    }

    /**
     * --- 发送 socket pong ---
     * @param data 要发送的信息
     */
    protected _pong(data?: Buffer | string): boolean {
        return this._socket.pong(data);
    }

    /**
     * --- 主动关闭当前 socket 连接 ---
     * @param code WebSocket 关闭码
     * @param reason 关闭原因
     */
    protected _end(code: number = 1000, reason: string = ''): void {
        this._socket.end(code, reason);
    }

    /**
     * --- 获取 formdata 的信息 ---
     * @param events 文件处理情况
     * @param limits 上传限制
     * @returns 是否解析成功；失败原因通过 events.onerror 通知，连接中断时可能无法发送响应
     */
    protected async _handleFormData(
        events: sRoute.IFormDataEvents = {},
        limits: sRoute.IFormDataLimits = {}
    ): Promise<boolean> {
        const rtn = await sRoute.getFormData(this._req, events, limits);
        if (!rtn) {
            return false;
        }
        // --- 保留集合引用，特殊字段名也只写成自有属性 ---
        Object.defineProperties(this._post, Object.getOwnPropertyDescriptors(rtn.post));
        Object.defineProperties(this._files, Object.getOwnPropertyDescriptors(rtn.files));
        return true;
    }

}
