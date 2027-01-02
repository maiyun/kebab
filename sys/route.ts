/**
 * Project: Kebab, User: JianSuoQiYue
 * Date: 2019-4-15 13:40
 * Last: 2020-4-14 13:52:00, 2022-09-07 01:43:31, 2023-12-29 17:24:03, 2024-2-7 00:28:50, 2024-6-6 15:15:54, 2025-6-13 19:23:53, 2025-9-22 15:48:53, 2025-9-23 11:26:50, 2025-10-30 17:44:41, 2026-8-22
 */
// --- 系统 ---
import * as http from 'http';
import * as http2 from 'http2';
import * as net from 'net';
import * as fs from 'fs';
import * as nodePath from 'path';
import * as stream from 'stream';
// --- 库和定义 ---
import * as lFs from '#kebab/lib/fs.js';
import * as lZlib from '#kebab/lib/zlib.js';
import * as lCore from '#kebab/lib/core.js';
import * as lText from '#kebab/lib/text.js';
import * as lNetResponse from '#kebab/lib/net/response.js';
import * as lUndiciResponse from '#kebab/lib/undici/response.js';
import * as lWs from '#kebab/lib/ws.js';
import * as lLang from '#kebab/lib/lang.js';
import * as sCtr from './ctr.js';
import * as kebab from '#kebab/index.js';
import { getBodyRate, pipeResponse } from '#kebab/sys/route/response.js';

/**
 * --- 只用于推导公开 URL；不改变真实 TLS 状态，也不验证转发头来源 ---
 * @param req HTTP 或 HTTP/2 请求
 * @param fallback 实际连接协议；X-Forwarded-Proto 首项不是有效的 http/https 时使用
 * @returns 对外 URL 协议；ws/wss 保持原值
 */
function getPublicProtocol(req: Pick<http.IncomingMessage, 'headers'>, fallback: string): string {
    if (fallback !== 'http:' && fallback !== 'https:') {
        return fallback;
    }
    const xForwardedProto = req.headers['x-forwarded-proto'];
    if (typeof xForwardedProto === 'string' && xForwardedProto.length <= 4096) {
        const first = xForwardedProto.split(',', 1)[0].trim();
        if (/^(?:http|https)$/iu.test(first)) {
            return first.toLowerCase() + ':';
        }
    }
    return fallback;
}

/** --- 已加载的项目配置，按 kebab.json 的文件路径缓存，已补齐全局默认值 --- */
let kebabConfigs: Record<string, kebab.IConfig> = {};

/**
 * --- 清空缓存的项目配置，下次请求时重新读取文件 ---
 */
export function clearKebabConfigs(): void {
    kebabConfigs = {};
}

/**
 * --- 输出 500 错误响应 ---
 * @param res 响应对象
 */
function respond500(res: http2.Http2ServerResponse | http.ServerResponse): void {
    const content = '<h1>500 Server Error</h1>';
    if (!res.headersSent) {
        res.setHeader('content-type', 'text/html; charset=utf-8');
        res.setHeader('content-length', Buffer.byteLength(content));
        lCore.writeHead(res, 500);
    }
    if (!res.writableEnded) {
        res.end(content);
    }
}

/**
 * --- 保存用户输入的字段名和值，__proto__ 也只作为普通字段，不会改变对象原型 ---
 * @param target 目标对象
 * @param key 键
 * @param value 值
 */
function setInputValue<T>(target: Record<string, T>, key: string, value: T): void {
    Object.defineProperty(target, key, {
        'configurable': true,
        'enumerable': true,
        'value': value,
        'writable': true,
    });
}

/**
 * --- 校验并解析控制器模块路径，防止目录穿越、特殊 URL 字符及访问保留 middle 控制器 ---
 * @param baseDir ctr/ 或 ws/ 绝对目录
 * @param relName 控制器相对路径（不含 .js）
 * @param blockMiddle 是否禁止 middle 控制器
 * @returns 位于基目录内的绝对 .js 路径；不合法返回 null
 */
