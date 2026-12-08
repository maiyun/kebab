/**
 * Project: Kebab, User: JianSuoQiYue
 * Date: 2019-5-3 23:54
 * Last: 2020-3-31 15:01:07, 2020-4-9 22:28:50, 2022-07-22 14:19:46, 2022-9-29 22:11:07, 2023-5-1 18:26:57, 2024-1-12 13:32:00, 2024-3-4 16:49:19, 2026-3-8 16:21:40, 2026-8-22
 */
// --- 系统 ---
import * as http2 from 'http2';
import * as tls from 'tls';
import * as net from 'net';
import * as http from 'http';
import * as crypto from 'crypto';
// --- 库和定义 ---
import * as lFs from '#kebab/lib/fs.js';
import * as lCore from '#kebab/lib/core.js';
import * as lText from '#kebab/lib/text.js';
import * as sMonitor from '#kebab/sys/monitor.js';
import * as sCtr from '#kebab/sys/ctr.js';
import * as kebab from '#kebab/index.js';
// --- 初始化 ---
import * as sRoute from '#kebab/sys/route.js';
import { createPathGuard } from '#kebab/sys/child/example.js';

/**
 * --- 判断现有路径是否属于内置示例，符号链接按实际目标检查 ---
 * @param candidate 已存在的目录或符号链接路径
 * @returns 属于示例或无法确认目标时返回 true，由入口拒绝访问
 */
const isExamplePath = createPathGuard(kebab.ROOT_PATH + 'www/example/');

/**
 * --- 拒绝生产环境中的示例 HTTP 请求 ---
 * @param res 响应对象
 * @returns 无返回值
 */
function rejectExample(res: http2.Http2ServerResponse | http.ServerResponse): void {
    lCore.writeHead(res, 403);
    res.end('403 Forbidden');
}

/** --- 10 秒往主线程发送一次心跳的 Timer --- */
const hbTimer = setInterval(function() {
    if (!process.connected || !process.send) {
        return;
    }
    process.send({
        'action': 'hbtime',
        'pid': process.pid,
    });
}, 10_000);

/**
 * --- 证书持久化 Map，key 为 keyPath|certPath ---
 * --- 防止 reload 时证书文件处于更新空隙期（旧文件已删、新文件未写入）导致证书丢失 ---
 */
const certList: Map<string, {
    'sc': tls.SecureContext;
    'cert': crypto.X509Certificate;
}> = new Map();

/** --- servername → certList mapKey 索引缓存 --- */
const certHostIndex = new Map<string, string>();

/** --- 最后一次加载证书到内存的时间 --- */
let certLastLoad: number = 0;

/** --- 当前的虚拟主机配置列表 - 读取于 conf/vhost/*.json --- */
let vhosts: kebab.IVhost[] = [];

/** --- http 服务器 --- */
let httpServer: http.Server | undefined;

/** --- http2 服务器 --- */
let http2Server: http2.Http2SecureServer | undefined;

/** --- 当前使用中的连接 --- */
const linkCount: Record<string, number> = {};

/** --- 是否正在停止，停止时对 HTTP/1.1 响应追加 Connection: close，避免请求完成后连接回到保活池 --- */
let stopping = false;

/** --- 当前缓动停止任务，避免重复 IPC 消息触发停止流程 --- */
let stopPromise: Promise<void> | null = null;

/** --- 缓动停止是否必须一直等到现有连接全部结束 --- */
let stopWaitForever = false;

/** --- 当前活跃的 HTTP/2 会话集合，用于 graceful shutdown 时发送 GOAWAY 帧 --- */
const http2Sessions = new Set<http2.Http2Session>();

/**
 * --- 包装请求处理函数，统一管理 linkCount 计数和错误处理 ---
 * @param key 连接标识
 * @param handler 实际处理函数
 * @param errorPrefix 错误日志前缀
 * @param method 请求方法
 */
function wrapWithLinkCount(
    key: string,
    handler: () => Promise<void>,
    errorPrefix: string,
    method: string = 'GET'
): void {
    const queryIndex = key.search(/[?#]/u);
    /** --- 查询参数可能含敏感信息，请求计数与诊断仅保留路径 --- */
    const requestKey = queryIndex === -1 ? key : key.slice(0, queryIndex);
    linkCount[requestKey] = (linkCount[requestKey] ?? 0) + 1;
    const trackId = sMonitor.track(requestKey, method);
    Promise.resolve().then(handler).catch((e: unknown) => {
        lCore.log({}, `${errorPrefix} ${lText.stringifyError(e)}`, '-error');
    }).finally(() => {
        sMonitor.untrack(trackId);
        --linkCount[requestKey];
        if (!linkCount[requestKey]) {
            delete linkCount[requestKey];
        }
    });
}

/**
 * --- 最终调用执行的函数块，创建 http 服务器等 ---
 */
async function run(): Promise<void> {
    // --- 加载 全局、vhosts、sni 证书 ---
    await reload();

    // --- 启动随带的 ind，如果独立运行 ind 则用 --ind 命令启动 ---
    for (const ind of lCore.globalConfig.ind) {
        if (!await lFs.isFile(kebab.IND_CWD + ind + '/index.js')) {
            lCore.display('CHILD IND ERROR', 'IND FILE "' + ind + '" NOT FOUND.');
            continue;
        }
        // --- 载入独立文件入口 ---
        import((!kebab.IND_CWD.startsWith('/') ? '/' : '') + kebab.IND_CWD + ind + '/index.js').catch((e) => {
            lCore.display('CHILD IND ERROR', ind, e);
        });
    }

    // --- 创建服务器并启动（支持 http2/https/http/websocket） ---
    http2Server = http2.createSecureServer({
        // eslint-disable-next-line @typescript-eslint/naming-convention
        'SNICallback': (servername, cb) => {
            // --- 每 24 小时自动重新加载一次证书，确保证书更新后能被及时加载到内存中 ---
            if (Date.now() - certLastLoad > 60_000 * 60 * 24) {
                // --- 不能用异步，不要干扰 SNI 进程 ---
                reloadCert().catch(e => {
                    lCore.display('[CHILD][run] reloadCert error', e);
                });
            }
            const cachedKey = certHostIndex.get(servername);
            if (cachedKey !== undefined) {
                cb(null, certList.get(cachedKey)!.sc);
                return;
            }
            // --- 查找 servername ---
            for (const [mapKey, item] of certList) {
                if (!item.cert.checkHost(servername)) {
                    continue;
                }
                // --- 找到 ---
                cb(null, item.sc);
                certHostIndex.set(servername, mapKey);
                return;
            }
            lCore.display(`[CHILD][SNICallback] CERT NOT FOUND for servername: ${servername}`);
            const err = new Error('CERT NOT FOUND');
            cb(err);
        },
        'ciphers': 'ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305:ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:DHE-RSA-AES128-GCM-SHA256:DHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-AES128-SHA256:ECDHE-RSA-AES128-SHA256:ECDHE-ECDSA-AES128-SHA:ECDHE-RSA-AES256-SHA384:ECDHE-RSA-AES128-SHA:ECDHE-ECDSA-AES256-SHA384:ECDHE-ECDSA-AES256-SHA:ECDHE-RSA-AES256-SHA:DHE-RSA-AES128-SHA256:DHE-RSA-AES128-SHA:DHE-RSA-AES256-SHA256:DHE-RSA-AES256-SHA:ECDHE-ECDSA-DES-CBC3-SHA:ECDHE-RSA-DES-CBC3-SHA:EDH-RSA-DES-CBC3-SHA:AES128-GCM-SHA256:AES256-GCM-SHA384:AES128-SHA256:AES256-SHA256:AES128-SHA:AES256-SHA:DES-CBC3-SHA:!DSS',
        'allowHTTP1': true,
        // --- 防止 CDN 回源时 HTTP/2 流异常导致 RST_STREAM ---
        'maxSessionMemory': 32,
        'settings': {
            'maxConcurrentStreams': 128,
        }
    }, function(req: http2.Http2ServerRequest, res: http2.Http2ServerResponse): void {
        const host = (req.headers[':authority'] ?? req.headers['host'] ?? '');
        if (!host) {
            lCore.writeHead(res, 403);
            // --- 不能用 req.socket.destroy() 可能会导致底层复用（如 CDN） 的连接被直接断开 ---
            res.end('403 Forbidden');
            return;
        }
        wrapWithLinkCount(
            host + req.url,
            () => requestHandler(req, res, true),
            '[CHILD][http2][request]',
            req.method ?? 'GET'
        );
    }).on('tlsClientError', (err, socket) => {
        socket.destroy();
    }).on('upgrade', function(req: http.IncomingMessage, socket: net.Socket, head: Buffer): void {
        const host = (req.headers['host'] ?? '');
        if (!host) {
            socket.destroy();
            return;
        }
        wrapWithLinkCount(
            host + (req.url ?? ''),
            () => upgradeHandler(req, socket, true, head),
            '[CHILD][http2][upgrade]',
            'UPGRADE'
        );
    }).listen(lCore.globalConfig.httpsPort);
    // --- 追踪 HTTP/2 会话，用于 graceful shutdown 时发送 GOAWAY 帧通知 CDN 切换连接 ---
    http2Server.on('session', (session: http2.Http2Session) => {
        http2Sessions.add(session);
        session.on('close', () => { http2Sessions.delete(session); });
        session.on('error', () => { http2Sessions.delete(session); });
    });
    // --- 增大 HTTP/2 超时，防止 CDN 预建连接被 Node.js 过早关闭 ---
    http2Server.setTimeout(120_000);
    httpServer = http.createServer(function(req: http.IncomingMessage, res: http.ServerResponse): void {
        const host = (req.headers['host'] ?? '');
        if (!host) {
            res.setHeader('x-kebab-error', '0');
            lCore.writeHead(res, 403);
            // --- 不能用 req.socket.destroy() 可能会导致底层复用（如 CDN） 的连接被直接断开 ---
            res.end('403 Forbidden');
            return;
        }
        wrapWithLinkCount(
            host + (req.url ?? ''),
            () => requestHandler(req, res, false),
            '[CHILD][http][request]',
            req.method ?? 'GET'
        );
    }).on('clientError', (err: any, socket) => {
        // --- 不能用 socket.destroy() 可能会导致底层复用（如 CDN） 的连接被直接断开 ---
        if (err.code === 'ECONNRESET' || !socket.writable) {
            return;
        }
        socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
    }).on('upgrade', function(req: http.IncomingMessage, socket: net.Socket, head: Buffer): void {
        const host = (req.headers['host'] ?? '');
        if (!host) {
            socket.destroy();
            return;
        }
        wrapWithLinkCount(
            host + (req.url ?? ''),
            () => upgradeHandler(req, socket, false, head),
            '[CHILD][http][upgrade]',
            'UPGRADE'
        );
    }).listen(lCore.globalConfig.httpPort);
    // --- 增大超时，防止 CDN 回源 Keep-Alive 连接被 Node.js 过早关闭导致 net_exception_peer_error ---
    httpServer.headersTimeout = 120_000;
    httpServer.keepAliveTimeout = 65_000;
    // --- 启动性能监控 ---
    sMonitor.start();
}

/**
 * --- http / https / http2 请求的回调函数 ---
 * @param req 请求对象
 * @param res 响应对象
 * @param https 是否是 ssl
 */
async function requestHandler(
    req: http2.Http2ServerRequest | http.IncomingMessage,
    res: http2.Http2ServerResponse | http.ServerResponse,
    https: boolean
): Promise<void> {
    const startTime = process.hrtime.bigint();
    let resEndTime: bigint | null = null;
    let aborted = false;
    let timedOut = false;
    const perf: sRoute.IRequestPerf = {};
    let visitInfo: {
        'req': http2.Http2ServerRequest | http.IncomingMessage;
        'headers': http.IncomingHttpHeaders;
        'hostname': string;
        'urlFull': string;
        'path': string;
    } | null = null;
    if (typeof res.once === 'function') {
        res.once('finish', () => {
            resEndTime ??= process.hrtime.bigint();
        });
        res.once('close', () => {
            if (resEndTime === null) {
                resEndTime = process.hrtime.bigint();
                aborted = !res.writableFinished;
            }
        });
    }
    // --- 打开计时器 ---
    const timer = {
        'timer': {} as NodeJS.Timeout,
        'timeout': 30_000,
        'callback': () => {
            if (!sCtr.isHttpRequestAvailable(req, res)) {
                // --- 用户连接已中断 ---
                return;
            }
            if (res.headersSent) {
                // --- 已经开始输出的，需要用户自行处理 ---
                return;
            }
            timedOut = true;
            const content = '<h1>504 Gateway Timeout</h1>';
            res.setHeader('content-length', Buffer.byteLength(content));
            lCore.writeHead(res, 504);
            res.end(content);
        }
    };
    timer.timer = setTimeout(timer.callback, timer.timeout);
    try {
        res.setHeader('Server', 'Kebab');
        res.setHeader('expires', 'Mon, 26 Jul 1994 05:00:00 GMT');
        res.setHeader('cache-control', 'no-store');
        // --- 停止中：通知 HTTP/1.1 客户端不要复用此连接（HTTP/2 由 GOAWAY 帧处理） ---
        if (stopping && res instanceof http.ServerResponse) {
            res.setHeader('connection', 'close');
        }
        // --- 当前 uri ---
        let host = req.headers[':authority'];
        if (host === undefined || typeof host !== 'string') {
            host = req.headers['host'];
        }
        if (!host || host.length > 255 || /[\\/?#@\s\u0000-\u001f\u007f]/.test(host)) {
            lCore.writeHead(res, 403);
            res.end('403 Forbidden');
            return;
        }
        const rawUrl = req.url ?? '/';
        const safeUrl = rawUrl.startsWith('/') ? rawUrl : '/' + rawUrl;
        const uri = lText.parseUrl(`http${https ? 's' : ''}://${host}${safeUrl}`);
        /** --- 当前的 vhost 配置文件 --- */
        const vhost = await getVhostByHostname(uri.hostname ?? '');
        if (!vhost) {
            res.setHeader('x-kebab-error', '1');
            lCore.writeHead(res, 403);
            // --- 不能用 req.socket.destroy() 可能会导致底层复用（如 CDN） 的连接被直接断开 ---
            res.end('403 Forbidden');
            return;
        }
        // --- 匹配虚拟主机后暂存访问信息，请求结束后统一记录状态码、耗时与慢日志 ---
        visitInfo = {
            'req': req,
            'headers': req.headers,
            'hostname': uri.hostname ?? '',
            'urlFull': `${uri.protocol ?? ''}//${uri.host ?? ''}`,
            'path': uri.path ?? '/',
        };
        // --- 配置来自 JSON，仅布尔值 true 开放内置示例 ---
        const debug: unknown = lCore.globalConfig.debug;
        if (debug !== true && await isExamplePath(vhost.real)) {
            rejectExample(res);
            return;
        }
        /** --- 请求的路径部分，前导带 / 末尾不一定，用户怎么请求就是什么 --- */
        let path = uri.pathname ?? '/';
        if (path !== '/') {
            // --- 去除 ../ ./ 之类的 ---
            path = lText.urlResolve('/', path);
        }
        /** --- [''] / ['', 'abc', 'def'] ---  */
        const pathList = path.split('/');
        /** --- 当前处理的路径，前导不带 / 末尾带 /，例如 abc/ --- */
        let now = '';
        for (let i = 0; i < pathList.length; ++i) {
            const item = pathList[i];
            if (item !== '') {
                // --- 判断 item 是文件还是文件夹 ---
                /** --- 'abc' / 'def.json' ---  */
                let stat = await lFs.stats(vhost.real + now + item);
                if (!stat) {
                    const content = '<h1>404 Not found</h1>';
                    res.setHeader('content-type', 'text/html; charset=utf-8');
                    res.setHeader('content-length', Buffer.byteLength(content));
                    lCore.writeHead(res, 404);
                    res.end(content);
                    return;
                }
                if (
                    debug !== true && (stat.isDirectory() || stat.isSymbolicLink()) &&
                    await isExamplePath(vhost.real + now + item)
                ) {
                    rejectExample(res);
                    return;
                }
                if (stat.isDirectory()) {
                    now += item + '/';
                    // --- 判断是不是动态层 ---
                    stat = await lFs.stats(vhost.real + now + 'kebab.json');
                    if (stat) {
                        const subPath = pathList.slice(i + 1).join('/');
                        // --- 动态层，交给 Route 处理器 ---
                        try {
                            if (await sRoute.run({
                                'req': req,
                                'res': res,
                                'uri': uri,
                                'rootPath': vhost.real + now,
                                'urlBase': '/' + now,
                                'path': subPath,
                                'timer': timer,
                                'perf': perf,
                            })) {
                                return;
                            }
                        }
                        catch (e: unknown) {
                            lCore.log({
                                'path': subPath,
                                'urlFull': (uri.protocol ?? '') + '//' + (uri.host ?? '') + '/' + now,
                                'hostname': uri.hostname ?? '',
                                'req': req,
                                'get': uri.query ? lText.queryParse(uri.query) : {},
                                'headers': {},
                            }, '[CHILD][requestHandler][E0]' + lText.stringifyError(e), '-error');
                            const content = '<h1>500 Server Error</h1>';
                            if (!res.headersSent) {
                                res.setHeader('content-type', 'text/html; charset=utf-8');
                                res.setHeader('content-length', Buffer.byteLength(content));
                                lCore.writeHead(res, 500);
                            }
                            if (!res.writableEnded) {
                                res.end(content);
                            }
                            return;
                        }
                    }
                }
                else if (stat.isFile()) {
                    // --- 普通文件，直接输出并结束（拒绝符号链接与特殊文件） ---
                    perf.staticFile = true;
                    await lFs.readToResponse(vhost.real + now + item, req, res, stat);
                    return;
                }
                else {
                    const content = '<h1>403 Forbidden</h1>';
                    res.setHeader('content-type', 'text/html; charset=utf-8');
                    res.setHeader('content-length', Buffer.byteLength(content));
                    lCore.writeHead(res, 403);
                    res.end(content);
                    return;
                }
            }
            else {
                // --- item 为空，但是 i 不是 0，则是最后一个空，直接 break ---
                if (i > 0) {
                    break;
                }
                // --- 本层是根，判断根是不是动态层 ---
                const stat = await lFs.stats(vhost.real + now + 'kebab.json');
                if (stat) {
                    // --- 动态层，交给 Route 处理器 ---
                    try {
                        if (await sRoute.run({
                            'req': req,
                            'res': res,
                            'uri': uri,
                            'rootPath': vhost.real + now,
                            'urlBase': '/' + now,
                            'path': path.slice(1),
                            'timer': timer,
                            'perf': perf,
                        })) {
                            return;
                        }
                    }
                    catch (e: unknown) {
                        lCore.log({}, '[CHILD][requestHandler][E1]' + lText.stringifyError(e), '-error');
                        const content = '<h1>500 Server Error</h1>';
                        if (!res.headersSent) {
                            res.setHeader('content-type', 'text/html; charset=utf-8');
                            res.setHeader('content-length', Buffer.byteLength(content));
                            lCore.writeHead(res, 500);
                        }
                        if (!res.writableEnded) {
                            res.end(content);
                        }
                        return;
                    }
                }
            }
        }
        // --- 最后一层是目录，且不是动态层，判断有没有主页，有则输出，没有则 403 出错 ---
        const indexFiles: string[] = ['index.html', 'index.htm'];
        for (const indexFile of indexFiles) {
            const stat = await lFs.isFile(vhost.real + now + indexFile);
            if (stat) {
                perf.staticFile = true;
                await lFs.readToResponse(vhost.real + now + indexFile, req, res, stat);
                return;
            }
        }
        const content = '<h1>403 Forbidden</h1>';
        res.setHeader('content-type', 'text/html; charset=utf-8');
        res.setHeader('content-length', Buffer.byteLength(content));
        lCore.writeHead(res, 403);
        res.end(content);
    }
    finally {
        clearTimeout(timer.timer);
        if (visitInfo) {
            const endTime = process.hrtime.bigint();
            const costMs = Math.round(Number((resEndTime ?? endTime) - startTime) / 100_000) / 10;
            const totalMs = Math.round(Number(endTime - startTime) / 100_000) / 10;
            const asyncMs = resEndTime !== null
                ? Math.max(0, Math.round((totalMs - costMs) * 10) / 10)
                : 0;
            const method = req.method ?? 'GET';
            const status = res.statusCode ?? 0;
            const logOpt: lCore.ILogOptions = {
                ...visitInfo,
                'method': method,
                'status': status,
                'costMs': costMs,
                ...(asyncMs > 0 ? { 'asyncMs': asyncMs } : {}),
                ...(aborted ? { 'aborted': true } : {}),
                ...(perf.rproxy ? { 'rproxy': true } : {}),
            };
            lCore.log(logOpt, '', '-visit');
            const globalSlowMs = lCore.globalConfig.slowRequestMs ?? 1_000;
            const slowMs = perf.slowMs ?? globalSlowMs;
            if (!perf.staticFile && ((slowMs > 0 && costMs >= slowMs) || timedOut)) {
                const tags: string[] = [];
                if (asyncMs > 0) {
                    tags.push(`async:${asyncMs}ms`);
                }
                if (perf.rproxy) {
                    tags.push('[rproxy]');
                }
                if (aborted) {
                    tags.push('[aborted]');
                }
                if (timedOut) {
                    tags.push('[timeout]');
                }
                const suffix = tags.length ? ' ' + tags.join(' ') : '';
                const slowMsg = `[SLOW] ${method} ${status} ${costMs}ms (limit:${slowMs}ms)${suffix}`;
                lCore.log(logOpt, slowMsg, '-slow');
            }
        }
    }
}

/**
 * --- WebSocket 响应 handler ---
 * @param req 请求对象
 * @param socket socket 对象
 * @param https 是否是 https
 * @param head head 数据
 */
async function upgradeHandler(
    req: http.IncomingMessage, socket: net.Socket, https: boolean, head: Buffer
): Promise<void> {
    socket.removeAllListeners('error');
    // --- 当前 uri ---
    const host = req.headers['host'] ?? '';
    if (!host || host.length > 255 || /[\\/?#@\s\u0000-\u001f\u007f]/.test(host)) {
        socket.end();
        return;
    }
    const rawUrl = req.url ?? '/';
    const safeUrl = rawUrl.startsWith('/') ? rawUrl : '/' + rawUrl;
    const uri = lText.parseUrl(`ws${https ? 's' : ''}://${host}${safeUrl}`);
    /** --- 当前的 vhost 配置文件 --- */
    const vhost = await getVhostByHostname(uri.hostname ?? '');
    if (!vhost) {
        socket.end();
        return;
    }
    lCore.log({
        'req': req,
        'headers': req.headers,
        'hostname': uri.hostname ?? '',
        'urlFull': `${uri.protocol ?? ''}//${uri.host ?? ''}`,
        'path': uri.path ?? '/',
    }, '', '-visit');
    const debug: unknown = lCore.globalConfig.debug;
    if (debug !== true && await isExamplePath(vhost.real)) {
        socket.end();
        return;
    }
    /** --- 请求的路径部分，前导带 / 末尾不一定，用户怎么请求就是什么 --- */
    let path = uri.pathname ?? '/';
    if (path !== '/') {
        // --- 去除 ../ ./ 之类的 ---
        path = lText.urlResolve('/', path);
    }
    /** --- [''] / ['', 'abc', 'def'] ---  */
    const pathList = path.split('/');
    /** --- 当前处理的路径，前导不带 / 末尾带 /，例如 abc/ --- */
    let now = '';
    for (let i = 0; i < pathList.length; ++i) {
        const item = pathList[i];
        if (item !== '') {
            // --- 判断 item 是文件还是文件夹 ---
            /** --- 'abc' / 'def.json' ---  */
            let stat = await lFs.stats(vhost.real + now + item);
            if (!stat) {
                socket.end();
                return;
            }
            if (
                debug !== true && (stat.isDirectory() || stat.isSymbolicLink()) &&
                await isExamplePath(vhost.real + now + item)
            ) {
                socket.end();
                return;
            }
            if (stat.isDirectory()) {
                now += item + '/';
                // --- 判断是不是动态层 ---
                stat = await lFs.stats(vhost.real + now + 'kebab.json');
                if (stat) {
                    // --- 动态层，交给 Route 处理器 ---
                    if (await sRoute.run({
                        'req': req,
                        'socket': socket,
                        'head': head,
                        'uri': uri,
                        'rootPath': vhost.real + now,
                        'urlBase': '/' + now,
                        'path': pathList.slice(i + 1).join('/'),
                    })) {
                        return;
                    }
                }
            }
            else {
                // --- 文件，报错 ---
                socket.end();
                return;
            }
        }
        else {
            // --- item 为空，但是 i 不是 0，则是最后一个空，直接 break ---
            if (i > 0) {
                break;
            }
            // --- 判断根是不是动态层 ---
            const stat = await lFs.stats(vhost.real + now + 'kebab.json');
            if (stat) {
                // --- 动态层，交给 Route 处理器 ---
                if (await sRoute.run({
                    'req': req,
                    'socket': socket,
                    'head': head,
                    'uri': uri,
                    'rootPath': vhost.real + now,
                    'urlBase': '/' + now,
                    'path': path.slice(1)
                })) {
                    return;
                }
            }
        }
    }
    // --- 最后一层，又不是动态层 ---
    socket.end();
}

/**
 * --- 加载/重载 vhosts 信息、重新加载全局 config、重新加载证书。（清除动态 kebab.json 信息、data 信息、语言包信息） ---
 */
async function reload(): Promise<void> {
    // --- 清除全局 config，并重新加载全局信息 ---
    await lCore.loadEnv(kebab.ROOT_CWD);
    const configContent = await lFs.getContent(kebab.CONF_CWD + 'config.json', 'utf8');
    if (!configContent) {
        throw `File '${kebab.CONF_CWD}config.json' not found.`;
    }
    const config = lText.parseJson<any>(configContent);
    lCore.resolveEnvVars(config);
    for (const key in lCore.globalConfig) {
        delete lCore.globalConfig[key];
    }
    for (const key in config) {
        lCore.globalConfig[key] = config[key];
    }
    // --- 未显式指定 NODE_ENV 时按框架 debug 开关设置，供 React SSR 等依赖区分生产/开发构建 ---
    process.env.NODE_ENV ??= lCore.globalConfig.debug ? 'development' : 'production';
    // --- 重新加载 VHOST 信息（/conf/vhost/） ---
    const files = await lFs.readDir(kebab.VHOST_CWD);
    vhosts = [];
    for (const file of files) {
        if (!file.name.endsWith('.json')) {
            continue;
        }
        const fstr = await lFs.getContent(kebab.VHOST_CWD + file.name, 'utf8');
        if (!fstr) {
            continue;
        }
        let list: kebab.IVhost | kebab.IVhost[] = lText.parseJson<any>(fstr);
        if (!Array.isArray(list)) {
            list = [list];
        }
        for (const item of list) {
            vhosts.push(item);
        }
    }
    // --- 重新加载证书对 ---
    await reloadCert();
    // --- 其他操作 ---
    sRoute.clearKebabConfigs();
    sCtr.clearLocaleData();
}

/**
 * --- 重新加载证书对 ---
 * --- 采用增量更新策略：新证书加载成功则覆盖旧值，加载失败（文件更新空隙期）则保留旧证书 ---
 */
async function reloadCert(): Promise<void> {
    certLastLoad = Date.now();
    /** --- 本次配置中出现的 mapKey 集合，用于事后清理已下线的证书 --- */
    const newKeys = new Set<string>();
    /** --- 配置文件是否成功加载，未成功则不清理 Map，防止误删全部证书 --- */
    let configLoaded = false;
    try {
        const certConfig = await lFs.getContent(kebab.CONF_CWD + 'cert.json', 'utf8');
        if (certConfig) {
            const certs = lText.parseJson<any>(certConfig);
            configLoaded = true;
            for (const item of certs) {
                const keyPath = lText.isRealPath(item.key) ? item.key : kebab.CERT_CWD + item.key;
                const certPath = lText.isRealPath(item.cert) ? item.cert : kebab.CERT_CWD + item.cert;
                const mapKey = keyPath + '|' + certPath;
                newKeys.add(mapKey);
                const key = await lFs.getContent(keyPath, 'utf8');
                const cert = await lFs.getContent(certPath, 'utf8');
                if (!cert || !key) {
                    // --- 文件不存在（可能正在更新），保留旧证书（如果有） ---
                    continue;
                }
                const certo = new crypto.X509Certificate(cert);
                const sc = tls.createSecureContext({
                    'key': key,
                    'cert': cert
                });
                certList.set(mapKey, { 'cert': certo, 'sc': sc });
            }
        }
    }
    catch {
        // --- NOTHING ---
    }
    // --- 仅在配置文件加载成功时，移除已从配置中下线的证书 ---
    if (configLoaded) {
        for (const key of certList.keys()) {
            if (!newKeys.has(key)) {
                certList.delete(key);
            }
        }
    }
    certHostIndex.clear();
}

/**
 * --- 停止接收新连接，并在现有请求、上传、异步任务和 WebSocket 全部结束后退出 worker ---
 * @param waitForever 是否取消原有的一小时退出兜底，仅完整 stop 命令使用
 * @returns worker 退出时结束
 */
async function gracefulStop(waitForever = false): Promise<void> {
    if (waitForever) {
        stopWaitForever = true;
    }
    if (stopPromise) {
        return stopPromise;
    }
    stopping = true;
    stopPromise = (async (): Promise<void> => {
        // --- 向所有 HTTP/2 会话发送 GOAWAY 帧，通知客户端停止在该连接上发送新请求并切换到新连接 ---
        for (const session of http2Sessions) {
            try {
                session.goaway(http2.constants.NGHTTP2_NO_ERROR);
            }
            catch {
                // --- 忽略已关闭会话的异常 ---
            }
        }
        httpServer?.close();
        http2Server?.close();
        // --- 立即关闭空闲保活连接，活跃连接会继续执行并在响应后关闭 ---
        httpServer?.closeIdleConnections();
        clearInterval(hbTimer);
        sMonitor.stop();
        // --- 等待活跃请求全部完成；WebSocket 的路由任务会一直保留到连接关闭 ---
        /** --- 当前已等待时间，restart 最多等待一小时，完整 stop 不限制 --- */
        let waiting = 0;
        while (Object.keys(linkCount).length) {
            const str: string[] = [];
            for (const key in linkCount) {
                str.push(key + ':' + linkCount[key].toString());
            }
            lCore.debug(`[CHILD] Worker ${process.pid} busy: ${str.join(',')}.`);
            lCore.log({}, `[CHILD] Worker ${process.pid} busy: ${str.join(',')}.`, '-warning');
            await lCore.sleep(5_000);
            waiting += 5_000;
            // --- 再次清理已变为空闲的保活连接 ---
            httpServer?.closeIdleConnections();
            if (!stopWaitForever && (waiting > 3_600_000)) {
                break;
            }
        }
        await lCore.flushLog();
        process.exit();
    })();
    return stopPromise;
}

// --- 接收主进程回传信号，主要用来 reload，restart ---
process.on('message', function(msg: kebab.Json) {
    (async function() {
        switch (msg.action) {
            case 'reload': {
                await reload();
                lCore.display(`[CHILD] Worker ${process.pid} reload execution succeeded.`);
                break;
            }
            case 'stop': {
                await gracefulStop(msg.waitForever === true);
                break;
            }
            case 'global': {
                if (typeof msg.key !== 'string' || msg.key === '__proto__' || msg.key === 'constructor' || msg.key === 'prototype') {
                    break;
                }
                if (msg.data === undefined || msg.data === null) {
                    delete lCore.global[msg.key];
                    break;
                }
                if (msg.key === '__init__') {
                    // --- 初始化 ---
                    if (typeof msg.data === 'object') {
                        for (const key of Object.keys(msg.data)) {
                            if (key !== '__proto__' && key !== 'constructor' && key !== 'prototype') {
                                lCore.global[key] = msg.data[key];
                            }
                        }
                    }
                    break;
                }
                lCore.global[msg.key] = msg.data;
                break;
            }
        }
    })().catch(function(e: unknown) {
        lCore.log({}, '[CHILD][process][message] ' + lText.stringifyError(e), '-error');
    });
});

/**
 * --- 获取 vhost 的真实路径 ---
 * --- 替换 ${example} 为实际路径 ---
 * --- 如果不是真实路径，添加 WWW_CWD 前缀 ---
 * --- 确保路径以 / 结尾 ---
 */
function getVhostReal(root: string): string {
    let real = root.replace(/\${example}/g, kebab.ROOT_PATH + 'www/example/');
    real = lText.isRealPath(real) ? real : kebab.WWW_CWD + real;
    return real.endsWith('/') ? real : real + '/';
}

/**
 * --- 获取匹配的 vhost 对象 ---
 * --- 如果有精准匹配，以精准匹配为准，否则为通配符匹配（vSub），最后全局泛匹配（vGlobal） ---
 * @param hostname 当前的 hostname，不带端口
 */
async function getVhostByHostname(hostname: string): Promise<kebab.IVhost & {
    /** --- 真实路径，以 / 结尾 --- */
    'real': string;
} | null> {
    /** --- 全局泛匹配（*）的对象 --- */
    let vGlobal: kebab.IVhost | null = null;
    /** --- 全局泛匹配（*）的真实路径，例如 /www/wwwroot/ --- */
    let vGlobalReal = '';
    /** --- 通配符匹配（*.abc.com）的对象 --- */
    let vSub: kebab.IVhost | null = null;
    /** --- 通配符匹配（*.abc.com）的真实路径，例如 /www/wwwroot/abc/ --- */
    let vSubReal = '';
    /** --- 条目循环标签 --- */
    vhostLoop: for (const vhost of vhosts) {
        for (let domain of vhost.domains) {
            if (domain === hostname) {
                // --- 完全匹配 ---
                const real = getVhostReal(vhost.root);
                if (await lFs.isDir(real)) {
                    return { ...vhost, 'real': real };
                }
            }
            if (vSub && vGlobal) {
                // --- 已同时找到通配符与全局匹配，跳过剩余遍历 ---
                break vhostLoop;
            }
            if (domain === '*') {
                // --- 全局泛匹配 ---
                if (vGlobal) {
                    continue;
                }
                const real = getVhostReal(vhost.root);
                if (await lFs.isDir(real)) {
                    vGlobal = vhost;
                    vGlobalReal = real;
                }
            }
            else if (domain.includes('*')) {
                // --- 通配符匹配 ---
                if (vSub) {
                    continue;
                }
                const pattern = domain.replace(/\./g, '\\.').replace(/\*/g, '[\\w-]+?');
                if (new RegExp(`^${pattern}$`).test(hostname)) {
                    const real = getVhostReal(vhost.root);
                    if (await lFs.isDir(real)) {
                        vSub = vhost;
                        vSubReal = real;
                    }
                }
            }
        }
    }
    if (vSub) {
        return { ...vSub, 'real': vSubReal };
    }
    if (vGlobal) {
        return { ...vGlobal, 'real': vGlobalReal };
    }
    return null;
}

run().catch(function(e): void {
    /* eslint-disable no-console */
    console.log('[child] ------ [Process fatal Error] ------');
    console.log(e);
    /* eslint-enable */
});