function resolveCtrFile(baseDir: string, relName: string, blockMiddle: boolean): string | null {
    if (!relName || /[\0\\?#%]/.test(relName) || nodePath.isAbsolute(relName)) {
        return null;
    }
    const segs = relName.split('/');
    for (const seg of segs) {
        if (!seg || seg === '.' || seg === '..') {
            return null;
        }
        if (blockMiddle && seg.toLowerCase() === 'middle') {
            return null;
        }
    }
    const base = nodePath.resolve(baseDir);
    const target = nodePath.resolve(base, `${relName}.js`);
    const diff = nodePath.relative(base, target);
    if (!diff || diff === '..' || diff.startsWith(`..${nodePath.sep}`) || nodePath.isAbsolute(diff)) {
        return null;
    }
    return target;
}

/**
 * --- 输出 404 错误响应 ---
 * @param res 响应对象
 * @param config 配置对象（用于检查 #404 路由）
 */
function respond404(
    res: http2.Http2ServerResponse | http.ServerResponse,
    config: kebab.IConfig | null
): void {
    if (config?.route?.['#404']) {
        if (!res.headersSent) {
            res.setHeader('location', lText.urlResolve(config.const.urlBase, config.route['#404']));
            lCore.writeHead(res, 302);
        }
        if (!res.writableEnded) {
            res.end('');
        }
        return;
    }
    const content = '<h1>404 Not found</h1>';
    if (!res.headersSent) {
        res.setHeader('content-type', 'text/html; charset=utf-8');
        res.setHeader('content-length', Buffer.byteLength(content));
        lCore.writeHead(res, 404);
    }
    if (!res.writableEnded) {
        res.end(content);
    }
}

/** --- 单次请求的性能与慢日志追踪对象，由 child 传入并在 middle 与控制器间共享 --- */
export interface IRequestPerf {
    /** --- 当前请求的慢接口阈值（ms），undefined 沿用全局 slowRequestMs，0 表示不记录慢日志 --- */
    'slowMs'?: number;
    /** --- 是否经过反向代理 --- */
    'rproxy'?: boolean;
    /** --- 是否由静态文件直出处理 --- */
    'staticFile'?: boolean;
}

/**
 * --- 若为动态路径则执行此函数，此函数不进行判断 kebab.json 是否存在 ---
 * @param data 传导的数据
 */
export async function run(data: {
    'req': http2.Http2ServerRequest | http.IncomingMessage;
    'res'?: http2.Http2ServerResponse | http.ServerResponse;
    /** --- WebSocket 连接的 socket 对象 --- */
    'socket'?: net.Socket;
    /** --- WebSocket 的 head 数据 --- */
    'head'?: Buffer;
    'uri': kebab.IUrlParse;
    /** --- 虚拟主机当前动态目录的绝对根目录，末尾带 / --- */
    'rootPath': string;
    /** --- base url，如 /abc/vhost/，前后都带 / --- */
    'urlBase': string;
    /** --- 前面不带 /，末尾不一定，以用户请求为准 --- */
    'path': string;
    /** --- timeout timer --- */
    'timer'?: {
        'timer': NodeJS.Timeout;
        'timeout': number;
        'callback': () => void;
    };
    /** --- 请求级性能与慢日志追踪对象 --- */
    'perf'?: IRequestPerf;
}): Promise<boolean> {
    // --- 判断 kebab config 是否已经读取过 ---
    if (!kebabConfigs[data.rootPath + 'kebab.json']) {
        const configContent = await lFs.getContent(data.rootPath + 'kebab.json', 'utf8');
        if (!configContent) {
            if (data.res) {
                const content = '<h1>500 Server Error</h1>';
                data.res.setHeader('content-type', 'text/html; charset=utf-8');
                data.res.setHeader('content-length', Buffer.byteLength(content));
                lCore.writeHead(data.res, 500);
                data.res.end(content);
            }
            else {
                data.socket?.destroy();
            }
            return true;
        }
        kebabConfigs[data.rootPath + 'kebab.json'] = lText.parseJson<any>(configContent);
        const routeContent = await lFs.getContent(data.rootPath + 'route.json', 'utf8');
        if (routeContent) {
            kebabConfigs[data.rootPath + 'kebab.json'].route = lText.parseJson<any>(routeContent);
        }
        // --- 用全局配置补齐项目中没设置的项，已有设置不覆盖 ---
        for (const name in lCore.globalConfig) {
            if (typeof lCore.globalConfig[name] !== 'object') {
                if (kebabConfigs[data.rootPath + 'kebab.json'][name] === undefined) {
                    kebabConfigs[data.rootPath + 'kebab.json'][name] = lCore.globalConfig[name];
                }
                continue;
            }
            for (const name2 in lCore.globalConfig[name]) {
                if (kebabConfigs[data.rootPath + 'kebab.json'][name] === undefined) {
                    kebabConfigs[data.rootPath + 'kebab.json'][name] = {};
                }
                if (kebabConfigs[data.rootPath + 'kebab.json'][name][name2] === undefined) {
                    kebabConfigs[data.rootPath + 'kebab.json'][name][name2] = lCore.globalConfig[name][name2];
                }
            }
        }
    }
    // --- 加载 kebab config ---
    const config: kebab.IConfig = {} as kebab.Json;
    const configData = kebabConfigs[data.rootPath + 'kebab.json'];
    // --- 合并 configData 到 config ---
    for (const name in configData) {
        config[name] = configData[name];
    }
    // --- 复制一份 set，后面改资源地址时就不会改动原来的配置 ---
    config.set = { ...config.set };
    /** --- 公开 URL 协议仅用于生成地址，不改变原请求协议和 TLS 状态 --- */
    const publicProtocol = getPublicProtocol(data.req, data.uri.protocol ?? '');
    /** --- host 不带公开协议的默认端口（HTTP 的 80、HTTPS 的 443）--- */
    let hostCanonical = data.uri.host ?? '';
    if (publicProtocol === 'https:' && Number(data.uri.port) === 443) {
        hostCanonical = lText.parseHost(hostCanonical).rawHostname;
    }
    else if (publicProtocol === 'http:' && Number(data.uri.port) === 80) {
        hostCanonical = lText.parseHost(hostCanonical).rawHostname;
    }
    /** --- 网址开头的公开协议和 host，如 https://example.com --- */
    const urlOrigin = `${publicProtocol}//${hostCanonical}`;
    config.const = {
        'path': data.path,
        'qs': data.uri.query ?? '',
        'qss': data.uri.query ? '?' + data.uri.query : '',
        'startTime': process.hrtime.bigint(),
        'startMemory': process.memoryUsage().rss,

        // --- 环境判断 ---

        'mobile': data.req.headers['user-agent'] ? data.req.headers['user-agent'].toLowerCase().includes('mobile') : false,
        'wechat': data.req.headers['user-agent'] ? data.req.headers['user-agent'].toLowerCase().includes('micromessenger') : false,
        'miniprogram': data.req.headers['referer'] ? (data.req.headers['referer'].toLowerCase().startsWith('https://servicewechat.com/') ? 'wechat' : '') : '',
        'https': data.uri.protocol === 'https:' ? true : false,
        'host': data.uri.host ?? '',
        'hostname': data.uri.hostname ?? '',
        'hostport': data.uri.port ? parseInt(data.uri.port) : (data.uri.protocol === 'https:' ? 443 : 80),
        'hostCanonical': hostCanonical,
        'urlOrigin': urlOrigin,
        'uri': data.uri,

        // --- 服务端用的路径 ---

        'rootPath': data.rootPath,
        'ctrPath': data.rootPath + 'ctr/',
        'viewPath': data.rootPath + 'view/',
        'dataPath': data.rootPath + 'data/',
        'modPath': data.rootPath + 'mod/',
        'wsPath': data.rootPath + 'ws/',

        // --- 前端用的路径 ---

        'urlBase': data.urlBase,
        'urlStc': data.urlBase + 'stc/',
        'urlFull': `${urlOrigin}${data.urlBase}`,
        'urlStcFull': ''
    };
    config.const.urlStcFull = config.const.urlFull + 'stc/';
    if (lText.isFalsy(config.set.staticPath)) {
        config.set.staticPath = config.const.urlStc;
    }
    if (lText.isFalsy(config.set.staticPathFull)) {
        config.set.staticPathFull = config.const.urlStcFull;
    }
    /** --- data.path 是安全的，不会是 ../../ 来访问到了外层，已经做过处理 --- */
    let path = data.path;
    // --- 如果为空则定义为 @ ---
    if (path === '') {
        path = '@';
    }
    /** --- 这些静态资源路径不自动跳转到语言页，仅允许精确匹配的静态路径直出 --- */
    const stcPaths = /^(?:stc\/.*|favicon\.\w+|apple[\w-]+?\.png|[\w-]+?\.(?:txt|html|xml))$/;
    // --- 检测是否托管语言页面 ---
    const param: string[] = [];
    if (config.lang && data.res && !stcPaths.test(path)) {
        // --- 仅仅 res 模式支持 config.lang；仅当首段在白名单语种中才视为已带语言前缀 ---
        const langPrefix = path.slice(0, 2);
        if (path[2] !== '/' || !config.lang.list.includes(langPrefix)) {
            // --- 不管是首页还是 @ 页，都会到此处（已经有合法语言目录不会到这里） ---
            if (config.lang.direct.every(item => !path.startsWith(item))) {
                // --- 不放行 ---
                /** --- 浏览器语种 --- */
                const lang = lLang.getCodeByAccept(data.req.headers['accept-language']?.toLowerCase() ?? config.lang.list[0]);
                /** --- 组合要跳转的路径 --- */
                const apath = config.const.path + (config.const.qs ? '?' + config.const.qs : '');
                if (config.lang.list.includes(lang)) {
                    data.res.setHeader('location', config.const.urlBase + lang + '/' + apath);
                    lCore.writeHead(data.res, 302);
                    data.res.end('');
                    return true;
                }
                data.res.setHeader('location', config.const.urlBase + config.lang.list[0] + '/' + apath);
                lCore.writeHead(data.res, 302);
                data.res.end('');
                return true;
            }
        }
        else {
            // --- 已经是含语言的路径了 --
            param.push(path.slice(0, 2));
            path = path.slice(3);
            if (!path) {
                path = '@';
            }
        }
    }
    // --- 检查路由表 ---
    let match: RegExpExecArray | null = null;
    let pathLeft: string = '', pathRight: string = '';
    for (const rule in config.route) {
        const ruleVal = config.route[rule];
        if ((match = (new RegExp('^' + rule + '$')).exec(path))) {
            if (data.res) {
                [pathLeft, pathRight] = getPathLeftRight(ruleVal);
            }
            else {
                pathLeft = getWsCtrName(ruleVal);
            }
            for (let i = 1; i < match.length; ++i) {
                param.push(match[i]);
            }
            break;
        }
    }
    if (!match) {
        if (data.res) {
            [pathLeft, pathRight] = getPathLeftRight(path);
        }
        else {
            pathLeft = getWsCtrName(path);
        }
    }
    // --- 若文件名为保留的 middle 将不允许进行 ---
    if (pathLeft.startsWith('middle')) {
        if (data.res) {
            respond404(data.res, config);
        }
        else {
            data.socket?.destroy();
        }
        return true;
    }

    // --- 原始 GET ---
    const get = data.uri.query ? lText.queryParse(data.uri.query) : {};
    // --- Cookie ---
    const cookies: Record<string, string> = {};
    if (data.req.headers['cookie']) {
        const hcookies: string[] = data.req.headers['cookie'].split(';');
        for (const cookie of hcookies) {
            const eqIndex = cookie.indexOf('=');
            if (eqIndex === -1) {
                continue;
            }
            const key = cookie.slice(0, eqIndex).trim();
            const rawVal = cookie.slice(eqIndex + 1);
            try {
                setInputValue(cookies, key, decodeURIComponent(rawVal));
            }
            catch {
                setInputValue(cookies, key, rawVal);
            }
        }
    }
    // --- 处理 headers ---
    const headers: http.IncomingHttpHeaders = {};
    for (const key in data.req.headers) {
        setInputValue(headers, key.toLowerCase(), data.req.headers[key]);
    }
    /** --- 开发者返回值 --- */
    let rtn: kebab.Json;

    if (data.socket && (data.req instanceof http.IncomingMessage)) {
        // --- socket 模式 ---
        // --- 判断真实控制器文件是否存在（校验路径在 wsPath 内） ---
        let filePath = resolveCtrFile(config.const.wsPath, pathLeft, false);
        if (!filePath || !await lFs.isFile(filePath)) {
            // --- 指定的控制器不存在，回退默认 handler.js ---
            filePath = config.const.wsPath + 'handler.js';
            if (!await lFs.isFile(filePath)) {
                // --- 默认 handler 也不存在 ---
                data.socket?.destroy();
                return true;
            }
        }
        // --- 加载控制器文件 ---
        const ctrCtr: typeof sCtr.Ctr = (await import((!filePath.startsWith('/') ? '/' : '') + filePath)).default;
        const cctr: sCtr.Ctr = new ctrCtr(config, data.req);
        // --- 先处理 web socket 的情况 ---
        let wsSocket: lWs.Socket;
        try {
            const options = cctr.onUpgrade();
            // --- 默认无消息发送 3 分钟 ---
            options.timeout ??= 60_000 * 3;
            wsSocket = lWs.createServer(data.req, data.socket, data.head, options);
            cctr.setPrototype('_socket', wsSocket);
        }
        catch (e: unknown) {
            lCore.log(cctr, lText.stringifyError(e), '-error');
            data.socket?.destroy();
            return true;
        }
        cctr.setPrototype('_param', param);
        cctr.setPrototype('_action', pathRight);
        cctr.setPrototype('_headers', headers);
        cctr.setPrototype('_get', get);
        cctr.setPrototype('_cookie', cookies);

        try {
            rtn = await (cctr as kebab.Json).onLoad();
        }
        catch (e: unknown) {
            lCore.log(cctr, lText.stringifyError(e), '-error');
            data.socket?.destroy();
            return true;
        }
        if (rtn === undefined || rtn === true) {
            try {
                rtn = await (cctr as kebab.Json).onReady();
            }
            catch (e: unknown) {
                lCore.log(cctr, lText.stringifyError(e), '-error');
                data.socket?.destroy();
                return true;
            }
            if (rtn === undefined || rtn === true) {
                await new Promise<void>(function(resolve) {
                    wsSocket.on('message', async function(msg): Promise<void> {
                        switch (msg.opcode) {
                            case lWs.EOpcode.CLOSE: {
                                try {
                                    const r = await (cctr as kebab.Json)['onMessage'](msg.data, msg.opcode);
                                    if (r === false) {
                                        break;
                                    }
                                }
                                catch (e: unknown) {
                                    lCore.log(cctr, lText.stringifyError(e), '-error');
                                }
                                wsSocket.end();
                                break;
                            }
                            case lWs.EOpcode.PING: {
                                try {
                                    const r = await (cctr as kebab.Json)['onMessage'](msg.data, msg.opcode);
                                    if (r === false) {
                                        break;
                                    }
                                    wsSocket.pong();
                                }
                                catch (e: unknown) {
                                    lCore.log(cctr, lText.stringifyError(e), '-error');
                                }
                                break;
                            }
                            case lWs.EOpcode.BINARY:
                            case lWs.EOpcode.TEXT: {
                                try {
                                    const r = await (cctr as kebab.Json)['onMessage'](msg.data, msg.opcode);
                                    if (r === false) {
                                        break;
                                    }
                                    const wrtn = await (cctr as kebab.Json)['onData'](msg.opcode === lWs.EOpcode.TEXT ? msg.data.toString() : msg.data, msg.opcode);
                                    if (wrtn === false) {
                                        wsSocket.end();
                                        return;
                                    }
                                    if (!wrtn) {
                                        return;
                                    }
                                    if (wrtn instanceof Buffer) {
                                        wsSocket.writeBinary(wrtn);
                                        return;
                                    }
                                    if (typeof wrtn === 'string') {
                                        if (!wrtn) {
                                            return;
                                        }
                                        wsSocket.writeText(wrtn);
                                        return;
                                    }
                                    if (typeof wrtn === 'object') {
                                        // --- 返回的是数组，那么代表可能是 JSON，可能是对象序列 ---
                                        wsSocket.writeResult(wrtn);
                                        return;
                                    }
                                }
                                catch (e: unknown) {
                                    lCore.log(cctr, lText.stringifyError(e), '-error');
                                }
                                break;
                            }
                            default: {
                                // --- nothing ---
                            }
                        }
                    }).on('drain', async () => {
                        try {
                            await (cctr as kebab.Json)['onDrain']();
                        }
                        catch (e: unknown) {
                            lCore.log(cctr, lText.stringifyError(e), '-error');
                        }
                    }).on('error', (e: unknown) => {
                        lCore.log(cctr, lText.stringifyError(e), '-error');
                    }).on('end', async () => {
                        try {
                            await (cctr as kebab.Json)['onEnd']();
                        }
                        catch (e: unknown) {
                            lCore.log(cctr, lText.stringifyError(e), '-error');
                        }
                    }).on('close', async () => {
                        try {
                            await (cctr as kebab.Json)['onClose']();
                        }
                        catch (e: unknown) {
                            lCore.log(cctr, lText.stringifyError(e), '-error');
                        }
                        resolve();
                    });
                });
                return true;
            }
        }
        if (!wsSocket.ended) {
            wsSocket.end();
        }
        return true;
    }
    if (!data.res) {
        return true;
    }
    // --- 加载中间控制器 ---
    const middleCtr = (await import((!config.const.ctrPath.startsWith('/') ? '/' : '') + config.const.ctrPath + 'middle.js')).default as typeof sCtr.Ctr;
    const middle: sCtr.Ctr = new middleCtr(config, data.req, data.res);
    /** --- 可能存在的最终控制器 --- */
    let cctr: sCtr.Ctr | null = null;
    // --- 对信息进行初始化 ---
    if (data.timer) {
        middle.setPrototype('_timer', data.timer);
    }
    if (data.perf) {
        middle.setPrototype('_perf', data.perf);
    }
    // --- 路由定义的参数序列 ---
    middle.setPrototype('_param', param);
    // --- action 名 ---
    middle.setPrototype('_action', pathRight);
    middle.setPrototype('_headers', headers);

    middle.setPrototype('_get', get);
    middle.setPrototype('_cookie', cookies);

    /** --- 是否让框架自动获取 post，1 为自动（默认） --- */
    const reqStartRtn = await middle.onReqStart();
    if (reqStartRtn === -1) {
        // --- 代理/反代了，什么也不管 ---
        return true;
    }
    // --- 检测 path 是否是静态文件 ---
    // --- 只能在这里做，因为 onReqStart 里面可能有反代，反代不能让 stc 等路径直连 ---
    // --- 也得同时给反代走，所以 onReqStart 之后才能走到这一步判断 ---
    if (stcPaths.test(data.path)) {
        return false;
    }
    if (reqStartRtn === 1) {
        const rawPost = await getPost(data.req);
        if (!rawPost) {
            return true;
        }
        // --- 原始 POST ---
        middle.setPrototype('_rawPost', rawPost.raw);
        // --- 原始 input ---
        middle.setPrototype('_input', rawPost.input);
        // --- 处理后的 post ---
        middle.setPrototype('_post', rawPost.post);
        // --- form data 格式交由用户自行获取，可以直接获取文件流，然后做他想做的事情 ---
    }

    // --- 执行中间控制器的 onLoad ---
    try {
        rtn = await (middle.onLoad() as kebab.Json);
    }
    catch (e: unknown) {
        lCore.log(middle, '(E03)' + lText.stringifyError(e), '-error');
        respond500(data.res);
        return true;
    }
    let cacheTTL: number = middle.getPrototype('_cacheTTL');
    let httpCode: number = middle.getPrototype('_httpCode');
    let responseRate: number = middle.getPrototype('_responseRate');
    if (rtn === undefined || rtn === true) {
        // --- 只有不返回或返回 true 时才加载控制文件 ---
        try {
            rtn = await (middle.onReady() as kebab.Json);
        }
        catch (e: unknown) {
            lCore.log(middle, '(E05)' + lText.stringifyError(e), '-error');
            respond500(data.res);
            return true;
        }
        cacheTTL = middle.getPrototype('_cacheTTL');
        httpCode = middle.getPrototype('_httpCode');
        responseRate = middle.getPrototype('_responseRate');
        if (rtn === undefined || rtn === true) {
            // --- 判断真实控制器文件是否存在（校验路径在 ctrPath 内且禁止 middle） ---
            const filePath = resolveCtrFile(config.const.ctrPath, pathLeft, true);
            if (!filePath || !await lFs.isFile(filePath)) {
                // --- 指定的控制器不存在 ---
                respond404(data.res, config);
                return true;
            }
            // --- 加载控制器文件 ---
            const ctrCtr: typeof sCtr.Ctr = (await import((!filePath.startsWith('/') ? '/' : '') + filePath)).default;
            cctr = new ctrCtr(config, data.req, data.res ?? data.socket!);
            // --- 对信息进行初始化 ---
            cctr.setPrototype('_timer', middle.getPrototype('_timer'));
            cctr.setPrototype('_perf', middle.getPrototype('_perf'));
            cctr.setPrototype('_waitInfo', middle.getPrototype('_waitInfo'));
            // --- 路由定义的参数序列 ---
            cctr.setPrototype('_param', param);
            cctr.setPrototype('_action', middle.getPrototype('_action'));
            cctr.setPrototype('_headers', headers);

            cctr.setPrototype('_get', get);
            cctr.setPrototype('_rawPost', middle.getPrototype('_rawPost'));
            cctr.setPrototype('_input', middle.getPrototype('_input'));
            cctr.setPrototype('_files', middle.getPrototype('_files'));
            cctr.setPrototype('_post', middle.getPrototype('_post'));

            cctr.setPrototype('_cookie', cookies);
            if (!cctr.getPrototype('_sess') && middle.getPrototype('_sess')) {
                const middleSess = middle.getPrototype('_sess')!;
                cctr.setPrototype('_session', middle.getPrototype('_session'));
                cctr.setPrototype('_sess', middleSess);
                middleSess.bindCtr(cctr);
            }

            cctr.setPrototype('_cacheTTL', middle.getPrototype('_cacheTTL'));
            cctr.setPrototype('_responseRate', middle.getPrototype('_responseRate'));
            cctr.setPrototype('_xsrf', middle.getPrototype('_xsrf'));
            cctr.setPrototype('_httpCode', middle.getPrototype('_httpCode'));

            // --- 强制 HTTPS（构造规范化 https 目标地址，防止死循环与 // 开放重定向） ---
            if (config.set.mustHttps && !config.const.https) {
                const safePath = `${config.const.urlBase}${config.const.path.replace(/^\/+/, '')}${config.const.qss}`;
                data.res.setHeader('location', `https://${config.const.hostname}${safePath}`);
                lCore.writeHead(data.res, 302);
                data.res.end('');
                return true;
            }
            pathRight = pathRight.replace(/-([a-zA-Z0-9])/g, function(t, t1: string): string {
                return t1.toUpperCase();
            });
            // --- 按实际调用名检查，框架基类及 Object 原型的成员不能作为 action ---
            if (pathRight.startsWith('_') || pathRight in sCtr.Ctr.prototype) {
                respond404(data.res, config);
                return true;
            }
            if (((cctr as kebab.Json)[pathRight] === undefined) || (typeof (cctr as kebab.Json)[pathRight] !== 'function')) {
                respond404(data.res, config);
                return true;
            }
            // --- 执行 onLoad 方法 ---
            try {
                rtn = await (cctr.onLoad() as kebab.Json);
                // --- 执行 action ---
                if (rtn === undefined || rtn === true) {
                    try {
                        rtn = await (cctr.onReady() as kebab.Json);
                        // --- 执行 action ---
                        if (rtn === undefined || rtn === true) {
                            rtn = await (cctr as kebab.Json)[pathRight]();
                            rtn = await (cctr.onUnload(rtn) as kebab.Json);
                            rtn = await (middle.onUnload(rtn) as kebab.Json);
                            const sess = cctr.getPrototype('_sess');
                            if (sess) {
                                await sess.update();
                            }
                        }
                    }
                    catch (e: unknown) {
                        lCore.log(cctr, '(E05)' + lText.stringifyError(e), '-error');
                        respond500(data.res);
                        await waitCtr(cctr);
                        return true;
                    }
                }
                // --- 获取 ctr 设置的 cache、hcode 和限速 ---
                cacheTTL = cctr.getPrototype('_cacheTTL');
                httpCode = cctr.getPrototype('_httpCode');
                responseRate = cctr.getPrototype('_responseRate');
            }
            catch (e: unknown) {
                lCore.log(cctr, '(E04)' + lText.stringifyError(e), '-error');
                respond500(data.res);
                await waitCtr(cctr);
                return true;
            }
        }
    }
    // --- 设置缓存 ---
    if (!data.res.headersSent && (cacheTTL > 0)) {
        data.res.setHeader('expires', new Date(Date.now() + cacheTTL * 1_000).toUTCString());
        data.res.setHeader('cache-control', 'max-age=' + cacheTTL.toString());
    }
    // --- 记录控制器有没有设置状态码；没设置时，带 Location 且无返回内容就用 302 ---
    const hasCustomHttpCode = httpCode !== 0;
    // --- 设置自定义 hcode ---
    if (httpCode === 0) {
        httpCode = 200;
    }
    const bytesPerSecond = getBodyRate(
        responseRate, data.req.method, data.res.headersSent ? data.res.statusCode : httpCode
    );
    // --- 判断返回值 ---
    if (rtn === undefined || typeof rtn === 'boolean' || rtn === null) {
        if (data.res.headersSent) {
            // --- 已经自行输出过 writeHead，可能自行处理了内容，如 pipe，则不再 writeHead ---
        }
        else {
            lCore.writeHead(data.res, data.res.getHeader('location') && !hasCustomHttpCode ? 302 : httpCode);
        }
        if (!data.res.writableEnded) {
            // --- 如果当前还没结束，则强制关闭连接，一切 pipe 请自行在方法中 await，否则会被中断 ---
            data.res.end('');
        }
        await waitCtr(cctr ?? middle);
        return true;
    }
    if (typeof rtn === 'string' || rtn instanceof Buffer) {
        // --- 返回的是纯字符串，直接输出 ---
        /** --- 当前的压缩对象 --- */
        let compress: lZlib.ICompress | null = null;
        if (!data.res.headersSent) {
            if (!data.res.getHeader('content-type')) {
                data.res.setHeader('content-type', 'text/html; charset=utf-8');
            }
            if (Buffer.byteLength(rtn) >= 1024) {
                compress = lZlib.createCompress(data.req.headers['accept-encoding'] ?? '');
                if (compress) {
                    data.res.setHeader('content-encoding', compress.type);
                }
            }
            lCore.writeHead(data.res, httpCode);
        }
        if (!data.res.writableEnded) {
            if (compress || bytesPerSecond) {
                pipeResponse([rtn], data.res, {
                    'compress': compress?.compress,
                    'bytesPerSecond': bytesPerSecond,
                });
            }
            else {
                data.res.end(rtn);
            }
        }
    }
    else if (
        rtn instanceof stream.Readable ||
        rtn instanceof lNetResponse.Response ||
        rtn instanceof lUndiciResponse.Response
    ) {
        // --- 返回的是流，那就以管道的形式输出 ---
        const stm = rtn instanceof stream.Readable ? rtn : rtn.getStream();
        if (!stm) {
            data.res.end('');
            await waitCtr(cctr ?? middle);
            return true;
        }
        /** --- 当前的压缩对象 --- */
        let compress: lZlib.ICompress | null = null;
        if (!data.res.headersSent) {
            if (!data.res.getHeader('content-type')) {
                data.res.setHeader('content-type', 'text/html; charset=utf-8');
            }
            compress = lZlib.createCompress(data.req.headers['accept-encoding'] ?? '');
            if (compress) {
                // --- Node.js 自动设置 transfer-encoding: chunked ---
                data.res.setHeader('content-encoding', compress.type);
                // --- 压缩后大小会变，删掉原来的 content-length ---
                data.res.removeHeader('content-length');
            }
            lCore.writeHead(data.res, httpCode);
        }
        if (!data.res.writableEnded) {
            pipeResponse([stm], data.res, {
                'compress': compress?.compress,
                'bytesPerSecond': bytesPerSecond,
            });
        }
    }
    else if (typeof rtn === 'object') {
        // --- 返回的是数组，那么代表可能是 JSON，可能是对象序列 ---
        if (Array.isArray(rtn)) {
            // --- [0, 'xxx'] 模式，或 [string, Readable] 模式 ---
            if (rtn.length === 0) {
                // --- 异常 ---
                if (!data.res.headersSent) {
                    lCore.writeHead(data.res, 500);
                }
                if (!data.res.writableEnded) {
                    data.res.end('<h1>500 Internal server error</h1>');
                }
            }
            else {
                if (typeof rtn[0] === 'number') {
                    // --- 1. ---
                    const json: Record<string, kebab.Json> = { 'result': rtn[0] };
                    if (rtn[1] !== undefined) {
                        if (typeof rtn[1] === 'object') {
                            // --- [0, ...{'xx': 'xx'}] ---
                            for (let i = 1; i < rtn.length; ++i) {
                                Object.assign(json, rtn[i]);
                            }
                        }
                        else {
                            // --- [0, 'xxx'], [0, 'xxx', ...{'xx': 'xx'}] ---
                            json['msg'] = rtn[1];
                            for (let i = 2; i < rtn.length; ++i) {
                                Object.assign(json, rtn[i]);
                            }
                        }
                    }
                    const writeData = lText.stringifyJson(json);
                    /** --- 当前的压缩对象 --- */
                    let compress: lZlib.ICompress | null = null;
                    if (!data.res.headersSent) {
                        data.res.setHeader('content-type', 'application/json; charset=utf-8');
                        if (Buffer.byteLength(writeData) >= 1024) {
                            compress = lZlib.createCompress(data.req.headers['accept-encoding'] ?? '');
                            if (compress) {
                                data.res.setHeader('content-encoding', compress.type);
                            }
                        }
                        lCore.writeHead(data.res, httpCode);
                    }
                    if (!data.res.writableEnded) {
                        if (compress || bytesPerSecond) {
                            pipeResponse([writeData], data.res, {
                                'compress': compress?.compress,
                                'bytesPerSecond': bytesPerSecond,
                            });
                        }
                        else {
                            data.res.end(writeData);
                        }
                    }
                }
                else {
                    // --- 2. 字符串与 Readable 的组合 ---
                    /** --- 当前的压缩对象 --- */
                    let compress: lZlib.ICompress | null = null;
                    if (!data.res.headersSent) {
                        if (!data.res.getHeader('content-type')) {
                            data.res.setHeader('content-type', 'text/html; charset=utf-8');
                        }
                        compress = lZlib.createCompress(data.req.headers['accept-encoding'] ?? '');
                        if (compress) {
                            data.res.setHeader('content-encoding', compress.type);
                        }
                        lCore.writeHead(data.res, httpCode);
                    }
                    if (!data.res.writableEnded) {
                        const parts = rtn.flatMap((item) => {
                            if (item instanceof stream.Readable || typeof item === 'string' || item instanceof Buffer) {
                                return [item];
                            }
                            if (item instanceof lNetResponse.Response || item instanceof lUndiciResponse.Response) {
                                const itemStream = item.getStream();
                                return itemStream ? [itemStream] : [];
                            }
                            return [];
                        });
                        await new Promise<void>((resolve) => {
                            pipeResponse(parts, data.res!, {
                                'compress': compress?.compress,
                                'bytesPerSecond': bytesPerSecond,
                                'onInputDone': resolve,
                            });
                        });
                    }
                }
            }
        }
        else {
            // --- 直接是个 json 对象 ---
            const writeData = lText.stringifyJson(rtn);
            /** --- 当前的压缩对象 --- */
            let compress: lZlib.ICompress | null = null;
            if (!data.res.headersSent) {
                data.res.setHeader('content-type', 'application/json; charset=utf-8');
                if (Buffer.byteLength(writeData) >= 1024) {
                    compress = lZlib.createCompress(data.req.headers['accept-encoding'] ?? '');
                    if (compress) {
                        data.res.setHeader('content-encoding', compress.type);
                    }
                }
                lCore.writeHead(data.res, httpCode);
            }
            if (!data.res.writableEnded) {
                if (compress || bytesPerSecond) {
                    pipeResponse([writeData], data.res, {
                        'compress': compress?.compress,
                        'bytesPerSecond': bytesPerSecond,
                    });
                }
                else {
                    data.res.end(writeData);
                }
            }
        }
    }
    else {
        // --- 异常 ---
        if (!data.res.headersSent) {
            lCore.writeHead(data.res, 500);
        }
        if (!data.res.writableEnded) {
            data.res.end('<h1>500 Internal server error</h1>');
        }
    }
    await waitCtr(cctr ?? middle);
    return true;
}

/**
 * --- 获取控制器 left 和 action ---
 * @param path 相对路径
 */
function getPathLeftRight(path: string): string[] {
    const pathLio = path.lastIndexOf('/');
    if (pathLio === -1) {
        return [path, 'index'];
    }
    const right = path.slice(pathLio + 1);
    return [path.slice(0, pathLio), right === '' ? 'index' : right];
}

/**
 * --- 根据 path 获取 ws 的控制器类名 ---
 * @param path 路径
 */
function getWsCtrName(path: string): string {
    const pathLio = path.lastIndexOf('/');
    if (pathLio === -1) {
        return path.toLowerCase();
    }
    return path.slice(pathLio + 1).toLowerCase();
}

/**
 * --- 删除本次请求所有已上传的临时文件 ---
 * @param cctr Ctr 对象 或 files
 */
export async function unlinkUploadFiles(
    cctr: sCtr.Ctr | Record<string, kebab.IPostFile | kebab.IPostFile[]>
): Promise<void> {
    const cfiles = cctr instanceof sCtr.Ctr ? cctr.getPrototype('_files') : cctr;
    for (const name of Object.keys(cfiles)) {
        let files = cfiles[name];
        if (!Array.isArray(files)) {
            files = [files];
        }
        for (const file of files) {
            await lFs.unlink(file.path);
        }
    }
}

/**
 * --- 等待异步任务结束，并删除临时文件，如果结束后还有事务没关闭，则会在本函数中打印控制台并且写入 log 文件 ---
 * --- 此时其实已经给客户端返回了，此处等待不消耗客户端的等待时间 ---
 * @param cctr 要等待的控制器 ---
 */
export async function waitCtr(cctr: sCtr.Ctr): Promise<void> {
    // --- 先判断异步任务是否结束 ---
    const waitInfo = cctr.getPrototype('_waitInfo');
    if (waitInfo.asyncTask.count) {
        await waitInfo.asyncTask.callback();
    }
    // --- 判断事务 ---
    if (waitInfo.transaction) {
        // --- 有事务未关闭 ---
        const msg = 'transaction(' + waitInfo.transaction + ') not be closed';
        lCore.display('[ERROR][ROUTE][WAITCTR] ' + msg + ': ', cctr.getPrototype('_config').const.path);
        lCore.log(cctr, msg, '-error');
    }
    // --- 彻底结束，删除文件 ---
    await unlinkUploadFiles(cctr);
}

/**
 * --- 获取 post 对象（通常已自动获取），如果是文件上传（formdata）的情况则不获取 ---
 * @param req 请求对象
 * @returns 解析后的 POST 数据，请求传输中断时返回 false
 */
export function getPost(
    req: http2.Http2ServerRequest | http.IncomingMessage
): Promise<{
    'input': string;
    'raw': Record<string, any>;
    'post': Record<string, any>;
} | false> {
    return new Promise(function(resolve) {
        const ct = req.headers['content-type'] ?? '';
        if (ct.includes('form-data')) {
            resolve({
                'input': '',
                'raw': {},
                'post': {},
            });
            return;
        }
        // --- json 或普通 post ---
        /** --- POST body 最大允许 50 MB，防止攻击者发送超大请求体耗尽内存 --- */
        const maxPostSize = 50 * 1024 * 1024;
        let buffer: Buffer = Buffer.from('');
        let overflow = false;
        let finished = false;
        let onData: (chunk: Buffer) => void;
        let onEnd: () => void;
        let onError: () => void;
        let onAborted: () => void;
        let onClose: () => void;
        const cleanup = (): void => {
            req.off('data', onData);
            req.off('end', onEnd);
            req.off('error', onError);
            req.off('aborted', onAborted);
            req.off('close', onClose);
        };
        const finish = (result: {
            'input': string;
            'raw': Record<string, any>;
            'post': Record<string, any>;
        } | false): void => {
            if (finished) {
                return;
            }
            finished = true;
            cleanup();
            resolve(result);
        };
        onData = (chunk: Buffer): void => {
            if (overflow) {
                return;
            }
            if (buffer.length + chunk.length > maxPostSize) {
                overflow = true;
                buffer = Buffer.from('');
                return;
            }
            buffer = Buffer.concat([buffer, chunk], buffer.length + chunk.length);
        };
        onEnd = (): void => {
            if (overflow) {
                finish({
                    'input': '',
                    'raw': {},
                    'post': {},
                });
                return;
            }
            const s = buffer.toString();
            if (!s) {
                finish({
                    'input': '',
                    'raw': {},
                    'post': {},
                });
                return;
            }
            // --- 判断 json 还是普通 ---
            if (ct.includes('json')) {
                try {
                    const raw = lText.parseJson<any>(s);
                    finish({
                        'input': s,
                        'raw': raw,
                        'post': lText.trimJson(raw),
                    });
                }
                catch {
                    finish({
                        'input': '',
                        'raw': {},
                        'post': {},
                    });
                }
                return;
            }
            const raw = lText.queryParse(s);
            finish({
                'input': s,
                'raw': raw,
                'post': lText.trimJson(raw),
            });
        };
        onError = (): void => {
            finish(false);
        };
        onAborted = (): void => {
            finish(false);
        };
        onClose = (): void => {
            finish(false);
        };
        req.on('data', onData);
        req.on('end', onEnd);
        req.on('error', onError);
        req.on('aborted', onAborted);
        req.on('close', onClose);
    });
}

/** --- 解析上传数据时的失败原因，只提供错误码和限制值，不带临时路径或异常对象 --- */
export interface IFormDataError {
    'code': 'INVALID_BOUNDARY' | 'FILE_TOO_LARGE' | 'TOTAL_TOO_LARGE' | 'FIELD_TOO_LARGE' |
        'HEADER_TOO_LARGE' | 'TOO_MANY_PARTS' | 'FILE_TYPE' | 'TIMEOUT' | 'TEMP_FILE_ERROR' |
        'REQUEST_ERROR' | 'REQUEST_ABORTED';
    /** --- 超出的限制值：大小用字节，超时用毫秒，字段和文件数量用个 --- */
    'limit'?: number;
}

/** --- multipart 文件处理及失败通知 --- */
export interface IFormDataEvents {
    /** --- 文件开始上传时触发，返回 true 则跳过该文件的保存 --- */
    'onfilestart'?: (name: string) => boolean | undefined;
    /** --- 文件上传时触发，仅 start 返回 true 时触发 --- */
    'onfiledata'?: (chunk: Buffer) => void;
    /** --- 文件上传结束时触发，仅 start 返回 true 时触发 --- */
    'onfileend'?: () => void;
    /** --- 首次失败时调用一次，getFormData 返回 false；若连接已断开，可能无法回复客户端 --- */
    'onerror'?: (error: IFormDataError) => void;
}

/** --- multipart 上传限制 --- */
export interface IFormDataLimits {
    /** --- 单个文件最大字节数 --- */
    'maxFileSize'?: number;
    /** --- 允许的文件扩展名（不带点号或含点号均可，忽略大小写），如 ['jpg', 'png', 'pdf'] --- */
    'allowedExts'?: string[];
    /** --- 单个字段（非文件）最大字节数，默认 1 MB --- */
    'maxFieldSize'?: number;
    /** --- 整体请求最大字节数，不设置或设为 0 则不限制 --- */
    'maxTotalSize'?: number;
    /** --- 每个字段或文件的 multipart 头部最多多少字节，默认 16 KB --- */
    'maxHeaderSize'?: number;
    /** --- multipart 字段与文件总数量，默认 1000 --- */
    'maxParts'?: number;
    /** --- 整体请求超时时间（毫秒），默认 5 分钟，设为 0 禁用超时 --- */
    'timeout'?: number;
}

/**
 * --- 获取 formdata 的 post ---
 * @param req 请求头
 * @param events 文件处理情况
 * @param limits 文件上传限制
 * @returns 字段和临时文件；失败返回 false，并通过 events.onerror 通知首次失败原因
 */
export function getFormData(
    req: http2.Http2ServerRequest | http.IncomingMessage,
    events: IFormDataEvents = {},
    limits: IFormDataLimits = {}
): Promise<{
    'post': Record<string, kebab.Json>;
    'files': Record<string, kebab.IPostFile | kebab.IPostFile[]>;
} | false> {
    return new Promise(resolve => {
        if (req.readableEnded) {
            resolve({ 'post': {}, 'files': {} });
            return;
        }
        const ct = req.headers['content-type'] ?? '';
        if (!ct) {
            resolve({ 'post': {}, 'files': {} });
            return;
        }
        /** --- 获取 boundary，兼容带引号及后续参数的标准写法 --- */
        const boundaryMatch = /(?:^|;)\s*boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(ct);
        if (!boundaryMatch) {
            resolve({ 'post': {}, 'files': {} });
            return;
        }
        /** --- 最终返回 --- */
        const rtn: {
            'post': Record<string, kebab.Json>;
            'files': Record<string, kebab.IPostFile | kebab.IPostFile[]>;
        } = {
            'post': {},
            'files': {}
        };
        /** --- 获取的 boundary 文本 --- */
        const boundary = boundaryMatch[1] ?? boundaryMatch[2];
        if (!boundary || (boundary.length > 200) || /[\r\n]/.test(boundary)) {
            events.onerror?.({ 'code': 'INVALID_BOUNDARY' });
            resolve(false);
            return;
        }

        // --- 上传一直没结束时，按超时时间返回失败，避免一直等下去 ---

        /** --- 超时定时器 --- */
        let timer: NodeJS.Timeout | undefined;
        /** --- 是否已经结束（防止重复 resolve） --- */
        let finished: boolean = false;
        /** --- 清理定时器 --- */
        function clearTimer(): void {
            if (timer) {
                clearTimeout(timer);
                timer = undefined;
            }
        }

        // --- 下面的变量记录上传进度，每次收到数据时继续使用 ---

        /** --- 当前临时读入的还未处理的 buffer --- */
        let buffer: Buffer = Buffer.from('');
        /** --- 状态机 --- */
        enum EState {
            /** --- 判断头部是什么 --- */
            'WAIT',
            /** --- 当前是文件 --- */
            'FILE',
            /** --- 当前是 post 数据 --- */
            'POST'
        }
        /** --- 当前所处状态 --- */
        let state: EState = EState.WAIT;

        /** --- 当前处理中的 post 的 name --- */
        let name: string = '';

        /** --- 当前处理中的 file 的 name --- */
        let fileName: string = '';
        /** --- 当前处理中的临时文件名 --- */
        let ftmpName: string = '';
        /** --- 当前正在写入的临时文件流 --- */
        let ftmpStream: fs.WriteStream;
        /** --- 当前临时文件已写入的字节数 --- */
        let ftmpSize: number = 0;
        /** --- 当前正在写入的文件数量 --- */
        let writeFileLength: number = 0;
        /** --- 当前读取是否已经完全结束 --- */
        let readEnd: boolean = false;
        /** --- 本次上传是否已经失败，失败后返回 false --- */
        let rejected: boolean = false;

        // --- 拒绝本次上传，继续消费请求流以便正常返回错误响应 ---
        function reject(error: IFormDataError): void {
            if (rejected) {
                return;
            }
            rejected = true;
            events.onerror?.(error);
            if (error.code !== 'REQUEST_ABORTED') {
                lCore.log({}, `[ROUTE][GETFORMDATA] rejected: ${error.code}, limit: ${error.limit ?? '-'}`, '-error');
            }
            req.resume();
        }
        /** --- 已接收的请求体字节数 --- */
        let totalSize: number = 0;
        /** --- 已解析的字段与文件数量 --- */
        let partCount: number = 0;
        /** --- 临时文件对应的写入流，删除文件前先关闭 --- */
        const fileStreams = new Map<string, fs.WriteStream>();
        /** --- 已安排删除的文件，避免给同一个文件重复添加 close 回调 --- */
        const discardedFiles = new Set<string>();

        // --- 等文件流关闭后再删除临时文件 ---
        function discardFile(filePath: string): void {
            if (discardedFiles.has(filePath)) {
                return;
            }
            discardedFiles.add(filePath);
            const fileStream = fileStreams.get(filePath);
            if (fileStream && !fileStream.closed) {
                fileStream.once('close', () => {
                    lFs.unlink(filePath).catch(() => {});
                });
                fileStream.destroy();
            }
            else {
                lFs.unlink(filePath).catch(() => {});
            }
        }

        /** --- 清理 rtn.files 中所有已写入的临时文件 --- */
        function cleanupFiles(): void {
            for (const key in rtn.files) {
                let files = rtn.files[key];
                if (!Array.isArray(files)) {
                    files = [files];
                }
                for (const file of files) {
                    discardFile(file.path);
                }
            }
        }

        /** --- 清理仍在写入、尚未加入 rtn.files 的临时文件 --- */
        function cleanupActiveFile(): void {
            if ((state !== EState.FILE) || !ftmpName) {
                return;
            }
            discardFile(kebab.FTMP_CWD + ftmpName);
            ftmpName = '';
            --writeFileLength;
        }

        // --- 上面的变量准备好后再启动定时器，超时回调会用到它们 ---
        const timeoutMs = limits.timeout ?? 300_000;
        if (timeoutMs > 0) {
            timer = setTimeout(() => {
                if (finished) {
                    return;
                }
                finished = true;
                reject({ 'code': 'TIMEOUT', 'limit': timeoutMs });
                cleanupActiveFile();
                lCore.debug('[ROUTE][GETFORMDATA] formdata request timeout');
                cleanupFiles();
                resolve(false);
            }, timeoutMs);
        }

        /** --- 文件太大时，停止保存、删除临时文件，并将本次上传标为失败 --- */
        function rejectFile(): void {
            reject({ 'code': 'FILE_TOO_LARGE', 'limit': limits.maxFileSize });
            cleanupActiveFile();
        }

        /** --- 最终输出 --- */
        function finalize(): void {
            if (finished) {
                return;
            }
            finished = true;
            clearTimer();
            if (rejected) {
                cleanupFiles();
                resolve(false);
            }
            else {
                resolve(rtn);
            }
        }

        // --- 开始读取 ---
        req.on('data', function(chunk: Buffer) {
            if (finished || rejected) {
                return;
            }
            totalSize += chunk.length;
            if ((limits.maxTotalSize !== undefined) && (limits.maxTotalSize > 0) && (totalSize > limits.maxTotalSize)) {
                reject({ 'code': 'TOTAL_TOO_LARGE', 'limit': limits.maxTotalSize });
                cleanupActiveFile();
                buffer = Buffer.from('');
                return;
            }
            buffer = Buffer.concat([buffer, chunk], buffer.length + chunk.length);
            while (true) {
                switch (state) {
                    case EState.WAIT: {
                        /** --- 中断符位置 --- */
                        const maxHeader = limits.maxHeaderSize ?? 16 * 1024;
                        const io = buffer.indexOf('\r\n\r\n');
                        if (io === -1) {
                            if (buffer.length > maxHeader) {
                                reject({ 'code': 'HEADER_TOO_LARGE', 'limit': maxHeader });
                                buffer = Buffer.from('');
                            }
                            return;
                        }
                        if (io > maxHeader) {
                            reject({ 'code': 'HEADER_TOO_LARGE', 'limit': maxHeader });
                            buffer = Buffer.from('');
                            return;
                        }
                        // --- 头部已经读取完毕 ---
                        ++partCount;
                        if (partCount > (limits.maxParts ?? 1000)) {
                            reject({ 'code': 'TOO_MANY_PARTS', 'limit': limits.maxParts ?? 1000 });
                            buffer = Buffer.from('');
                            return;
                        }
                        const head: string = buffer.subarray(0, io).toString();
                        // --- 除头部外剩下的 buffer ---
                        buffer = buffer.subarray(io + 4);
                        // --- 获取 name ---
                        let match = /name="(.+?)"/.exec(head);
                        name = match ? match[1] : '';
                        // --- 判断是 post 还是文件 ---
                        match = /filename="(.+?)"/.exec(head);
                        if (!match) {
                            // --- 普通 post ---
                            state = EState.POST;
                        }
                        else {
                            // --- 文件 ---
                            ++writeFileLength;
                            state = EState.FILE;
                            fileName = match[1];
                            // --- 已被拒绝则不创建文件流，仅丢弃数据 ---
                            if (rejected) {
                                ftmpName = '';
                                break;
                            }
                            // --- 拒绝含空字符的畸形文件名 ---
                            if (fileName.includes('\0')) {
                                reject({ 'code': 'FILE_TYPE' });
                                ftmpName = '';
                                break;
                            }
                            // --- 检查文件扩展名限制（兼容是否带点号并忽略大小写） ---
                            if (limits.allowedExts?.length) {
                                const extIo = fileName.lastIndexOf('.');
                                const ext = extIo !== -1 ? fileName.slice(extIo + 1).toLowerCase() : '';
                                const allowed = ext.length > 0 && limits.allowedExts.some(item => {
                                    const normalized = item.trim().toLowerCase().replace(/^\.+/, '');
                                    return normalized.length > 0 && normalized === ext;
                                });
                                if (!allowed) {
                                    // --- 扩展名不允许，拒绝整体上传 ---
                                    reject({ 'code': 'FILE_TYPE' });
                                    ftmpName = '';
                                    break;
                                }
                            }
                            ftmpSize = 0;
                            const fr = events.onfilestart?.(name);
                            if (fr !== true) {
                                // --- 创建文件流 ---
                                const date = new Date();
                                ftmpName = date.getUTCFullYear().toString() +
                                    (date.getUTCMonth() + 1).toString().padStart(2, '0') +
                                    date.getUTCDate().toString().padStart(2, '0') +
                                    date.getUTCHours().toString().padStart(2, '0') +
                                    date.getUTCMinutes().toString().padStart(2, '0') + '_' + lCore.random() + '.ftmp';
                                const activeName = ftmpName;
                                const activePath = kebab.FTMP_CWD + activeName;
                                const activeStream = lFs.createWriteStream(activePath);
                                fileStreams.set(activePath, activeStream);
                                activeStream.once('close', () => {
                                    fileStreams.delete(activePath);
                                });
                                ftmpStream = activeStream;
                                activeStream.on('error', (error) => {
                                    // --- 失败或结束后忽略后续 error，避免重复报错和重复减 writeFileLength ---
                                    if (rejected || finished) {
                                        return;
                                    }
                                    reject({ 'code': 'TEMP_FILE_ERROR' });
                                    discardFile(activePath);
                                    if (ftmpStream === activeStream) {
                                        ftmpName = '';
                                    }
                                    --writeFileLength;
                                    lCore.log({}, `[ROUTE][GETFORMDATA] temporary file error: ${error.message}`, '-error');
                                    if (readEnd) {
                                        finalize();
                                    }
                                });
                            }
                            else {
                                ftmpName = '';
                            }
                        }
                        break;
                    }
                    case EState.POST: {
                        // --- POST 模式 ---
                        const maxField = limits.maxFieldSize ?? 1_048_576;
                        const io = buffer.indexOf('\r\n--' + boundary);
                        if (io === -1) {
                            // --- 检查字段大小限制，防止畸形数据导致 buffer 无限增长 ---
                            if (buffer.length > maxField + boundary.length + 4) {
                                reject({ 'code': 'FIELD_TOO_LARGE', 'limit': maxField });
                                buffer = Buffer.from('');
                                return;
                            }
                            return;
                        }
                        if (io > maxField) {
                            reject({ 'code': 'FIELD_TOO_LARGE', 'limit': maxField });
                            buffer = Buffer.from('');
                            return;
                        }
                        // --- 找到结束标语，写入 POST ---
                        const val = buffer.subarray(0, io).toString();
                        if (Object.hasOwn(rtn.post, name)) {
                            if (Array.isArray(rtn.post[name])) {
                                (rtn.post[name] as string[]).push(val);
                            }
                            else {
                                rtn.post[name] = [rtn.post[name] as string, val];
                            }
                        }
                        else {
                            setInputValue(rtn.post, name, val);
                        }
                        // --- 重置状态机 ---
                        state = EState.WAIT;
                        buffer = buffer.subarray(io + 4 + boundary.length);
                        break;
                    }
                    case EState.FILE: {
                        // --- FILE 模式 ---
                        const io = buffer.indexOf('\r\n--' + boundary);
                        if (io === -1) {
                            // --- 没找到结束标语，将预留 boundary 长度之前的写入到文件 ---
                            const writeBuffer = buffer.subarray(0, -boundary.length - 4);
                            if (ftmpName) {
                                if (writeBuffer.length > 0) {
                                    // --- 检查文件大小限制 ---
                                    if (
                                        limits.maxFileSize &&
                                        (ftmpSize + Buffer.byteLength(writeBuffer) > limits.maxFileSize)
                                    ) {
                                        rejectFile();
                                    }
                                    else {
                                        if (!ftmpStream.write(writeBuffer)) {
                                            req.pause();
                                            ftmpStream.once('drain', () => { req.resume(); });
                                        }
                                        ftmpSize += Buffer.byteLength(writeBuffer);
                                    }
                                }
                            }
                            else {
                                // --- 跳过该文件 ---
                                if (writeBuffer.length > 0) {
                                    events.onfiledata?.(writeBuffer);
                                }
                            }
                            buffer = buffer.subarray(-boundary.length - 4);
                            return;
                        }
                        // --- 找到结束标语，结束标语之前的写入文件，之后的重新放回 buffer ---
                        const writeBuffer = buffer.subarray(0, io);
                        if (ftmpName) {
                            // --- 检查文件大小限制（最后一个分片） ---
                            if (
                                limits.maxFileSize &&
                                (ftmpSize + Buffer.byteLength(writeBuffer) > limits.maxFileSize)
                            ) {
                                rejectFile();
                            }
                            else {
                                ftmpStream.write(writeBuffer);
                                ftmpSize += Buffer.byteLength(writeBuffer);
                                ftmpStream.end((error?: Error | null) => {
                                    // --- 写入报错时交给 error 回调处理，不把这个文件算作已保存 ---
                                    if (error) {
                                        return;
                                    }
                                    --writeFileLength;
                                    if (!readEnd) {
                                        // --- request 没读完，不管 ---
                                        return;
                                    }
                                    if (writeFileLength) {
                                        // --- req 读完了但文件还没写完，不管 ---
                                        return;
                                    }
                                    // --- 文件也写完了 ---
                                    finalize();
                                });
                                // --- POST 部分 ---
                                let fname = fileName.replace(/\\/g, '/');
                                const nlio = fname.lastIndexOf('/');
                                if (nlio !== -1) {
                                    fname = fname.slice(nlio + 1);
                                }
                                const val: kebab.IPostFile = {
                                    'name': fname,
                                    'origin': fileName,
                                    'size': ftmpSize,
                                    'path': kebab.FTMP_CWD + ftmpName
                                };
                                if (Object.hasOwn(rtn.files, name)) {
                                    if (Array.isArray(rtn.files[name])) {
                                        (rtn.files[name] as kebab.IPostFile[]).push(val);
                                    }
                                    else {
                                        rtn.files[name] = [rtn.files[name] as kebab.IPostFile, val];
                                    }
                                }
                                else {
                                    setInputValue(rtn.files, name, val);
                                }
                            }
                        }
                        else {
                            // --- 跳过该文件 ---
                            events.onfileend?.();
                        }
                        // --- 重置状态机 ---
                        state = EState.WAIT;
                        buffer = buffer.subarray(io + 4 + boundary.length);
                        break;
                    }
                }
                // --- 被拒绝则丢弃剩余数据，等待 'end' 事件后 resolve ---
                if (rejected) {
                    return;
                }
            }
        });
        req.on('error', function(e) {
            if (finished) {
                return;
            }
            finished = true;
            reject({ 'code': 'REQUEST_ERROR' });
            clearTimer();
            cleanupActiveFile();
            lCore.debug('[ROUTE][GETFORMDATA] request error before getFormData: ' + e.message);
            lCore.log({}, '[ROUTE][GETFORMDATA] request error before getFormData: ' + lText.stringifyError(e), '-error');
            cleanupFiles();
            resolve(false);
        });
        // --- 监听连接关闭（HTTP/2 RST_STREAM、代理断连、或用户主动中断上传等场景） ---
        req.on('close', function() {
            if (finished) {
                return;
            }
            // --- 若数据未读完且连接已关闭，视为传输中断（多数是用户主动取消，无需记录错误） ---
            if (!readEnd) {
                finished = true;
                reject({ 'code': 'REQUEST_ABORTED' });
                clearTimer();
                cleanupActiveFile();
                lCore.debug('[ROUTE][GETFORMDATA] connection closed before formdata complete');
                cleanupFiles();
                resolve(false);
            }
        });
        req.on('end', function() {
            readEnd = true;
            clearTimer();
            // --- 被拒绝则清理文件并 resolve(false) ---
            if (rejected) {
                finalize();
                return;
            }
            // --- 未收到结束 boundary 即结束流，视为截断上传，清理临时文件并拒绝 ---
            if (state !== EState.WAIT) {
                reject({ 'code': 'REQUEST_ABORTED' });
                cleanupActiveFile();
                finalize();
                return;
            }
            if (writeFileLength) {
                // --- 文件没写完 ---
                return;
            }
            // --- 文件写完了 ----
            finalize();
        });
    });
}
