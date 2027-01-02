/* eslint-disable max-lines */
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as stream from 'stream/promises';
// --- 库 ---
import * as kebab from '#kebab/index.js';
import * as lCore from '#kebab/lib/core.js';
import * as lUndici from '#kebab/lib/undici.js';
import * as lDb from '#kebab/lib/db.js';
import * as lVector from '#kebab/lib/vector.js';
import * as lFs from '#kebab/lib/fs.js';
import * as lText from '#kebab/lib/text.js';
import * as lCrypto from '#kebab/lib/crypto.js';
import * as lKv from '#kebab/lib/kv.js';
import * as lSession from '#kebab/lib/session.js';
import * as lCaptcha from '#kebab/lib/captcha.js';
import * as lTime from '#kebab/lib/time.js';
import * as lScan from '#kebab/lib/scan.js';
import * as lSql from '#kebab/lib/sql.js';
import * as lConsistent from '#kebab/lib/consistent.js';
import * as lSsh from '#kebab/lib/ssh.js';
import * as lWs from '#kebab/lib/ws.js';
import * as lS3 from '#kebab/lib/s3.js';
import * as lZip from '#kebab/lib/zip.js';
import * as lBuffer from '#kebab/lib/buffer.js';
import * as lLan from '#kebab/lib/lan.js';
import * as lCron from '#kebab/lib/cron.js';
import * as lRateLimit from '#kebab/lib/ratelimit.js';
import * as lAi from '#kebab/lib/ai.js';
import * as lCookie from '#kebab/lib/cookie.js';
import * as sMonitor from '#kebab/sys/monitor.js';
import * as sCtr from '#kebab/sys/ctr.js';
import sMod from '#kebab/sys/mod.js';
// --- mod ---
import mTest from '../mod/test.js';
import mTestData from '../mod/testdata.js';
import * as coreUpdatecodeTest from '../lib/core-updatecode.js';

/** --- 当前访问者的登录示例状态，仅保存在示例 Session 中 --- */
interface ILoginExample {
    /** --- 隔离示例数据的 Redis 前缀 --- */
    'pre': string;
    /** --- 模拟客户端的凭据及前后两次登录 UID --- */
    'clients': Record<string, { 'token': string; 'uid': string; 'previous': string; }>;
}

/**
 * --- 创建独立测试目录并预置待覆盖文件 ---
 * @param root 运行根目录
 * @returns 相对运行根目录的测试路径；准备失败返回 false
 */
const prepareUpdatecodeTest: (root: string) => Promise<string | false> = coreUpdatecodeTest.prepare;

/**
 * --- 清除 ftmp 下本示例创建的测试目录，保留其他文件及软链接 ---
 * @param root 运行根目录
 * @returns 是否全部清理成功，无测试目录时也返回 true
 */
const clearUpdatecodeTest: (root: string) => Promise<boolean> = coreUpdatecodeTest.clear;

/** --- Kebab 核心库提供的 Valibot 对象 --- */
const v = lCore.v;

/** --- Valibot 示例支持的语言 --- */
const valibotLocaleSchema = v.picklist(['en', 'sc', 'tc', 'ja']);

/** --- 模块级复用的 Valibot 输入规则，不绑定任何请求或语言 --- */
const valibotInputSchema = v.strictObject({
    'title': v.pipe(v.string(), v.nonEmpty()),
    'count': v.pipe(v.string(), v.toNumber(), v.integer()),
});

export default class extends sCtr.Ctr {

    /** --- 示例自调用的地址，使用当前连接的协议和监听端口 --- */
    private _internalUrl: string = '';

    /** --- 将示例域名解析到当前服务，避免绕回公网或容器外部 --- */
    private _internalAddress: string = '';

    public onLoad(): Array<string | number> | boolean {
        const socket = this._req.socket;
        if (!socket.localAddress || !socket.localPort) {
            return [0, 'Request socket is unavailable.'];
        }
        const rawRemote = socket.remoteAddress ?? '';
        const remote = rawRemote.startsWith('::ffff:') ? rawRemote.slice(7) : rawRemote;
        const isLocalClient =
            remote === '127.0.0.1' || remote === '::1' || remote === '172.17.0.1' ||
            remote.startsWith('192.168.') || remote.startsWith('10.');
        if (!isLocalClient) {
            return [0, 'Please access from a local or private network address.'];
        }
        if (
            this._config.const.hostname !== '127.0.0.1' && this._config.const.hostname !== '172.17.0.1' &&
            this._config.const.hostname !== 'localhost' && !this._config.const.hostname.endsWith('.local.brc-app.com') &&
            !this._config.const.hostname.startsWith('192.168.')
        ) {
            return [0, 'Please use 127.0.0.1 or local to access the file (' + this._config.const.host + ').'];
        }
        const url = new URL(this._config.const.urlBase,
            `http${this._config.const.https ? 's' : ''}://${this._config.const.host}`);
        url.port = socket.localPort.toString();
        this._internalUrl = url.href;
        this._internalAddress = socket.localAddress;
        return true;
    }

    public onReady(): boolean {
        return true;
    }

    public onUnload(rtn: string | boolean | kebab.DbValue[]): string | boolean | kebab.DbValue[] {
        if (!Array.isArray(rtn)) {
            return rtn;
        }
        if (rtn[0] !== -102) {
            return rtn;
        }
        rtn.push({
            'test': 'unload'
        });
        return rtn;
    }

    public notfound(): string {
        this._httpCode = 404;
        return 'Custom 404 page.';
    }

    public index(): string {
        const echo: string[] = [
            'Hello world! Welcome to use <strong>Kebab ' + kebab.VER + '</strong>!',

            '<br><br>Node Version: ' + process.version,
            '<br>HOST: ' + this._config.const.host,
            '<br>HOSTNAME: ' + this._config.const.hostname,
            '<br>HOSTPORT: ' + this._config.const.hostport.toString(),
            '<br>PATH: ' + this._config.const.path,
            '<br>QS: ' + this._config.const.qs,
            '<br>HTTPS: ' + (this._config.const.https ? 'true' : 'false'),
            '<br>MOBILE: ' + (this._config.const.mobile ? 'true' : 'false'),
            '<br>MINIPROGRAM: ' + (this._config.const.miniprogram) + ' (' + typeof this._config.const.miniprogram + ')',
            '<br>Real IP: ' + lCore.ip(this),
            '<br>Client IP: ' + lCore.realIP(this),
            '<br>--use-env-proxy: ' + (process.execArgv.includes('--use-env-proxy') ? 'true' : 'false'),

            '<br><br>URL_BASE: ' + this._config.const.urlBase,
            '<br>URL_STC: ' + this._config.const.urlStc,
            '<br>URL_FULL: ' + this._config.const.urlFull,
            '<br>STATIC_PATH: ' + this._config.set.staticPath,
            '<br>STATIC_PATH_FULL: ' + this._config.set.staticPathFull,
            '<br>_internalUrl: ' + this._internalUrl,

            '<br><br>ROOT_PATH: ' + this._config.const.rootPath,
            '<br>ROOT_CWD: ' + kebab.ROOT_CWD,

            '<br><br>headers: ' + lText.htmlescape(JSON.stringify(this._headers)),

            '<br><br><b style="color: red;">Tips: The file can be deleted.</b>',

            '<br><br><b>Route (route.json):</b>',
            `<br><br><a href="${this._config.const.urlBase}article/123">View "article/123"</a>`,
            `<br><a href="${this._config.const.urlBase}article/456">View "article/456"</a>`,

            '<br><br><b>Query string:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/qs?a=1&b=2">View "test/qs?a=1&b=2"</a>`,

            '<br><br><b>View:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/view">View "test/view"</a>`,
            `<br><a href="${this._config.const.urlBase}test/react-page">View "test/react-page" (SSR)</a>`,
            `<br><a href="${this._config.const.urlBase}test/react-router-page">View "test/react-router-page" (SSR + BrowserRouter)</a>`,
            `<br><a href="${this._config.const.urlBase}test/react-router-page-data?path=/user">View "test/react-router-page-data?path=/user" (Data API)</a>`,
            `<br><a href="${this._config.const.urlBase}test/react-hello-page">View "test/react-hello-page" (React Hello Page)</a>`,

            '<br><br><b>Return json:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/json?type=1">View "test/json?type=1"</a>`,
            `<br><a href="${this._config.const.urlBase}test/json?type=2">View "test/json?type=2"</a>`,
            `<br><a href="${this._config.const.urlBase}test/json?type=3">View "test/json?type=3"</a>`,
            `<br><a href="${this._config.const.urlBase}test/json?type=4">View "test/json?type=4"</a>`,
            `<br><a href="${this._config.const.urlBase}test/json?type=5">View "test/json?type=5"</a>`,
            `<br><a href="${this._config.const.urlBase}test/json?type=6">View "test/json?type=6"</a>`,
            `<br><a href="${this._config.const.urlBase}test/json?type=7">View "test/json?type=7"</a>`,
            `<br><a href="${this._config.const.urlBase}test/json?type=8">View "test/json?type=8"</a>`,
            `<br><a href="${this._config.const.urlBase}test/json?type=9">View "test/json?type=9"</a>`,

            '<br><br><b>Ctr:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/ctr-xsrf">View "test/ctr-xsrf"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ctr-checkinput">View "test/ctr-checkinput"</a> <a href="${this._config.const.urlBase}test/ctr-checkinput-schema">schema</a>`,
            `<br><a href="${this._config.const.urlBase}test/ctr-valibot">View "test/ctr-valibot"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ctr-locale">View "test/ctr-locale"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ctr-cachettl">View "test/ctr-cachettl"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ctr-httpcode">View "test/ctr-httpcode"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ctr-cross">View "test/ctr-cross"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ctr-cross-fine">View "test/ctr-cross-fine"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ctr-readable">View "test/ctr-readable"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ctr-response-rate">View "test/ctr-response-rate"</a> (32 KiB download at 4 KiB/s, about 8 seconds)`,
            `<br><a href="${this._config.const.urlBase}test/ctr-asynctask">View "test/ctr-asynctask"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ctr-timeout-long">View "test/ctr-timeout-long"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ctr-timeout-short">View "test/ctr-timeout-short"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ctr-session-token">View "test/ctr-session-token"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ctr-500">View "test/ctr-500"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ctr-upload-limits">View "test/ctr-upload-limits" (File upload limits demo)</a>`,

            '<br><br><b>Middle:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/middle">View "test/middle"</a>`,

            '<br><br><b>Model test:</b>',

            '<br><br><b style="color: red;">In a production environment, please delete "mod/test.ts", "mod/testdata.ts" files.</b>',
            `<br><a href="${this._config.const.urlBase}test/mod-test">Click to see an example of a Test model</a> <a href="${this._config.const.urlBase}test/mod-test?s=pgsql">pgsql</a>`,
            `<br><a href="${this._config.const.urlBase}test/mod-split">View "test/mod-split"</a>`,
            `<br><a href="${this._config.const.urlBase}test/mod-insert">View "test/mod-insert"</a>`,
            `<br><a href="${this._config.const.urlBase}test/mod-upsert">View "test/mod-upsert"</a>`,
            `<br><a href="${this._config.const.urlBase}test/mod-update-list">View "test/mod-update-list"</a>`,
            `<br><a href="${this._config.const.urlBase}test/mod-contain">View "test/mod-contain"</a>`,
            `<br><a href="${this._config.const.urlBase}test/mod-vector">View "test/mod-vector"</a>`,

            '<br><br><b>Library test:</b>',

            `<br><br><b>Ai:</b>`,
            `<br><a href="${this._config.const.urlBase}test/ai-stream">View "test/ai-stream"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ai?action=chat">View "test/ai?action=chat"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ai?action=response">View "test/ai?action=response"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ai?action=response&service=gemini">View "test/ai?action=response&service=gemini"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ai?action=response&service=ofox&protocol=anthropic">View "test/ai?action=response&service=ofox&protocol=anthropic"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ai?action=text-to-image">View "test/ai?action=text-to-image"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ai?action=image-to-image">View "test/ai?action=image-to-image"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ai?action=text-to-video">View "test/ai?action=text-to-video"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ai?action=image-to-video">View "test/ai?action=image-to-video"</a>`,

            '<br><br><b>Core:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/core-random">View "test/core-random"</a>`,
            `<br><a href="${this._config.const.urlBase}test/core-rand">View "test/core-rand"</a>`,
            `<br><a href="${this._config.const.urlBase}test/core-convert62">View "test/core-convert62"</a>`,
            `<br><a href="${this._config.const.urlBase}test/core-purify">View "test/core-purify"</a>`,
            `<br><a href="${this._config.const.urlBase}test/core-checktype">View "test/core-checktype"</a>`,
            `<br><a href="${this._config.const.urlBase}test/core-checkschema">View "test/core-checkschema"</a>`,
            `<br><a href="${this._config.const.urlBase}test/core-muid">View "test/core-muid"</a>`,
            `<br><a href="${this._config.const.urlBase}test/core-iplimit">View "test/core-iplimit"</a>`,
            `<br><a href="${this._config.const.urlBase}test/core-realiplimit">View "test/core-realiplimit"</a>`,
            `<br><a href="${this._config.const.urlBase}test/core-getlog">View "test/core-getlog"</a>`,
            `<br><a href="${this._config.const.urlBase}test/core-ls">View "test/core-ls"</a>`,
            `<br><a href="${this._config.const.urlBase}test/core-reload">View "test/core-reload"</a>`,
            `<br><a href="${this._config.const.urlBase}test/core-restart">View "test/core-restart"</a>`,
            `<br><a href="${this._config.const.urlBase}test/core-stop">View "test/core-stop"</a>`,
            `<br><a href="${this._config.const.urlBase}test/core-pm2?name=cron&action=restart">View "test/core-pm2"</a>`,
            `<br><a href="${this._config.const.urlBase}test/core-npm">View "test/core-npm"</a>`,
            `<br><a href="${this._config.const.urlBase}test/core-global">View "test/core-global"</a>`,
            `<br><a href="${this._config.const.urlBase}test/core-updatecode">View "test/core-updatecode"</a> <a href="${this._config.const.urlBase}test/core-updatecode?action=clear">clear</a>`,
            `<br><a href="${this._config.const.urlBase}test/core-env">View "test/core-env"</a>`,

            '<br><br><b>Crypto:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/crypto">View "test/crypto"</a>`,

            '<br><br><b>Db:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/db">View "test/db"</a> <a href="${this._config.const.urlBase}test/db?s=pgsql">pgsql</a>`,
            `<br><a href="${this._config.const.urlBase}test/db-read">View "test/db-read"</a> <a href="${this._config.const.urlBase}test/db-read?s=pgsql">pgsql</a>`,

            `<br><br><b>Vector:</b>`,
            `<br><br><a href="${this._config.const.urlBase}test/vector">View "test/vector"</a>`,

            '<br><br><b>Kv:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/kv">View "test/kv"</a>`,

            '<br><br><b>Undici:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/undici">View "test/undici"</a>`,
            `<br><a href="${this._config.const.urlBase}test/undici-pipe">View "test/undici-pipe"</a>`,
            `<br><a href="${this._config.const.urlBase}test/undici-post">View "test/undici-post"</a>`,
            `<br><a href="${this._config.const.urlBase}test/undici-post-string">View "test/undici-post-string"</a>`,
            `<br><a href="${this._config.const.urlBase}test/undici-open">View "test/undici-open"</a>`,
            `<br><a href="${this._config.const.urlBase}test/undici-form-test">View "test/undici-form-test"</a>`,
            `<br><a href="${this._config.const.urlBase}test/undici-upload">View "test/undici-upload"</a>`,
            `<br><a href="${this._config.const.urlBase}test/undici-cookie">View "test/undici-cookie"</a>`,
            `<br><a href="${this._config.const.urlBase}test/undici-save">View "test/undici-save"</a>`,
            `<br><a href="${this._config.const.urlBase}test/undici-follow">View "test/undici-follow"</a>`,
            `<br><a href="${this._config.const.urlBase}test/undici-reuse">View "test/undici-reuse"</a>`,
            `<br><a href="${this._config.const.urlBase}test/undici-error">View "test/undici-error"</a>`,
            `<br><a href="${this._config.const.urlBase}test/undici-retry">View "test/undici-retry"</a>`,
            `<br><a href="${this._config.const.urlBase}test/undici-hosts">View "test/undici-hosts"</a>`,
            `<br><a href="${this._config.const.urlBase}test/undici-rproxy/dist/core.js">View "test/undici-rproxy/dist/core.js"</a> <a href="${this._config.const.urlBase}test/undici-rproxy/package.json">View "package.json"</a>`,
            `<br><a href="${this._config.const.urlBase}test/undici-mproxy">View "test/undici-mproxy"</a>`,
            `<br><a href="${this._config.const.urlBase}test/undici-filterheaders">View "test/undici-filterheaders"</a>`,
            `<br><a href="${this._config.const.urlBase}test/undici-fetch">View "test/undici-fetch"</a>`,
            `<br><a href="${this._config.const.urlBase}test/undici-get-response-json">View "test/undici-get-response-json"</a>`,
            `<br><a href="${this._config.const.urlBase}test/undici-proxy">View "test/undici-proxy"</a>`,

            '<br><br><b>Scan:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/scan?s=db">View "test/scan?s=db"</a>`,
            `<br><a href="${this._config.const.urlBase}test/scan?s=kv">View "test/scan?s=kv"</a>`,

            '<br><br><b>Session:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/session-login">View "test/session-login"</a>`,
            `<br><a href="${this._config.const.urlBase}test/session?s=db">View "test/session?s=db"</a>`,
            `<br><a href="${this._config.const.urlBase}test/session?s=kv">View "test/session?s=kv"</a>`,
            `<br><a href="${this._config.const.urlBase}test/session?s=db&auth=1">View "test/session?s=db&auth=1" Header Authorization</a>`,
            `<br><a href="${this._config.const.urlBase}test/session?s=kv&auth=1">View "test/session?s=kv&auth=1" Header Authorization</a>`,

            '<br><br><b>Captcha:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/captcha-fastbuild">View "test/captcha-fastbuild"</a>`,
            `<br><a href="${this._config.const.urlBase}test/captcha-base64">View "test/captcha-base64"</a>`,

            '<br><br><b>Sql:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/sql?type=insert">View "test/sql?type=insert"</a> <a href="${this._config.const.urlBase}test/sql?type=insert&s=pgsql">pgsql</a>`,
            `<br><a href="${this._config.const.urlBase}test/sql?type=select">View "test/sql?type=select"</a> <a href="${this._config.const.urlBase}test/sql?type=select&s=pgsql">pgsql</a>`,
            `<br><a href="${this._config.const.urlBase}test/sql?type=update">View "test/sql?type=update"</a> <a href="${this._config.const.urlBase}test/sql?type=update&s=pgsql">pgsql</a>`,
            `<br><a href="${this._config.const.urlBase}test/sql?type=upsert">View "test/sql?type=upsert"</a> <a href="${this._config.const.urlBase}test/sql?type=upsert&s=pgsql">pgsql</a>`,
            `<br><a href="${this._config.const.urlBase}test/sql?type=delete">View "test/sql?type=delete"</a> <a href="${this._config.const.urlBase}test/sql?type=delete&s=pgsql">pgsql</a>`,
            `<br><a href="${this._config.const.urlBase}test/sql?type=where">View "test/sql?type=where"</a> <a href="${this._config.const.urlBase}test/sql?type=where&s=pgsql">pgsql</a>`,
            `<br><a href="${this._config.const.urlBase}test/sql?type=json">View "test/sql?type=json"</a> <a href="${this._config.const.urlBase}test/sql?type=json&s=pgsql">pgsql</a>`,
            `<br><a href="${this._config.const.urlBase}test/sql?type=having">View "test/sql?type=having"</a> <a href="${this._config.const.urlBase}test/sql?type=having&s=pgsql">pgsql</a>`,
            `<br><a href="${this._config.const.urlBase}test/sql?type=by">View "test/sql?type=by"</a> <a href="${this._config.const.urlBase}test/sql?type=by&s=pgsql">pgsql</a>`,
            `<br><a href="${this._config.const.urlBase}test/sql?type=seek">View "test/sql?type=seek"</a> <a href="${this._config.const.urlBase}test/sql?type=seek&s=pgsql">pgsql</a>`,
            `<br><a href="${this._config.const.urlBase}test/sql?type=field">View "test/sql?type=field"</a> <a href="${this._config.const.urlBase}test/sql?type=field&s=pgsql">pgsql</a>`,
            `<br><a href="${this._config.const.urlBase}test/sql?type=hint">View "test/sql?type=hint"</a>`,
            `<br><a href="${this._config.const.urlBase}test/sql?type=vector&s=pgsql">View "test/sql?type=vector&s=pgsql"</a>`,

            '<br><br><b>Consistent:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/consistent-hash">View "test/consistent-hash"</a>`,
            `<br><a href="${this._config.const.urlBase}test/consistent-distributed">View "test/consistent-distributed"</a>`,
            `<br><a href="${this._config.const.urlBase}test/consistent-migration">View "test/consistent-migration"</a>`,
            `<br><a href="${this._config.const.urlBase}test/consistent-fast">View "test/consistent-fast"</a>`,

            '<br><br><b>Text:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/text">View "test/text"</a>`,

            '<br><br><b>Time:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/time">View "test/time"</a>`,

            '<br><br><b>Ws:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/ws-server">View "test/ws-server"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ws-server?ac=rproxy">View ws rproxy</a>`,
            `<br><a href="${this._config.const.urlBase}test/ws-server?ac=rproxy2">View ws rproxy2 (handler)</a>`,
            `<br><a href="${this._config.const.urlBase}test/ws-client">View "test/ws-client"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ws-client?ac=mproxy">View ws mproxy</a>`,
            `<br><a href="${this._config.const.urlBase}test/ws-client?ac=hosts">View ws hosts</a>`,

            '<br><br><b>Ssh:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/ssh?type=shell">View "test/ssh?type=shell"</a>`,
            `<br><a href="${this._config.const.urlBase}test/ssh?type=sftp">View "test/ssh?type=sftp"</a>`,

            '<br><br><b>S3:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/s3">View "test/s3"</a>`,

            '<br><br><b>Zip:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/zip">View "test/zip"</a>`,

            '<br><br><b>Buffer:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/buffer">View "test/buffer"</a>`,

            '<br><br><b>Lan:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/lan">View "test/lan"</a>`,

            '<br><br><b>Cron:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/cron">View "test/cron"</a>`,

            '<br><br><b>Monitor:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/monitor-events">View "test/monitor-events" (saved events, previews and downloads)</a>`,
            `<br><a href="${this._config.const.urlBase}test/monitor-snapshot">View "test/monitor-snapshot"</a>`,
            `<br><a href="${this._config.const.urlBase}test/monitor-spike">View "test/monitor-spike" (non-blocking CPU spike)</a>`,
            `<br><a href="${this._config.const.urlBase}test/monitor-spike?mode=block">View "test/monitor-spike?mode=block" (event loop block)</a>`,

            '<br><br><b>Rate Limit:</b>',
            `<br><br><a href="${this._config.const.urlBase}test/ratelimit">View "test/ratelimit"</a>`,
        ];
        echo.push('<br><br>' + this._getEnd());

        return echo.join('');
    }

    public article(): string {
        return 'Article ID: ' + lText.htmlescape(this._param[0]) + '<br><br>' + this._getEnd();
    }

    public qs(): string {
        return 'JSON.stringify(this._get):<br><br>' + lText.htmlescape(JSON.stringify(this._get)) + '<br><br>' + this._getEnd();
    }

    public view(): Promise<string> {
        return this._loadView('test', {
            'test': 'ok',
            'debug': true,
        });
    }

    public json(): Array<number | string | object> | object {
        switch (this._get.type) {
            case '1':
                return [0];
            case '2':
                return [0, 'Error message.'];
            case '3':
                return [0, { 'line': '2' }];
            case '4':
                return [1, 'Successful!'];
            case '5':
                return [1, { 'list': [{ 'id': '0' }, { 'id': '1' }, { 'id': '2' }], 'total': '3' }];
            case '6':
                return { 'oh': 'yeah', 'sb': 'is me' };
            case '7':
                return [1, 'success', { 'list': [1, 2, 3] }];
            case '8':
                return [-101, 'Test middle onUnload'];
            case '9':
                return [-102, 'Test ctr onUnload'];
            default:
                return [];
        }
    }

    public ctrXsrf(): string {
        this._enabledXsrf();
        return `XSRF-TOKEN: ${this._xsrf}<br><br>
<input type="button" value="Post with xsrf token" onclick="document.getElementById('result').innerText='Waiting...';fetch('${this._config.const.urlBase}test/ctr-xsrf1',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'key=val&_xsrf=${this._xsrf}'}).then(function(r){return r.text();}).then(function(t){document.getElementById('result').innerText=t;});">
<input type='button' value="Post without xsrf token" style="margin-left: 10px;" onclick="document.getElementById('result').innerText='Waiting...';fetch('${this._config.const.urlBase}test/ctr-xsrf1',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'key=val'}).then(function(r){return r.text();}).then(function(t){document.getElementById('result').innerText=t;});"><br><br>
Result:<pre id="result">Nothing.</pre>${this._getEnd()}`;
    }

    public ctrXsrf1(): kebab.Json[] {
        const retur: kebab.Json[] = [];
        if (!this._checkXInput(this._post, {}, retur)) {
            return retur;
        }
        return [1, { 'post': this._post }];
    }

    public ctrCheckinput(): string {
        const echo = [`rule:
<pre>{
    'he': ['require', [0, 'The he param does not exist.']],
    'num': ['> 10', [0, 'The num param must > 10.']],
    'num2': ['> 0', '<= 100', [0, 'The num2 param must > 0.']],
    'reg': ['/^[A-CX-Z5-7]+$/', [0, 'The reg param is incorrect.']],
    'arr': [['a', 'x', 'hehe'], [0, 'The arr param is incorrect.']],
    'type': [{ 'type': { 'a': 1, 'b': '' } }, [0, 'The type param is incorrect']],
    'json': [{ 'type': { 'a': '1', 'b': [ { 'c': 1 } ] } }, [0, 'The type param is incorrect']],
    'json2': [{ 'type': { 'a': '1', 'b': 0, 'c?': { 'd': '1' } } }, [0, 'The json2 param is incorrect']],
}</pre>`];

        const post: any[] = [
            {},
            {
                'he': 'ok'
            },
            {
                'he': 'ok',
                'num': '5'
            },
            {
                'he': 'ok',
                'num2': '0'
            },
            {
                'he': 'ok',
                'num': '12',
                'reg': 'Hello'
            },
            {
                'he': 'ok',
                'num': '12',
                'reg': 'BBB6YYY6',
                'arr': 'heihei'
            },
            {
                'he': 'ok',
                'num': '12',
                'reg': 'BBB6YYY6',
                'arr': 'hehe'
            },
            {
                'he': 'ok',
                'num': '12',
                'reg': 'BBB6YYY6',
                'arr': 'hehe',
                'type': { 'a': false, 'b': '1' }
            },
            {
                'he': 'ok',
                'num': '12',
                'reg': 'BBB6YYY6',
                'arr': 'hehe',
                'type': { 'a': 0, 'b': 'ok' }
            },
            {
                'he': 'ok',
                'num': '12',
                'reg': 'BBB6YYY6',
                'arr': 'hehe',
                'type': { 'a': 0, 'b': 'ok' },
                'json': { 'a': 'a', 'b': [] },
            },
            {
                'he': 'ok',
                'num': '12',
                'reg': 'BBB6YYY6',
                'arr': 'hehe',
                'type': { 'a': 0, 'b': 'ok' },
                'json': { 'a': 'a', 'b': [ { 'c': 'a' } ] },
            },
            {
                'he': 'ok',
                'num': '12',
                'reg': 'BBB6YYY6',
                'arr': 'hehe',
                'type': { 'a': 0, 'b': 'ok' },
                'json': { 'a': 'a', 'b': [ { 'c': 1, 'd': 2 } ] },
            },
            {
                'he': 'ok',
                'num': '12',
                'reg': 'BBB6YYY6',
                'arr': 'hehe',
                'type': { 'a': 0, 'b': 'ok' },
                'json': { 'a': 'a', 'b': [ { 'c': 1 } ] },
            },
            {
                'he': 'ok',
                'json2': { },
            },
            {
                'he': 'ok',
                'json2': { 'a': '1' },
            },
            {
                'he': 'ok',
                'json2': { 'a': '1', 'c': { 'd': '1' } },
            },
            {
                'he': 'ok',
                'json2': { 'a': '1', 'b': 1 },
            },
            {
                'he': 'ok',
                'json2': { 'a': '1', 'b': 1, 'c': { 'd': '1' } },
            },
        ];
        for (const item of post) {
            if (item.type) {
                item.type = JSON.stringify(item.type);
            }
            if (item.json) {
                item.json = JSON.stringify(item.json);
            }
            if (item.json2) {
                item.json2 = JSON.stringify(item.json2);
            }
            echo.push(`<input type="button" value="Post '${lText.queryStringify(item, false).replace(/"/g, '&quot;')}'" onclick="post('${lText.queryStringify(item)}')"><br>`);
        }

        echo.push(`<input type="button" value="Post FormData (fd.append('he', 'ho'))" onclick="postFd()"><br>`);

        echo.push(`<script>
function post(p) {
    document.getElementById('result').innerText = 'Waiting...';
    fetch('${this._config.const.urlBase}test/ctr-checkinput1', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: p
    }).then(function(r) {
        return r.text();
    }).then(function(t) {
        document.getElementById('result').innerText = t;
    });
}

function postFd() {
    var fd = new FormData();
    fd.append('he', 'ho');
    document.getElementById('result').innerText = 'Waiting...';
    fetch('${this._config.const.urlBase}test/ctr-checkinput1', {
        method: 'POST',
        body: fd
    }).then(function(r) {
        return r.text();
    }).then(function(t) {
        document.getElementById('result').innerText = t;
    });
}
</script>
<br>Result:<pre id="result">Nothing.</pre>`);

        return echo.join('') + this._getEnd();
    }

    public async ctrCheckinput1(): Promise<kebab.Json[]> {
        if (!await this._handleFormData()) {
            return [0];
        }
        const retur: kebab.Json[] = [];
        if (this._post['type']) {
            this._post['type'] = lText.parseJson(this._post['type']);
        }
        if (this._post['json']) {
            this._post['json'] = lText.parseJson(this._post['json']);
        }
        if (this._post['json2']) {
            this._post['json2'] = lText.parseJson(this._post['json2']);
        }
        if (this._post['num2'] !== undefined) {
            this._post['num2'] = parseFloat(this._post['num2']);
        }
        if (!this._checkInput(this._post, {
            'he': ['require', [0, 'The he param does not exist.']],
            'num': ['> 10', [0, 'The num param must > 10.']],
            'num2': ['> 0', '<= 100', [0, 'The num2 param must > 0.']],
            'reg': ['/^[A-CX-Z5-7]+$/', [0, 'The reg param is incorrect.']],
            'arr': [['a', 'x', 'hehe'], [0, 'The arr param is incorrect.']],
            'type': [{ 'type': { 'a': 1, 'b': '' } }, [0, 'The type param is incorrect']],
            'json': [{ 'type': { 'a': '1', 'b': [ { 'c': 1 } ] } }, [0, 'The json param is incorrect']],
            'json2': [{ 'type': { 'a': '1', 'b': 0, 'c?': { 'd': '1' } } }, [0, 'The json2 param is incorrect']],
        }, retur)) {
            return retur;
        }
        return [1, { 'post': this._post }];
    }

    public ctrCheckinputSchema(): string {
        const echo: string[] = [
            '<b>Test _checkInput by JSON Schema</b><br><br>',
        ];

        const post = [
            { 'sdata': { 'foo': 1, 'bar': 'abc' } },
            { 'sdata': { 'foo': '1', 'bar': 'abc' } },
            { 'sdata': { 'bar': 'abc' } },
            { 'sdata': { 'foo': 1, 'bar': 'abc', 'baz': 1 } },
        ];
        for (const item of post) {
            const str = lText.stringifyJson(item).replace(/"/g, '&quot;');
            echo.push(`<input type="button" value="Post '${str}'" onclick="post('${str}')"><br>`);
        }

        echo.push(`<script>
function post(p) {
    document.getElementById('result').innerText = 'Waiting...';
    fetch('${this._config.const.urlBase}test/ctr-checkinput-schema1', {
        method: 'POST',
        headers: {
            'content-type': 'application/json'
        },
        body: p
    }).then(function(r) {
        return r.text();
    }).then(function(t) {
        document.getElementById('result').innerText = t;
    });
}
</script>
<br>Result:<pre id="result">Nothing.</pre>`);
        return echo.join('') + this._getEnd();
    }

    public async ctrCheckinputSchema1(): Promise<kebab.Json[]> {
        if (!await this._handleFormData()) {
            return [0];
        }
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
        return [1, { 'post': this._post }];
    }

    public async ctrValibot(): Promise<kebab.Json[] | string> {
        const locale = this._valibot(valibotLocaleSchema, this._get['lang'] ?? 'en', {
            'response': [0, 'Wrong language.'],
        });
        if (!locale.success) {
            return locale.response;
        }
        if (!await this._loadLocale(locale.output, 'test')) {
            return [0, 'Could not load locale.'];
        }
        this._enabledXsrf();

        const echo: string[] = [
            '<b>Test _valibotx with inferred output and request locale</b><br><br>',
            `<a href="${this._config.const.urlBase}test/ctr-valibot?lang=en">English</a> | ` +
            `<a href="${this._config.const.urlBase}test/ctr-valibot?lang=sc">简体中文</a> | ` +
            `<a href="${this._config.const.urlBase}test/ctr-valibot?lang=tc">繁體中文</a> | ` +
            `<a href="${this._config.const.urlBase}test/ctr-valibot?lang=ja">日本語</a><br><br>`,
            `<b>Current locale:</b> ${locale.output}<br><br>`,
            `<pre>const v = lCore.v;
const valibotInputSchema = v.strictObject({
    'title': v.pipe(v.string(), v.nonEmpty()),
    'count': v.pipe(v.string(), v.toNumber(), v.integer()),
});</pre>`,
        ];

        const posts = [
            { 'title': 'Kebab', 'count': '2' },
            { 'title': '', 'count': '2' },
            { 'title': 'Kebab', 'count': 'abc' },
            { 'title': 'Kebab', 'count': '1.5' },
            { 'title': 'Kebab', 'count': '2', 'extra': true },
        ];
        for (const item of posts) {
            const str = lText.stringifyJson(item).replace(/"/g, '&quot;');
            echo.push(`<input type="button" value="Post '${str}'" onclick="post('${str}')"><br>`);
        }

        echo.push(`<script>
function post(p) {
    const data = JSON.parse(p);
    data._xsrf = '${this._xsrf}';
    document.getElementById('result').innerText = 'Waiting...';
    fetch('${this._config.const.urlBase}test/ctr-valibot1?lang=${locale.output}', {
        method: 'POST',
        headers: {
            'content-type': 'application/json'
        },
        body: JSON.stringify(data)
    }).then(function(r) {
        return r.text();
    }).then(function(t) {
        document.getElementById('result').innerText = t;
    });
}
</script>
<br>Result:<pre id="result">Nothing.</pre>`);
        return echo.join('') + this._getEnd();
    }

    public async ctrValibot1(): Promise<kebab.Json[]> {
        if (!await this._handleFormData()) {
            return [0];
        }
        const locale = this._valibot(valibotLocaleSchema, this._get['lang'] ?? 'en', {
            'response': [0, 'Wrong language.'],
        });
        if (!locale.success) {
            return locale.response;
        }
        if (!await this._loadLocale(locale.output, 'test')) {
            return [0, 'Could not load locale.'];
        }

        const parsed = this._valibotx(valibotInputSchema, this._post, {
            'translate': key => this._l(key),
            'response': issues => [0, issues[0].message, {
                'issues': v.flatten(issues),
            }],
        });
        if (!parsed.success) {
            return parsed.response;
        }

        return [1, {
            'post': parsed.output,
        }];
    }

    public async ctrLocale(): Promise<kebab.Json[] | string> {
        const rtn: kebab.Json[] = [];
        if (!this._checkInput(this._get, {
            'lang': [['en', 'sc', 'tc', 'ja'], [0, 'Wrong language.']]
        }, rtn)) {
            return rtn;
        }

        const echo = [
            '<a href="' + this._config.const.urlBase + 'test/ctr-locale">English</a> | ' +
            '<a href="' + this._config.const.urlBase + 'test/ctr-locale?lang=sc">简体中文</a> | ' +
            '<a href="' + this._config.const.urlBase + 'test/ctr-locale?lang=tc">繁體中文</a> | ' +
            '<a href="' + this._config.const.urlBase + 'test/ctr-locale?lang=ja">日本語</a> | ' +
            '<a href="' + this._config.const.urlBase + 'test">Return</a>'
        ];

        const r = await this._loadLocale(this._get['lang'], 'test');
        echo.push(`<pre>await this._loadLocale(this._get['lang'], 'test');</pre>${r ? 'true' : 'false'}`);

        echo.push("<pre>l('hello')</pre>" + this._l('hello'));
        echo.push("<pre>l('copy')</pre>" + this._l('copy'));
        echo.push("<pre>l('test', ['a1', 'a2'])</pre>" + this._l('test', ['a1', 'a2']));

        return echo.join('') + '<br><br>' + this._getEnd();
    }

    public ctrCachettl(): string {
        this._cacheTTL = 60;
        return 'This page is cache ttl is 60s.';
    }

    public ctrHttpcode(): string {
        this._httpCode = 404;
        return 'This page is a custom httpcode (404).';
    }

    public ctrCross(): string {
        return `<input type="button" value="Fetch localhost" onclick="document.getElementById('result').innerText='Waiting...';fetch('http://localhost:${this._config.const.hostport}${this._config.const.urlBase}test/ctr-cross1').then(function(r){return r.text();}).then(function(t){document.getElementById('result').innerText=t;}).catch(()=>{document.getElementById('result').innerText='Failed.';});">
<input type='button' value="Fetch localhost with cross" style="margin-left: 10px;" onclick="document.getElementById('result').innerText='Waiting...';fetch('http://localhost:${this._config.const.hostport}${this._config.const.urlBase}test/ctr-cross2').then(function(r){return r.text();}).then(function(t){document.getElementById('result').innerText=t;});">
<input type='button' value="Fetch local-test.brc-app.com with cross" style="margin-left: 10px;" onclick="document.getElementById('result').innerText='Waiting...';fetch('http://local-test.brc-app.com:${this._config.const.hostport}${this._config.const.urlBase}test/ctr-cross2').then(function(r){return r.text();}).then(function(t){document.getElementById('result').innerText=t;});"><br><br>
Result:<pre id="result">Nothing.</pre>` + this._getEnd();
    }

    public ctrCross1(): kebab.Json[] {
        return [1, { 'value': 'done' }];
    }

    public ctrCross2(): kebab.Json[] {
        if (!this._cross()) {
            return [0];
        }
        return [1, { 'value': 'done' }];
    }

    public ctrReadable(): fs.ReadStream {
        this._res.setHeader('content-type', 'text/plain; charset=utf-8');
        return lFs.createReadStream(kebab.SYS_PATH + 'route.js');
    }

    /**
     * --- 演示单个下载响应的正文限速 ---
     * @returns 32 KiB 随机数据，启用 HTTP 压缩时也能看到约 8 秒的下载过程
     */
    public ctrResponseRate(): Buffer {
        this._responseRate = 4 * 1024;
        this._res.setHeader('content-type', 'application/octet-stream');
        this._res.setHeader('content-disposition', 'attachment; filename="response-rate.bin"');
        return crypto.randomBytes(32 * 1024);
    }

    public ctrAsynctask(): any[] {
        this._asyncTask(async () => {
            lCore.debug('ASYNCTASK IN');
            await lCore.sleep(1000);
            lCore.debug('ASYNCTASK TIME1');
            await lCore.sleep(1000);
            lCore.debug('ASYNCTASK TIME2');
            await lCore.sleep(1000);
            lCore.debug('ASYNCTASK OVER');
        });
        return [1];
    }

    public async ctrTimeoutLong(): Promise<any[]> {
        this.timeout = 70_000;
        const echo = ['1'];
        await lCore.sleep(15_000);
        echo.push('2');
        await lCore.sleep(15_000);
        echo.push('3');
        await lCore.sleep(15_000);
        echo.push('4');
        await lCore.sleep(15_000);
        echo.push('5');
        return [1, { 'list': echo }];
    }

    public async ctrTimeoutShort(): Promise<any[]> {
        this.timeout = 5_000;
        const echo = ['1'];
        await lCore.sleep(15_000);
        echo.push('2');
        await lCore.sleep(15_000);
        echo.push('3');
        await lCore.sleep(15_000);
        echo.push('4');
        await lCore.sleep(15_000);
        echo.push('5');
        return [1, { 'list': echo }];
    }

    public async ctrSessionToken(): Promise<kebab.Json[]> {
        const link = lDb.get(this);
        await this._startSession(link, false, {
            'token': 'TEST_TOKEN_1234'
        });
        const currentToken = this._sess?.getToken();
        return [1, { 'status': currentToken === 'TEST_TOKEN_1234' ? 'success' : 'failed', 'token': currentToken }];
    }

    public async ctr500(): Promise<void> {
        await lCore.sleep(100);
        lCore.writeHead(this._res, 200);
        lCore.debug('DEBUG', (this._res as any).abc.def);
    }

    public async modTest(): Promise<kebab.Json[] | string | boolean> {
        const retur: kebab.Json[] = [];
        if (!(this._checkInput(this._get, {
            'action': [['', 'remove'], [0, 'Error']]
        }, retur))) {
            return retur;
        }

        const echo = ['<b style="color: red;">In a production environment, please delete the "mod/test.ts" file.</b>'];

        const db = this._get['s'] === 'pgsql' ? lDb.get(this, {
            'service': lDb.ESERVICE.PGSQL,
        }) : lDb.get(this);
        let stmt = await db.query(this._get['s'] === 'pgsql' ?
            'SELECT * FROM "m"."test" LIMIT 1;' :
            'SELECT * FROM `m_test` LIMIT 1;'
        );

        if (!stmt.rows) {
            return [0, this._get['s'] === 'pgsql' ?
                'Failed("m"."test" not found).' :
                'Failed("m_test" not found).'];
        }

        if (this._get['action'] === 'remove') {
            await mTest.removeByWhere(db, [
                ['token', 'LIKE', 'test_%'],
            ], {
                'ctr': this,
                'pre': this._get['s'] === 'pgsql' ? 'm' : undefined,
            });
            return this._location('test/mod-test' + (this._get['s'] === 'pgsql' ? '?s=pgsql' : ''));
        }
        else {
            const time = lTime.stamp();
            const test = mTest.getCreate<mTest>(db, {
                'ctr': this,
                'pre': this._get['s'] === 'pgsql' ? 'm' : undefined,
            });
            test.set({
                'name': 'nam' + lCore.rand(0, 3).toString(),
                'point': { 'x': lCore.rand(0, 99), 'y': lCore.rand(0, 99) },
                'polygon': [
                    { 'x': 1, 'y': 1 },
                    { 'x': 2, 'y': 2 },
                    { 'x': 3, 'y': 3 },
                    { 'x': 1, 'y': 1 },
                ],
                'json': mTest.json({ 'x': { 'y': 'abc' } }),
                'time_add': time,
            });
            const result = await test.create();

            echo.push(`<pre>const time = lTime.stamp();
const test = mTest.getCreate<mTest>(db, {
    'ctr': this
});
test.set({
    'name': 'nam' + lCore.rand(0, 4).toString(),
    'point': { 'x': lCore.rand(0, 99), 'y': lCore.rand(0, 99) },
    'polygon': [
        { 'x': 1, 'y': 1 },
        { 'x': 2, 'y': 2 },
        { 'x': 3, 'y': 3 },
        { 'x': 1, 'y': 1 },
    ],
    'json': mTest.json({ 'x': { 'y': 'abc' } }),
    'time_add': time,
});
const result = await test.create();
JSON.stringify(result));</pre>` + JSON.stringify(result));

            if (result !== true) {
                echo.push(`<p>The new test row was not inserted. The fixed test names and tokens may already be in use;
the cursor demo below reads existing test rows.</p>`);
            }

            echo.push('<pre>JSON.stringify(test.toArray());</pre>' + lText.htmlescape(JSON.stringify(test.toArray())));

            echo.push('<br><br>Test table:');

            stmt = await db.query(this._get['s'] === 'pgsql' ?
                'SELECT * FROM "m"."test" WHERE "token" LIKE \'test_%\' ORDER BY "id" ASC;' :
                'SELECT * FROM `m_test` WHERE `token` LIKE \'test_%\' ORDER BY `id` ASC;'
            );
            this._dbTable(stmt, echo);

            // --- explain ---

            const ls = mTest.where<mTest>(db, [
                ['time_add', '>', time - 60 * 5],
            ], {
                'ctr': this,
                'pre': this._get['s'] === 'pgsql' ? 'm' : undefined,
            });
            const r = await ls.explain();
            echo.push(`<pre>const ls = mTest.where<mTest>(db, [
    ['time_add', '>', time - 60 * 5],
], {
    'ctr': this,
});
const r = await ls.explain();</pre>` + lText.htmlescape(JSON.stringify(r)));

            const r2 = await ls.explain(true);
            echo.push('<pre>ls.explain(true);</pre>');
            if (r2) {
                echo.push('<table style="width: 100%;">');
                for (const k in r2) {
                    const v = r2[k];
                    echo.push('<tr><th>' + lText.htmlescape(k) + '</th><td>' + (v === null ? 'null' : lText.htmlescape((typeof v === 'string' || typeof v === 'number') ? v.toString() : '[object]')) + '</td></tr>');
                }
                echo.push('</table>');
            }
            else {
                echo.push('<div>false</div>');
            }

            // --- 近似总数与游标分页，复用原始筛选，翻页不重复估算 ---
            // --- 固定名称和 token 的测试数据可能已占满，不能依赖本次新增成功或只取最近五分钟 ---

            const isPgsql = db.getService() === lDb.ESERVICE.PGSQL;
            const query = mTest.select<mTest>(db, [
                // --- PG int8 可能超出 Number 精度，投影成文本，排序仍使用原表字段 ---
                isPgsql ? 't.id::text id' : 't.id', 't.name', 't.time_add',
            ], {
                'ctr': this,
                'pre': isPgsql ? 'm' : undefined,
                'alias': 't',
            }).filter([
                ['t.token', 'LIKE', 'test_%'],
                ['t.time_add', '<=', time],
            ]);
            const estimated = await query.totalEstimate();
            echo.push(`<br><b>Approximate total / cursor pagination:</b>
<p>totalEstimate() is PostgreSQL only; false means unavailable, not zero.
The estimate can be inaccurate; use hasMore to decide whether to fetch the next batch.
Keep filters and the ending time fixed while paging. Cursor fields must be non-null and jointly unique;
use a (time_add, id) index for large tables.
This demo includes existing test rows up to the fixed ending time, without a five-minute restriction.</p>
<pre>const isPgsql = db.getService() === lDb.ESERVICE.PGSQL;
const query = mTest.select&lt;mTest&gt;(db, [
    isPgsql ? 't.id::text id' : 't.id', 't.name', 't.time_add',
], {
    'ctr': this,
    'pre': isPgsql ? 'm' : undefined,
    'alias': 't',
}).filter([
    ['t.token', 'LIKE', 'test_%'],
    ['t.time_add', '&lt;=', time],
]);
const estimated = await query.totalEstimate();</pre>
<b>estimated:</b> ${lText.htmlescape(lText.stringifyJson(estimated))}`);

            const first = await query.allCursor(2, {
                'by': ['t.time_add', 't.id'],
                'order': 'DESC',
            });
            echo.push(`<pre>const first = await query.allCursor(2, {
    'by': ['t.time_add', 't.id'],
    'order': 'DESC',
});</pre><b>first:</b><pre>${lText.htmlescape(lText.stringifyJson(first, 4))}</pre>`);
            if (first === false) {
                echo.push('<p>First batch query failed.</p>');
            }
            else if (first.hasMore && first.next) {
                const second = await query.allCursor(2, {
                    'by': ['t.time_add', 't.id'],
                    'order': 'DESC',
                    'cursor': first.next,
                });
                echo.push(`<pre>if (first !== false &amp;&amp; first.hasMore &amp;&amp; first.next) {
    const second = await query.allCursor(2, {
        'by': ['t.time_add', 't.id'],
        'order': 'DESC',
        'cursor': first.next,
    });
}</pre><b>second:</b><pre>${lText.htmlescape(lText.stringifyJson(second, 4))}</pre>`);
                if (second === false) {
                    echo.push('<p>Next batch query failed.</p>');
                }
                else if (second.previous) {
                    const previous = await query.allCursor(2, {
                        'by': ['t.time_add', 't.id'],
                        'order': 'DESC',
                        'cursor': second.previous,
                        'before': true,
                    });
                    echo.push(`<pre>if (second !== false &amp;&amp; second.previous) {
    const previous = await query.allCursor(2, {
        'by': ['t.time_add', 't.id'],
        'order': 'DESC',
        'cursor': second.previous,
        'before': true,
    });
}</pre><b>previous:</b><pre>${lText.htmlescape(lText.stringifyJson(previous, 4))}</pre>
<p>With before: true, rows stay in DESC display order;
hasMore now indicates whether there are more rows before this batch.</p>`);
                }
            }
            else {
                echo.push(`<p>No next batch. The first list already contains the complete result;
its length is the exact total for this query.</p>`);
            }

            let ft = await mTest.one<mTest>(db, [
                ['time_add', '>', '0']
            ], {
                'ctr': this,
                'pre': this._get['s'] === 'pgsql' ? 'm' : undefined,
            });
            echo.push(`<pre>await mTest.one<mTest>(db, [
    ['time_add', '>', '0']
], {
    'ctr': this
});</pre>`);
            if (ft) {
                echo.push('<table style="width: 100%;">');

                echo.push('<tr><th>id</th><td>' + ft.id.toString() + '</td></tr>');
                echo.push('<tr><th>token</th><td>' + ft.token + '</td></tr>');
                echo.push('<tr><th>point</th><td>' + JSON.stringify(ft.point) + '</td></tr>');
                echo.push('<tr><th>polygon</th><td>' + JSON.stringify(ft.polygon) + '</td></tr>');
                echo.push('<tr><th>json</th><td>' + JSON.stringify(ft.json) + '</td></tr>');
                echo.push('<tr><th>time_add</th><td>' + ft.time_add.toString() + '</td></tr>');

                echo.push('</table>');

                // --- 修改 point 值 ---

                ft.set('point', {
                    'x': 20,
                    'y': 20
                });
                await ft.save();
                echo.push(`<pre>ft.set('point', {
    'x': 20,
    'y': 20
});
await ft.save();</pre>`);

                ft = await mTest.find<mTest>(db, ft.id, {
                    'ctr': this,
                    'pre': this._get['s'] === 'pgsql' ? 'm' : undefined,
                });
                if (!ft) {
                    return '';
                }

                echo.push('<table style="width: 100%;">');

                echo.push('<tr><th>id</th><td>' + ft.id.toString() + '</td></tr>');
                echo.push('<tr><th>token</th><td>' + ft.token + '</td></tr>');
                echo.push('<tr><th>point</th><td>' + JSON.stringify(ft.point) + '</td></tr>');
                echo.push('<tr><th>polygon</th><td>' + JSON.stringify(ft.polygon) + '</td></tr>');
                echo.push('<tr><th>json</th><td>' + JSON.stringify(ft.json) + '</td></tr>');
                echo.push('<tr><th>time_add</th><td>' + ft.time_add.toString() + '</td></tr>');

                echo.push('</table>');

                // --- 再次修改 ---

                ft.set({
                    'point': {
                        'x': 40,
                        'y': 40
                    },
                    'polygon': [
                        { 'x': 5, 'y': 1 },
                        { 'x': 6, 'y': 2 },
                        { 'x': 7, 'y': 3 },
                        { 'x': 5, 'y': 1 }
                    ],
                    'json': mTest.json({ 'x': { 'y': 'def' } })
                });
                await ft.save();
                await ft.refresh();
                echo.push(`<pre>ft.set({
    'point': {
        'x': 40,
        'y': 40
    },
    'polygon': [
        { 'x': 5, 'y': 1 },
        { 'x': 6, 'y': 2 },
        { 'x': 7, 'y': 3 },
        { 'x': 5, 'y': 1 }
    ],
    'json': mTest.json({ 'x': { 'y': 'def' } })
});
await ft.save();
await ft.refresh();</pre>`);

                echo.push('<table style="width: 100%;">');

                echo.push('<tr><th>id</th><td>' + ft.id.toString() + '</td></tr>');
                echo.push('<tr><th>token</th><td>' + ft.token + '</td></tr>');
                echo.push('<tr><th>point</th><td>' + JSON.stringify(ft.point) + '</td></tr>');
                echo.push('<tr><th>polygon</th><td>' + JSON.stringify(ft.polygon) + '</td></tr>');
                echo.push('<tr><th>json</th><td>' + JSON.stringify(ft.json) + '</td></tr>');
                echo.push('<tr><th>time_add</th><td>' + ft.time_add.toString() + '</td></tr>');

                echo.push('</table>');
            }
            else {
                echo.push('<div>false</div>');
            }

            echo.push('<br><a href="' + this._config.const.urlBase + 'test/mod-test?action=remove' + (this._get['s'] === 'pgsql' ? '&s=pgsql' : '') + '">Remove all test data</a> | <a href="' + this._config.const.urlBase + 'test">Return</a>');

            return echo.join('') + '<br><br>' + this._getEnd();
        }
    }

    public async modSplit(): Promise<string> {
        const echo = ['<b style="color: red;">In a production environment, please delete "mod/test.ts" and "mod/testdata.ts" files.</b>'];

        const db = lDb.get(this);

        echo.push(`<br><br>Test SQL:<pre>CREATE TABLE \`m_test\` (
    \`id\` INT NOT NULL AUTO_INCREMENT,
    \`token\` CHAR(16) NOT NULL COLLATE 'ascii_bin',
    \`point\` POINT NOT NULL,
    \`time_add\` BIGINT NOT NULL,
    PRIMARY KEY (\`id\`) USING BTREE,
    UNIQUE INDEX \`token\` (\`token\`) USING BTREE,
    INDEX \`time_add\` (\`time_add\`) USING BTREE
) ENGINE=InnoDB COLLATE=utf8mb4_general_ci;
CREATE TABLE \`m_test_data_0\` (
    \`id\` bigint NOT NULL AUTO_INCREMENT,
    \`test_id\` bigint NOT NULL,
    \`content\` varchar(128) COLLATE ascii_bin NOT NULL,
    \`time_add\` bigint NOT NULL,
    PRIMARY KEY (\`id\`)
) ENGINE=InnoDB DEFAULT CHARSET=ascii COLLATE=ascii_bin;</pre>m_test_data_0 - m_test_data_4<br><br>`);

        // --- 操作按钮 ---

        echo.push(`<input type="button" value="Create user" onclick="this.value='Waiting...';fetch('${this._config.const.urlBase}test/mod-split1',{method:'GET',headers:{'Content-Type':'application/x-www-form-urlencoded'}}).then(function(r){window.location.href=window.location.href})">
<input type="button" value="Random post" onclick="this.value='Waiting...';fetch('${this._config.const.urlBase}test/mod-split2',{method:'GET',headers:{'Content-Type':'application/x-www-form-urlencoded'}}).then(function(r){return r.json()}).then(function(j){alert('TESTID:'+j.id+'\\nTABLEINDEX:'+j.index);window.location.href=window.location.href})">`);

        // --- 读取 test 和 test_data 表 ---

        let stmt = await db.query('SELECT * FROM `m_test` ORDER BY `id` DESC LIMIT 0, 20;');
        echo.push('<br><br><b>m_test</b> table:');
        this._dbTable(stmt, echo);

        for (let i = 0; i < 5; ++i) {
            stmt = await db.query('SELECT * FROM `m_test_data_' + i.toString() + '` ORDER BY `id` DESC LIMIT 0, 20;');
            echo.push('<br><b>m_test_data_' + i.toString() + '</b> table:');
            this._dbTable(stmt, echo);
        }

        return echo.join('') + '<br>' + this._getEnd();
    }

    public async modSplit1(): Promise<void> {
        const db = lDb.get(this);

        const test = mTest.getCreate<mTest>(db, {
            'ctr': this
        });
        test.set({
            'name': lCore.random(4),
            'token': lCore.random(lCore.rand(8, 32)),
            'point': {
                'x': 10,
                'y': 10
            },
            'time_add': lTime.stamp()
        });
        await test.create();
    }

    public async modSplit2(): Promise<kebab.Json[]> {
        const db = lDb.get(this);

        const ids: number[] = [];
        const ls = await mTest.select<mTest>(db, ['id'], {
            'ctr': this,
            'index': ['1', '2']
        }).by('time_add').limit(0, 50).all();
        if (ls) {
            for (const item of ls) {
                if (!item.id) {
                    continue;
                }
                ids.push(item.id);
            }
        }
        if (ids.length === 0) {
            return [0, 'The "test" table not found.'];
        }
        const id = ids[lCore.rand(0, ids.length - 1)];

        // --- 一致性 hash ---
        const index = lConsistent.fast(id.toString(), ['0', '1', '2', '3', '4']);

        const testData = mTestData.getCreate<mTestData>(db, {
            'ctr': this,
            'index': index ?? ''
        });
        testData.set({
            'test_id': id,
            'content': lCore.random(lCore.rand(8, 32)),
            'time_add': lTime.stamp()
        });
        await testData.create();

        return [1, { 'id': id, 'index': index }];
    }

    public async modInsert(): Promise<string> {
        const echo = ['<b style="color: red;">In a production environment, please delete "mod/test.ts" and "mod/testdata.ts" files.</b>'];
        const db = lDb.get(this);
        const datas: any[][] = [];
        for (let i = 0; i < 20; ++i) {
            datas.push([
                lCore.rand(100000, 999999),
                lCore.random(16, lCore.RANDOM_LUNS),
                lTime.stamp(),
            ]);
        }
        const res = await mTestData.insert(db, ['test_id', 'content', 'time_add'], datas, {
            'ctr': this,
            'index': '0',
        });
        echo.push('<br><br>Result: ' + JSON.stringify(res));
        return echo.join('') + '<br><br>' + this._getEnd();
    }

    public async modUpsert(): Promise<string> {
        const echo = ['<b style="color: red;">In a production environment, please delete "mod/test.ts" and "mod/testdata.ts" files.</b>'];
        const db = this._get['s'] === 'pgsql' ? lDb.get(this, {
            'service': lDb.ESERVICE.PGSQL,
        }) : lDb.get(this);

        // --- 1. 第一次 Upsert (插入新记录) ---
        echo.push('<b>Test 1: Insert new record (default conflict field)</b><br>');
        const test1 = mTest.getCreate<mTest>(db, {
            'ctr': this,
            'pre': this._get['s'] === 'pgsql' ? 'm' : undefined,
        });
        test1.set({
            'name': lCore.random(4),
            'point': { 'x': 10, 'y': 10 },
            'time_add': lTime.stamp(),
        });
        const res1 = await test1.upsert('name');

        echo.push(`<pre>const test1 = mTest.getCreate(db);
test1.set({
    'name': '${test1.name}',
    'point': { 'x': 10, 'y': 10 },
    'time_add': ${test1.time_add},
});
const res1 = await test1.upsert('name');
</pre>Result: ${res1}<br><br>`);

        let stmt = await db.query(this._get['s'] === 'pgsql' ?
            `SELECT * FROM "m"."test" WHERE "token" LIKE \'test_%\' ORDER BY "id" ASC;` :
            'SELECT * FROM `m_test` WHERE `token` LIKE \'test_%\' ORDER BY `id` ASC;'
        );
        this._dbTable(stmt, echo);

        // --- 2. 第二次 Upsert (更新已有记录) ---
        echo.push('<br><b>Test 2: Update existing record (same name)</b><br>');
        const test2 = mTest.getCreate<mTest>(db, {
            'ctr': this,
            'pre': this._get['s'] === 'pgsql' ? 'm' : undefined,
        });
        test2.set({
            'name': test1.name, // --- 相同的 name ---
            'point': { 'x': 20, 'y': 20 },
            'time_add': lTime.stamp(),
        });
        const res2 = await test2.upsert('name');

        echo.push(`<pre>const test2 = mTest.getCreate(db);
test2.set({
    'name': '${test1.name}',
    'point': { 'x': 20, 'y': 20 },
    'time_add': ${test2.time_add},
});
const res2 = await test2.upsert('name');</pre>Result: ${res2}<br><br>`);

        stmt = await db.query(this._get['s'] === 'pgsql' ?
            `SELECT * FROM "m"."test" WHERE "token" LIKE \'test_%\' ORDER BY "id" ASC;` :
            'SELECT * FROM `m_test` WHERE `token` LIKE \'test_%\' ORDER BY `id` ASC;');
        this._dbTable(stmt, echo);

        // --- 清理测试数据 ---
        await mTest.removeByWhere(db, [
            ['token', 'LIKE', 'test_%']
        ], {
            'ctr': this,
            'pre': this._get['s'] === 'pgsql' ? 'm' : undefined,
        });

        return echo.join('') + '<br>' + this._getEnd();
    }

    public async modUpdateList(): Promise<string> {
        const echo = ['<b style="color: red;">In a production environment, please delete "mod/test.ts" and "mod/testdata.ts" files.</b>'];
        const db = this._get['s'] === 'pgsql' ? lDb.get(this, {
            'service': lDb.ESERVICE.PGSQL,
        }) : lDb.get(this);

        // --- 准备数据 ---
        const time = lTime.stamp();
        const data: any[] = [];
        for (let i = 0; i < 5; ++i) {
            data.push({
                'name': 'ul_' + i,
                'token': 'ul_token_' + i,
                'point': { 'x': i, 'y': i },
                'time_add': time,
            });
        }

        // --- 插入数据 ---
        await mTest.insert(db, ['name', 'token', 'point', 'time_add'], data.map(item => [item.name, item.token, item.point, item.time_add]), {
            'ctr': this,
            'pre': this._get['s'] === 'pgsql' ? 'm' : undefined,
        });

        echo.push('<br><br>Inserted 5 rows.<br><br>');

        // --- 查询插入的数据 ---
        let stmt = await db.query(this._get['s'] === 'pgsql' ?
            `SELECT * FROM "m"."test" WHERE "token" LIKE 'ul_token_%' ORDER BY "id" ASC;` :
            `SELECT * FROM \`m_test\` WHERE \`token\` LIKE 'ul_token_%' ORDER BY \`id\` ASC;`
        );
        this._dbTable(stmt, echo);

        // --- 构造批量更新数据 ---
        // --- 更新 name 和 point ---
        const updateData: Array<Record<string, any>> = [];
        if (stmt.rows) {
            for (let i = 0; i < stmt.rows.length; ++i) {
                const row = stmt.rows[i];
                updateData.push({
                    'id': row.id,
                    'name': 'up_' + i,
                    'point': { 'x': i + 10, 'y': i + 10 }
                });
            }
        }

        // --- 执行批量更新 ---
        const res = await mTest.updateList(db, updateData, 'id', {
            'ctr': this,
            'pre': this._get['s'] === 'pgsql' ? 'm' : undefined,
        });

        echo.push(`<br><b>updateList result:</b> ${lText.stringifyJson(res)}<br><br>`);

        // --- 查询更新后的数据 ---
        stmt = await db.query(this._get['s'] === 'pgsql' ?
            `SELECT * FROM "m"."test" WHERE "token" LIKE 'ul_token_%' ORDER BY "id" ASC;` :
            `SELECT * FROM \`m_test\` WHERE \`token\` LIKE 'ul_token_%' ORDER BY \`id\` ASC;`
        );
        this._dbTable(stmt, echo);

        // --- 清理数据 ---
        await mTest.removeByWhere(db, [
            ['token', 'LIKE', 'ul_token_%']
        ], {
            'ctr': this,
            'pre': this._get['s'] === 'pgsql' ? 'm' : undefined,
        });

        return echo.join('') + '<br>' + this._getEnd();
    }

    public async modContain(): Promise<string> {
        const echo = ['<b style="color: red;">In a production environment, please delete "mod/test.ts" and "mod/testdata.ts" files.</b>'];
        const db = this._get['s'] === 'pgsql' ? lDb.get(this, {
            'service': lDb.ESERVICE.PGSQL,
        }) : lDb.get(this);

        echo.push('<br><br><b>Testing mod.contain with leftJoin and AS clauses:</b><br>');
        const pre = this._get['s'] === 'pgsql' ? 'm' : undefined;
        const index = this._get['s'] === 'pgsql' ? undefined : '0';

        const q1 = mTest.select<mTest>(db, [
            'a.id', 'a.name', 'a.token', 'g.content', 'a.time_add'
        ], {
            'ctr': this,
            'alias': 'a',
            'contain': {
                'key': 'token',
                'list': ['test_0', 'test_3', 'test_10']
            },
            'pre': pre,
        }).leftJoin('test_data g', {
            'a.id': mTest.column('g.test_id')
        }, index).limit(2);

        const rows1 = await q1.allArray();

        echo.push('<b>Case 1: contain.key = token (without prefix)</b>');
        echo.push(`<pre><b>SQL generated:</b>\n<code>${q1.getSql()}</code></pre>`);
        echo.push('<b>Result Data:</b>');
        echo.push(`<pre><code>${lText.stringifyJson(rows1, 4)}</code></pre>`);

        const q2 = mTest.select<mTest>(db, [
            'a.id', 'a.name', 'a.token', 'g.content', 'a.time_add'
        ], {
            'ctr': this,
            'alias': 'a',
            'contain': {
                'key': 'a.token',
                'list': ['test_0', 'test_3', 'test_10']
            },
            'pre': pre,
        }).leftJoin('test_data g', {
            'a.id': mTest.column('g.test_id')
        }, index).limit(2);

        const rows2 = await q2.allArray();

        echo.push('<b>Case 2: contain.key = a.token (with prefix)</b>');
        echo.push(`<pre><b>SQL generated:</b>\n<code>${q2.getSql()}</code></pre>`);
        echo.push('<b>Result Data:</b>');
        echo.push(`<pre><code>${lText.stringifyJson(rows2, 4)}</code></pre>`);

        return echo.join('') + '<br>' + this._getEnd();
    }

    /**
     * --- pgvector 模型示例：展示 _$vectors 自动序列化/解析及 Top-K 检索 ---
     */
    public async modVector(): Promise<string> {
        class mKbChunk extends sMod {

            protected static _$table = 'kb_chunk';

            protected static _$primary = 'id';

            protected static _$partition = ['kb_id'];

            protected static _$vectors = ['embedding'];

            declare public id: number;

            declare public kb_id: number;

            declare public content: string;

            declare public embedding: number[];

        }

        const calls: Array<{ 'type': string; 'sql': string; 'data': kebab.DbValue[]; }> = [];
        const demoDb = {
            getService: (): lDb.ESERVICE => lDb.ESERVICE.PGSQL,
            query: (sql: string, data: kebab.DbValue[] = []): Promise<lDb.IData> => {
                calls.push({ 'type': 'query', 'sql': sql, 'data': data });
                return Promise.resolve({
                    'rows': [
                        {
                            'id': 1,
                            'kb_id': 7,
                            'content': 'Kebab pgvector example',
                            'embedding': '[0.1,0.2,0.3]',
                            'distance': 0.042,
                        },
                    ],
                    'fields': [],
                    'error': null,
                    'result': 1,
                });
            },
            execute: (sql: string, data: kebab.DbValue[] = []): Promise<lDb.IPacket> => {
                calls.push({ 'type': 'execute', 'sql': sql, 'data': data });
                return Promise.resolve({
                    'packet': { 'affected': 1, 'insert': 1 },
                    'fields': [],
                    'error': null,
                    'result': 1,
                });
            },
        } as unknown as lDb.Pool;

        const queryVec = [0.1, 0.2, 0.3];

        // --- 1. 实例写入（声明 _$vectors 后自动按 ::vector 序列化，内存保持 number[]） ---
        const chunk = mKbChunk.getCreate<mKbChunk>(demoDb, { 'ctr': this });
        chunk.set({
            'kb_id': 7,
            'content': 'Kebab pgvector example',
            'embedding': [0.1, 0.2, 0.3],
        });
        await chunk.create();

        // --- 2. 批量写入 ---
        await mKbChunk.insert(demoDb, ['kb_id', 'content', 'embedding'], [
            [7, 'chunk a', [1, 0, 0]],
            [7, 'chunk b', [0, 1, 0]],
        ], { 'ctr': this });

        // --- 3. Top-K 相似度检索（结构化 near()，零手写 SQL，自动复用 $N::vector 占位符） ---
        const rows = await mKbChunk.select<mKbChunk>(demoDb, [
            'id',
            'kb_id',
            'content',
            'embedding',
        ], { 'ctr': this, 'read': true })
            .where({ 'kb_id': 7 })
            .near(queryVec, { 'maxDistance': 0.3 })
            .limit(10)
            .allArray<{
            'id': number;
            'kb_id': number;
            'content': string;
            'embedding': number[];
            'distance': number;
        }>();

        const echo: string[] = [
            '<h3>Mod pgvector Example (PostgreSQL)</h3>',
            '<b>1. Table &amp; HNSW Index SQL (with partition):</b>',
            `<pre>${lText.htmlescape(`CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE kb_chunk (
    id BIGSERIAL,
    kb_id INT NOT NULL,
    content TEXT NOT NULL,
    embedding vector(1536) NOT NULL,
    PRIMARY KEY (kb_id, id)
) PARTITION BY HASH (kb_id);

CREATE INDEX idx_kb_chunk_embedding ON kb_chunk
    USING hnsw (embedding vector_cosine_ops);`)}</pre>`,
            '<b>2. Model Definition &amp; Usage:</b>',
            `<pre>${lText.htmlescape(`export default class mKbChunk extends sMod {
    protected static _$table = 'kb_chunk';
    protected static _$primary = 'id';
    protected static _$partition = ['kb_id'];
    protected static _$vectors = ['embedding'];

    declare public id: number;
    declare public kb_id: number;
    declare public content: string;
    declare public embedding: number[];
}

// Create (auto ::vector)
const chunk = mKbChunk.getCreate<mKbChunk>(db, { 'ctr': ctr });
chunk.set({ 'kb_id': 7, 'content': 'Kebab pgvector example', 'embedding': [0.1, 0.2, 0.3] });
await chunk.create();

// Top-K cosine search (no raw SQL needed)
const rows = await mKbChunk.select<mKbChunk>(db, [
    'id', 'kb_id', 'content', 'embedding',
], { 'ctr': ctr, 'read': true })
    .where({ 'kb_id': 7 })
    .near(queryVec, { 'maxDistance': 0.3 })
    .limit(10)
    .allArray();

// Or specify column & metric explicitly:
// .near('embedding', queryVec, { 'metric': lSql.EVECTOR.L2, 'as': 'distance' })`)}</pre>`,
            '<b>3. Generated SQL &amp; Bound Params:</b>',
            `<pre>${lText.htmlescape(lText.stringifyJson(calls, 4))}</pre>`,
            '<b>4. Parsed Query Result (embedding auto-parsed to number[]):</b>',
            `<pre>${lText.htmlescape(lText.stringifyJson(rows, 4))}</pre>`,
        ];
        return echo.join('') + '<br>' + this._getEnd();
    }

    public captchaFastbuild(): string {
        return lCaptcha.get(400, 100).getBuffer();
    }

    public captchaBase64(): string {
        const echo = [`<pre>const cap = lCaptcha.get(400, 100);
const phrase = cap.getPhrase();
const base64 = cap.getBase64();</pre>phrase:`];
        const cap = lCaptcha.get(400, 100);
        const phrase = cap.getPhrase();
        const base64 = cap.getBase64();
        echo.push('<pre>' + phrase + '</pre>');

        echo.push('base64:');
        echo.push('<pre style="white-space: pre-wrap; word-wrap: break-word; overflow-y: auto; max-height: 200px;">' + base64 + '</pre>');

        echo.push('&lt;img src="&lt;?php echo $base64 ?&gt;" style="width: 200px; height: 50px;"&gt;');
        echo.push('<pre><img alt="captcha" src="' + base64 + '" style="width: 200px; height: 50px;"></pre>');

        return echo.join('') + this._getEnd();
    }

    public coreRandom(): string {
        return '<pre>lCore.random(16, lCore.RANDOM_LUNS);</pre>' + lText.htmlescape(lCore.random(16, lCore.RANDOM_LUNS)) +
            '<pre>lCore.random(4, lCore.RANDOM_V);</pre>' + lText.htmlescape(lCore.random(4, lCore.RANDOM_V)) +
            '<pre>lCore.random(8, lCore.RANDOM_N, \'0349\');</pre>' + lText.htmlescape(lCore.random(8, lCore.RANDOM_N, '0349')) +
            '<pre>lCore.random(8, lCore.RANDOM_LNU);</pre>' + lText.htmlescape(lCore.random(8, lCore.RANDOM_LUN)) +
            '<pre>lCore.random(16, lCore.RANDOM_LNU);</pre>' + lText.htmlescape(lCore.random(16, lCore.RANDOM_LUN)) +
            '<br><br>' + this._getEnd();
    }

    public coreRand(): string {
        const counts = [0, 0, 0];
        for (let i = 0; i < 10000; ++i) {
            ++counts[lCore.rand(0, 2)];
        }
        return '<pre>lCore.rand(1.2, 7.1, 1);</pre>' + lCore.rand(1.2, 7.1, 1).toString() +
            '<pre>lCore.rand(1.2, 7.1, 5);</pre>' + lCore.rand(1.2, 7.1, 5).toString() +
            '<pre>lCore.rand(1.298, 7.1891, 2);</pre>' + lCore.rand(1.298, 7.1891, 2).toString() +
            `<br><br>lCore.rand(0, 2) distribution (10000 runs): 0=${counts[0]}, 1=${counts[1]}, 2=${counts[2]}` +
            '<br><br>' + this._getEnd();
    }

    public coreConvert62(): string {
        return '<pre>lCore.convert62(10);</pre>' + lCore.convert62(10) +
            '<pre>lCore.convert62(100);</pre>' + lCore.convert62(100) +
            '<pre>lCore.convert62(1992199519982001n);</pre>' + lCore.convert62(1992199519982001n) +
            '<pre>lCore.convert62(9223372036854770000n);</pre>' + lCore.convert62(9223372036854770000n) +
            '<pre>lCore.convert62(9223372036854775807n);</pre>' + lCore.convert62(9223372036854775807n) +

            '<pre>lCore.unconvert62(\'a\');</pre>' + lCore.unconvert62('a').toString() +
            '<pre>lCore.unconvert62(\'100\');</pre>' + lCore.unconvert62('100').toString() +
            '<pre>lCore.unconvert62(\'zzz\');</pre>' + lCore.unconvert62('zzz').toString() +
            '<pre>lCore.unconvert62(\'ZZZ\');</pre>' + lCore.unconvert62('ZZZ').toString() +
            '<pre>lCore.unconvert62(\'97HMXKQql\');</pre>' + lCore.unconvert62('97HMXKQql').toString() +
            '<pre>lCore.unconvert62(\'aZl8N0y57gs\');</pre>' + lCore.unconvert62('aZl8N0y57gs').toString() +
            '<pre>lCore.unconvert62(\'aZl8N0y58M7\');</pre>' + lCore.unconvert62('aZl8N0y58M7').toString() +
            '<br><br>' + this._getEnd();
    }

    public corePurify(): string {
        const html = `<html>
    <head>
        <title>Title</title>
    </head>
    <body>
        <!-- h1 -->
        <h1>Hello</h1>
        <h2>World</h2>
        <div>// abc</div>
        <script>
        // --- test ---
        if (a) {
           alert('zzz');
        }
        /* --- test 2 --- */
        if (b) {
           alert('zzz');
        }
        </script>
    </body>
</html>`;
        return '<pre>lCore.purify(`' + lText.htmlescape(html) + '`);</pre>' + lText.htmlescape(lCore.purify(html)) + '<br><br>' + this._getEnd();
    }

    public coreChecktype(): string {
        const type1 = {
            'a': '1',
            'b': 0,
            'c': false,
            'd': {
                'e': 0,
                'f': false,
                'g': [
                    {
                        'h': 0
                    }
                ]
            }
        };
        const type2 = [
            {
                'a': '',
                'b': '1',
                'c': /^a.c$/
            }
        ];
        const o1 = 0;
        const o2 = {
            'a': '',
            'b': ''
        };
        const o3 = [{
            'a': '',
            'b': 'ok',
            'c': 'acd'
        }];
        const o4 = {
            'a': 'aaa',
            'b': 21424,
            'c': true,
            'd': {
                'e': 0,
                'f': false,
                'g': 'ok'
            }
        };
        const o5 = {
            'a': 'aaa',
            'b': 21424,
            'c': true,
            'd': {
                'e': 0,
                'f': false,
                'g': [
                    {
                        'x': 'ok'
                    }
                ]
            }
        };
        const o6 = {
            'a': 'aaa',
            'b': 21424,
            'c': true,
            'd': {
                'e': 0,
                'f': false,
                'g': [
                    {
                        'h': 138
                    }
                ]
            }
        };
        const o7 = [
            {
                'a': '',
                'b': 'ok'
            },
            {
                'a': '',
                'b': 'ok2'
            },
            {
                'a': '',
                'b': 0
            }
        ];
        const o8 = [{
            'a': '',
            'b': 'ok',
            'c': 'abc'
        }];
        return `type1:<pre>${JSON.stringify(type1)}</pre>
type2:<pre>${JSON.stringify(type2)}</pre>
o1:<pre>${JSON.stringify(o1)}</pre>
lCore.checkType(o1, type1): ${lCore.checkType(o1, type1)}<br>
lCore.checkType(o1, type2): ${lCore.checkType(o1, type2)}<br><br>
o2:<pre>${JSON.stringify(o2)}</pre>
lCore.checkType(o2, type1): ${lCore.checkType(o2, type1)}<br>
lCore.checkType(o2, type2): ${lCore.checkType(o2, type2)}<br><br>
o3:<pre>${JSON.stringify(o3)}</pre>
lCore.checkType(o3, type1): ${lCore.checkType(o3, type1)}<br>
lCore.checkType(o3, type2): ${lCore.checkType(o3, type2)}<br><br>
o4:<pre>${JSON.stringify(o4)}</pre>
lCore.checkType(o4, type1): ${lCore.checkType(o4, type1)}<br>
lCore.checkType(o4, type2): ${lCore.checkType(o4, type2)}<br><br>
o5:<pre>${JSON.stringify(o5)}</pre>
lCore.checkType(o5, type1): ${lCore.checkType(o5, type1)}<br>
lCore.checkType(o5, type2): ${lCore.checkType(o5, type2)}<br><br>
o6:<pre>${JSON.stringify(o6)}</pre>
lCore.checkType(o6, type1): ${lCore.checkType(o6, type1)}<br>
lCore.checkType(o6, type2): ${lCore.checkType(o6, type2)}<br><br>
o7:<pre>${JSON.stringify(o7)}</pre>
lCore.checkType(o7, type1): ${lCore.checkType(o7, type1)}<br>
lCore.checkType(o7, type2): ${lCore.checkType(o7, type2)}<br><br>
o8:<pre>${JSON.stringify(o8)}</pre>
lCore.checkType(o8, type1): ${lCore.checkType(o8, type1)}<br>
lCore.checkType(o8, type2): ${lCore.checkType(o8, type2)}
<br><br>${this._getEnd()}`;
    }

    public coreCheckschema(): string {
        const schema = {
            'type': 'object',
            'properties': {
                'foo': { 'type': 'integer' },
                'bar': { 'type': 'string' }
            },
            'required': ['foo'],
            'additionalProperties': false
        };
        const o1 = { 'foo': 1, 'bar': 'abc' };
        const o2 = { 'foo': '1', 'bar': 'abc' };
        const o3 = { 'bar': 'abc' };
        const o4 = { 'foo': 1, 'bar': 'abc', 'baz': 1 };

        return `schema:<pre>${JSON.stringify(schema, null, 2)}</pre>
o1:<pre>${JSON.stringify(o1)}</pre>
lCore.checkSchema(o1, schema): ${lCore.checkSchema(o1, schema)}<br><br>
o2:<pre>${JSON.stringify(o2)}</pre>
lCore.checkSchema(o2, schema): ${lCore.checkSchema(o2, schema)}<br><br>
o3:<pre>${JSON.stringify(o3)}</pre>
lCore.checkSchema(o3, schema): ${lCore.checkSchema(o3, schema)}<br><br>
o4:<pre>${JSON.stringify(o4)}</pre>
lCore.checkSchema(o4, schema): ${lCore.checkSchema(o4, schema)}
<br><br>${this._getEnd()}`;
    }

    public coreMuid(): string {
        const ac = lText.isTruthy(this._get['ac']) ? this._get['ac'] : '';

        const echo = [
            '<a href="' + this._config.const.urlBase + 'test/core-muid">Default</a> | ' +
            '<a href="' + this._config.const.urlBase + 'test/core-muid?ac=big">Big</a> | ' +
            '<a href="' + this._config.const.urlBase + 'test">Return</a>'
        ];

        if (ac === '') {
            let muid = lCore.muid(this);
            echo.push('<pre>lCore.muid(this);</pre>' + muid + ' (' + muid.length.toString() + ')');

            muid = lCore.muid(this);
            echo.push('<pre>lCore.muid(this);</pre>' + muid + ' (' + muid.length.toString() + ')');

            muid = lCore.muid(this, { 'bin': false });
            echo.push(`<pre>lCore.muid(this, { 'bin': false });</pre>` + muid + ' (' + muid.length.toString() + ')');

            muid = lCore.muid(this, { 'len': 16 });
            echo.push(`<pre>lCore.muid(this, { 'len': 16 });</pre>` + muid + ' (' + muid.length.toString() + ')');

            muid = lCore.muid(this, { 'len': 16, 'bin': false });
            echo.push(`<pre>lCore.muid(this, { 'len': 16, 'bin': false });</pre>` + muid + ' (' + muid.length.toString() + ')');

            muid = lCore.muid(this, { 'insert': 'Aa', 'len': 32 });
            echo.push(`<pre>lCore.muid(this, { 'insert': 'Aa', 'len': 32 });</pre>` + muid + ' (' + muid.length.toString() + ')');

            muid = lCore.muid(this, { 'key': 'M' });
            echo.push(`<pre>lCore.muid(this, { 'key': 'M' });</pre>` + muid + ' (' + muid.length.toString() + ')');

            echo.push('<br><br>');
        }
        else {
            const parr: string[] = [];
            const oarr: string[] = [];
            for (let i = 0; i < 30000; ++i) {
                const muid = lCore.muid(this, { 'insert': '0' });
                const sp = oarr.indexOf(muid);
                if (sp > -1) {
                    parr.push(muid + '[' + sp.toString() + ']' + oarr[sp]);
                    continue;
                }
                oarr.push(muid);
            }
            echo.push(`<pre>
const parr: string[] = [];
const oarr: string[] = [];
for (let i = 0; i < 30000; ++i) {
    const muid = lText.muid(this);
    const sp = oarr.indexOf(muid);
    if (sp > -1) {
        parr.push(muid + '[' + sp.toString() + ']' + oarr[sp]);
        continue;
    }
    oarr.push(muid);
}</pre>parr length: ${parr.length}<br>oarr length: ${oarr.length}<br><br>parr:<pre>${JSON.stringify(parr)}</pre>oarr:<pre>${JSON.stringify(oarr.slice(0, 100)).slice(0, -1)}...</pre>`);
        }

        return echo.join('') + this._getEnd();
    }

    public coreIplimit(): string {
        const v6 = '2001:db8:85a3:8d3:1319:8a2e:370:7348';
        return '<pre>lCore.ipLimit(\'192.168.1.100\');</pre>' + lCore.ipLimit('192.168.1.100') +
            '<pre>lCore.ipLimit(\'2001:db8:85a3:8d3:1319:8a2e:370:7348\');</pre>' + lCore.ipLimit(v6) +
            '<pre>lCore.ipLimit(\'2001:db8:85a3:8d3:1319:8a2e:370:7348\', 48);</pre>' + lCore.ipLimit(v6, 48) +
            '<pre>lCore.ipLimit(\'2001:db8:85a3:8d3:1319:8a2e:370:7348\', 56);</pre>' + lCore.ipLimit(v6, 56) +
            '<pre>lCore.ipLimit(\'2001:db8:85a3:8d3:1319:8a2e:370:7348\', 128);</pre>' + lCore.ipLimit(v6, 128) +
            '<pre>lCore.ipLimit(\'::1\');</pre>' + lCore.ipLimit('::1') +
            '<pre>lCore.ipLimit(\'\');</pre>' + JSON.stringify(lCore.ipLimit('')) +
            '<br><br>' + this._getEnd();
    }

    public coreRealiplimit(): string {
        return '<pre>lCore.realIP(this);</pre>' + lCore.realIP(this) +
            '<pre>lCore.realIPLimit(this);</pre>' + lCore.realIPLimit(this) +
            '<pre>lCore.realIPLimit(this, \'\', 48);</pre>' + lCore.realIPLimit(this, '', 48) +
            '<pre>lCore.realIPLimit(this, \'\', 56);</pre>' + lCore.realIPLimit(this, '', 56) +
            '<br><br>' + this._getEnd();
    }

    public async coreGetlog(): Promise<string> {
        const path = lTime.format(null, 'Y/m/d/H');
        const log = await lCore.getLog({
            'hostname': this._config.const.hostname,
            'path': path,
            'fend': '-visit',
        });
        const echo: string[] = [];
        echo.push(`total: ${log ? log.total : 0}<br><table style="width: 100%;">`);
        if (log) {
            echo.push('<tr><th>TIME</th><th>UNIX</th><th>URL</th><th>COOKIE</th><th>SESSION</th><th>USER_AGENT</th><th>REALIP</th><th>CFIP</th><th>XIP</th><th>OS</th><th>PROCESS</th><th>MESSAGE</th></tr>');
            for (const row of log.list) {
                echo.push('<tr>');
                if (Array.isArray(row)) {
                    // --- csv 格式：string[] ---
                    for (const item of row) {
                        echo.push('<td>' + lText.htmlescape(item) + '</td>');
                    }
                }
                else {
                    // --- jsonl 格式：object ---
                    const r = row as Record<string, any>;
                    for (const val of [
                        r.time, r.unix, r.url,
                        r.cookie, r.session, r.userAgent, r.realIp, r.cfIp, r.xIp, r.osMem, r.procMem, r.message
                    ]) {
                        echo.push('<td>' + lText.htmlescape(typeof val === 'string' ? val : lText.stringifyJson(val) ?? '') + '</td>');
                    }
                }
                echo.push('</tr>');
            }
        }
        else {
            echo.push('<tr><th>' + JSON.stringify(log) + '</th></tr>');
        }
        echo.push('</table>');
        return echo.join('') + '<br>' + this._getEnd();
    }

    public async coreLs(): Promise<string> {
        const echo: string[] = [
            './'
        ];
        const list = await lCore.ls({
            'path': './',
        });
        echo.push('<table style="width: 100%;">');
        for (const item of list) {
            echo.push('<tr>');
            echo.push('<td>' + lText.htmlescape(item.name) + '</td>');
            echo.push('<td>isDirectory:' + (item.isDirectory ? 'true' : 'false') + '</td>');
            echo.push('<td>isFile:' + (item.isFile ? 'true' : 'false') + '</td>');
            echo.push('<td>isSymbolicLink:' + (item.isSymbolicLink ? 'true' : 'false') + '</td>');
            echo.push('</tr>');
        }
        echo.push('</table>');
        // --- source/ ---
        echo.push('source/');
        const list2 = await lCore.ls({
            'path': 'source/',
        });
        echo.push('<table style="width: 100%;">');
        for (const item of list2) {
            echo.push('<tr>');
            echo.push('<td>' + lText.htmlescape(item.name) + '</td>');
            echo.push('<td>isDirectory:' + (item.isDirectory ? 'true' : 'false') + '</td>');
            echo.push('<td>isFile:' + (item.isFile ? 'true' : 'false') + '</td>');
            echo.push('<td>isSymbolicLink:' + (item.isSymbolicLink ? 'true' : 'false') + '</td>');
            echo.push('</tr>');
        }
        echo.push('</table>');
        return echo.join('') + '<br>' + this._getEnd();
    }

    /**
     * --- 在独立临时目录测试文件覆盖，或清理本示例的测试结果 ---
     * @returns 测试或清理结果页面
     */
    public async coreUpdatecode(): Promise<string> {
        if (this._get['action'] === 'clear') {
            const cleared = await clearUpdatecodeTest(kebab.ROOT_CWD);
            return (cleared ? 'Test files cleared.' : 'Failed to clear test files.') + '<br><br>' + this._getEnd();
        }
        const zip = `${this._config.const.dataPath}test.zip`;
        const to = await prepareUpdatecodeTest(kebab.ROOT_CWD);
        if (to === false) {
            return 'Failed to prepare test files.<br><br>' + this._getEnd();
        }
        const echo: string[] = [
            `zip: ${zip}<br>
to: ${to}`
        ];
        const list = await lCore.updateCode(zip, to, undefined, false, true);
        echo.push(`<pre>const list = await lCore.updateCode(zip, to, undefined, false, true);</pre>${lText.htmlescape(lText.stringifyJson(list))}`);
        echo.push(`<br><a href="${this._config.const.urlBase}test/core-updatecode?action=clear">clear</a>`);
        return echo.join('') + '<br><br>' + this._getEnd();
    }

    public async coreReload(): Promise<string> {
        const list = await lCore.sendReload();
        return `The reload request has been sent, please review the console.<br>Hosts: ${JSON.stringify(list)}<br><br>` + this._getEnd();
    }

    public async coreRestart(): Promise<string> {
        const list = await lCore.sendRestart();
        return `The restart request has been sent, please review the console.<br>Hosts: ${JSON.stringify(list)}<br><br>` + this._getEnd();
    }

    public async coreStop(): Promise<string> {
        const list = await lCore.sendStop();
        return `The stop request has been sent, please review the console.<br>Hosts: ${lText.stringifyJson(list)}<br><br>` + this._getEnd();
    }

    public async corePm2(): Promise<string> {
        const name = this._get['name'] ?? '';
        const action = (this._get['action'] ?? 'restart') as lCore.TPm2Action;
        if (!name) {
            return 'Please provide the PM2 process name via ?name=xxx&action=restart<br>action: start, stop, restart (default: restart)<br><br>' + this._getEnd();
        }
        if (action !== 'start' && action !== 'stop' && action !== 'restart') {
            return 'Invalid action. Must be: start, stop, restart<br><br>' + this._getEnd();
        }
        const list = await lCore.sendPm2(name, action);
        return `PM2 ${action} request has been sent for "${name}".<br>Hosts: ${JSON.stringify(list)}<br><br>` + this._getEnd();
    }

    public async coreNpm(): Promise<any> {
        // --- 创建一个临时目录 ---
        const path = kebab.ROOT_CWD + 'temp_npm_test/';
        await lFs.mkdir(path);
        // --- 创建一个 package.json ---
        await lFs.putContent(path + 'package.json', JSON.stringify({
            'name': 'temp-npm-test',
            'version': '1.0.0',
            'dependencies': {
                'is-number': '^7.0.0'
            }
        }));

        const list = await lCore.sendNpm(path);
        return `NPM request has been sent.<br>Hosts: ${JSON.stringify(list)}<br><br>` + this._getEnd();
    }

    public async coreGlobal(): Promise<string> {
        const ts = lTime.stamp().toString();
        const echo = [
            `<pre>lCore.global.tglobal</pre>`,
            lCore.global.tglobal === undefined ? 'undefined' : JSON.stringify(lCore.global.tglobal),
            `<pre>lCore.setGlobal('tglobal', 'ts:${ts}');</pre>`
        ];
        await lCore.setGlobal('tglobal', 'ts:' + ts);
        await lCore.sleep(50);
        echo.push(JSON.stringify(lCore.global.tglobal));

        return echo.join('') + '<br><br>' + this._getEnd();
    }

    public async crypto(): Promise<string> {
        const echo = ['<b>AES-256-ECB:</b>'];

        const key = 'testkeyatestkeyatestkeyatestkeya';
        let text = lCrypto.aesEncrypt('Original text', key);
        echo.push(`<pre>const key = 'testkeyatestkeyatestkeyatestkeya';
const text = lCrypto.aesEncrypt('Original text', key);
JSON.stringify(text);</pre>${JSON.stringify(text)}`);

        let orig = lCrypto.aesDecrypt(lText.logicalOr(text, ''), key);
        echo.push(`<pre>let orig = lCrypto.aesDecrypt(lText.logicalOr(text, ''), key);
JSON.stringify(orig);</pre>${JSON.stringify(orig)}`);

        orig = lCrypto.aesDecrypt(lText.logicalOr(text, ''), 'otherKey');
        echo.push(`<pre>orig = lCrypto.aesDecrypt(lText.logicalOr(text, ''), 'otherKey');
JSON.stringify(orig);</pre>${JSON.stringify(orig)}`);

        // ----------

        echo.push('<br><br><b>AES-256-CFB:</b>');

        const iv = 'iloveuiloveuilov';
        text = lCrypto.aesEncrypt('Original text', key, iv);
        echo.push(`<pre>const iv = 'iloveuiloveuilov';
text = lCrypto.aesEncrypt('Original text', key, iv);
JSON.stringify(text);</pre>${JSON.stringify(text)}`);

        orig = lCrypto.aesDecrypt(lText.logicalOr(text, ''), key, iv);
        echo.push(`<pre>orig = lCrypto.aesDecrypt(lText.logicalOr(text, ''), key, iv);
JSON.stringify(orig);</pre>${JSON.stringify(orig)}`);

        orig = lCrypto.aesDecrypt(lText.logicalOr(text, ''), key, 'otherIv');
        echo.push(`<pre>orig = lCrypto.aesDecrypt(lText.logicalOr(text, ''), key, 'otherIv');
orig ? 'true' : 'false';</pre>${orig ? 'true' : 'false'}`);

        // ----------

        echo.push('<br><br><b>AES-256-CBC:</b>');

        text = lCrypto.aesEncrypt('Original text', key, iv, lCrypto.AES_256_CBC);
        echo.push(`<pre>const key = 'testkeyatestkeyatestkeyatestkeya';
text = lCrypto.aesEncrypt('Original text', key, iv, lCrypto.AES_256_CBC);
JSON.stringify(text);</pre>${JSON.stringify(text)}`);

        orig = lCrypto.aesDecrypt(lText.logicalOr(text, ''), key, iv, lCrypto.AES_256_CBC);
        echo.push(`<pre>orig = lCrypto.aesDecrypt(lText.logicalOr(text, ''), key, iv, lCrypto.AES_256_CBC);
JSON.stringify(orig);</pre>${JSON.stringify(orig)}`);

        orig = lCrypto.aesDecrypt(lText.logicalOr(text, ''), key, 'otherIv', lCrypto.AES_256_CBC);
        echo.push(`<pre>orig = lCrypto.aesDecrypt(lText.logicalOr(text, ''), key, 'otherIv', lCrypto.AES_256_CBC);
JSON.stringify(orig);</pre>${JSON.stringify(orig)}`);

        // --- gcm ---

        echo.push('<br><br><b>AES-256-GCM (TEXT):</b>');

        text = lCrypto.gcmEncrypt('Original text', key);
        echo.push(`<pre>const key = 'testkeyatestkeyatestkeyatestkeya';
text = lCrypto.gcmEncrypt('Original text', key);
JSON.stringify(text);</pre>${lText.htmlescape(JSON.stringify(text))}`);

        orig = lCrypto.gcmDecrypt(lText.logicalOr(text, ''), key);
        echo.push(`<pre>orig = lCrypto.gcmDecrypt(lText.logicalOr(text, ''), key);
JSON.stringify(orig);</pre>${JSON.stringify(orig)}`);

        echo.push('<br><br><b>AES-256-GCM (BUFFER):</b>');

        const buffer = lCrypto.gcmEncrypt(Buffer.from('Original text'), key, 'buffer');
        echo.push(`<pre>const key = 'testkeyatestkeyatestkeyatestkeya';
const buffer = lCrypto.gcmEncrypt(Buffer.from('Original text'), key);
console.log(buffer);</pre>${buffer ? lText.htmlescape(lText.stringifyBuffer(buffer)) : 'false'}`);

        const origBuffer = lCrypto.gcmDecrypt(lText.isTruthy(buffer) ? buffer : Buffer.from(''), key, 'buffer');
        echo.push(`<pre>const origBuffer = lCrypto.gcmDecrypt(buffer || Buffer.from(''), key, 'buffer');
console.log(origBuffer);</pre>${origBuffer ? lText.htmlescape(lText.stringifyBuffer(origBuffer)) : 'false'}
<pre>JSON.stringify(origBuffer ? origBuffer.toString() : false);</pre>${JSON.stringify(origBuffer ? origBuffer.toString() : false)}`);

        // ----------

        echo.push('<br><br><b>EC:</b>');

        const res = await lCrypto.generateKeyPair('ec', {
            'namedCurve': 'sm2',
            'privateKeyEncoding': {
                'type': 'sec1'
            }
        });
        echo.push(`<pre>const res = lCrypto.generateKeyPair('ec', {
    'namedCurve': 'sm2',
    'privateKeyEncoding': {
        'type': 'sec1'
    }
});
JSON.stringify(res);</pre>${JSON.stringify(res)}`);

        const sign = lCrypto.sign('Hello MAIYUN.NET', res.private, 'base64', 'sm3');
        echo.push(`<pre>const sign = lCrypto.sign('Hello MAIYUN.NET', res.private, 'base64', 'sm3');
JSON.stringify(sign);</pre>${JSON.stringify(sign)}`);

        const r = lCrypto.verify('Hello MAIYUN.NET', res.public, Buffer.from(sign, 'base64'), 'sm3');
        echo.push(`<pre>const r = lCrypto.verify('Hello MAIYUN.NET', res.public, Buffer.from(sign, 'base64'), 'sm3');
JSON.stringify(r);</pre>${JSON.stringify(r)}`);

        return echo.join('') + '<br><br>' + this._getEnd();
    }

    public async db(): Promise<kebab.Json> {
        const echo = [(Math.round(this._getRunTime() * 10000000) / 10000).toString()];

        const db = lDb.get(this, {
            'service': this._get['s'] === 'pgsql' ? lDb.ESERVICE.PGSQL : lDb.ESERVICE.MYSQL,
        });

        // --- 先获取 test 表的情况 ---
        let sql = this._get['s'] === 'pgsql' ? 'SELECT * FROM "m"."test" ORDER BY "id" DESC LIMIT 10;' : 'SELECT * FROM `m_test` ORDER BY `id` DESC LIMIT 10;';
        let sql2 = '';
        let stmt = await db.query(sql);
        if (!stmt.rows) {
            return [0, stmt.error ? (stmt.error.message + '(' + stmt.error.errno.toString() + ')') : 'Failed("m_test" not found).'];
        }

        echo.push(`<pre>const db = lDb.get(this);
const stmt = await db.query('${sql}');</pre>`);

        this._dbTable(stmt, echo);

        echo.push('<br>ms: ' + (Math.round(this._getRunTime() * 10000000) / 10000).toString());

        // --- 插入 test-token 的条目 ---
        const time = lTime.stamp().toString();
        let name = lCore.random(4);
        sql = this._get['s'] === 'pgsql' ?
            `INSERT INTO "m"."test" ("name", "token", "point", "time_add") VALUES ('${name}', 'test-token', '(1, 2)'::point, '${time}');` :
            'INSERT INTO `m_test` (`name`, `token`, `point`, `time_add`) VALUES (\'' + name + '\', \'test-token\', ST_POINTFROMTEXT(\'POINT(10 10)\'), \'' + time + '\');';
        let exec = await db.execute(sql);
        let ms = (Math.round(this._getRunTime() * 10000000) / 10000).toString();
        let insert: number = 0;
        if (exec.error?.errno === 1062) {
            sql2 = this._get['s'] === 'pgsql' ?
                `SELECT * FROM "m"."test" WHERE "token" = 'test-token';` :
                'SELECT * FROM `m_test` WHERE `token` = \'test-token\';';
            insert = (await db.query(sql2)).rows?.[0].id ?? 0;
            ms += ', ' + (Math.round(this._getRunTime() * 10000000) / 10000).toString();
        }
        else {
            insert = exec.packet?.insert ?? 0;
        }

        echo.push(`<pre>const time = lTime.stamp().toString();
const exec = await db.execute('${sql}');
let insert: number = 0;
if (exec.error?.errno === 1062) {
    insert = (await db.query('${sql2}')).rows?.[0].id ?? 0;
}
else {
    insert = exec.packet?.insertId ?? 0;
}</pre>
exec: ${JSON.stringify(exec)}<br>
insert: ${JSON.stringify(insert)}<br>
errno: ${JSON.stringify(exec.error?.errno)}<br>
error: ${JSON.stringify(exec.error)}<br>
ms: ${ms}<br><br>`);

        // --- 获取最近的一条 ---
        sql = this._get['s'] === 'pgsql' ?
            `SELECT * FROM "m"."test" ORDER BY "id" DESC LIMIT 1;` :
            'SELECT * FROM `m_test` ORDER BY `id` DESC LIMIT 1;';
        stmt = await db.query(sql);
        this._dbTable(stmt, echo);

        // --- 再次插入 test-token 的条目 ---
        name = lCore.random(4);
        sql = this._get['s'] === 'pgsql' ?
            `INSERT INTO "m"."test" ("name", "token", "point", "time_add") VALUES ('${name}', 'test-token', '(10, 10)'::point, '${time}');` :
            'INSERT INTO `m_test` (`name`, `token`, `point`, `time_add`) VALUES (\'' + name + '\', \'test-token\', ST_POINTFROMTEXT(\'POINT(10 10)\'), \'' + time + '\');';
        exec = await db.execute(sql);
        insert = exec.packet?.insert ?? 0;
        echo.push(`<pre>exec = await db.execute('${sql}');
insert = exec.packet?.insert ?? 0;</pre>
exec: ${JSON.stringify(exec)}<br>
insert: ${JSON.stringify(insert)}<br>
errno: ${JSON.stringify(exec.error?.errno)}<br>
error: ${JSON.stringify(exec.error)}<br>
ms: ${(Math.round(this._getRunTime() * 10000000) / 10000).toString()}<br>`);

        // --- 显示近 10 条 ---
        sql = this._get['s'] === 'pgsql' ?
            'SELECT * FROM "m"."test" ORDER BY "id" DESC LIMIT 10;' :
            'SELECT * FROM `m_test` ORDER BY `id` DESC LIMIT 10;';
        stmt = await db.query(sql);
        this._dbTable(stmt, echo);

        // --- explain 开始 ---
        sql = this._get['s'] === 'pgsql' ?
            'EXPLAIN SELECT * FROM "m"."test" LIMIT 10;' :
            'EXPLAIN SELECT * FROM `m_test` LIMIT 10;';
        stmt = await db.query(sql);
        echo.push(`<pre>stmt = await db.query('${sql}');</pre>`);
        this._dbTable(stmt, echo);

        echo.push('<br>ms: ' + (Math.round(this._getRunTime() * 10000000) / 10000).toString());

        // --- 删除测试添加的 token ---
        sql = this._get['s'] === 'pgsql' ?
            `DELETE FROM "m"."test" WHERE "token" = 'test-token';` :
            'DELETE FROM `m_test` WHERE `token` = \'test-token\';';
        exec = await db.execute(sql);
        echo.push(`<pre>exec = await db.execute('${sql}');</pre>
exec: ${JSON.stringify(exec)}<br><br>`);

        sql = this._get['s'] === 'pgsql' ?
            'SELECT * FROM "m"."test" ORDER BY "id" DESC LIMIT 10;' :
            'SELECT * FROM `m_test` ORDER BY `id` DESC LIMIT 10;';
        stmt = await db.query(sql);
        this._dbTable(stmt, echo);

        return echo.join('') + '<br>queries: ' + db.getQueries().toString() + '<br>' + this._getEnd();
    }

    /**
     * --- 数据库读写分离测试 ---
     */
    public async dbRead(): Promise<string> {
        const echo: string[] = [];
        const isPgsql = this._get['s'] === 'pgsql';
        const service = isPgsql ? 'PGSQL' : 'MYSQL';
        const db = lDb.get(this, {
            'service': isPgsql ? lDb.ESERVICE.PGSQL : lDb.ESERVICE.MYSQL,
        });
        const sql = isPgsql ?
            'SELECT * FROM "m"."test" ORDER BY "id" DESC LIMIT 10;' :
            'SELECT * FROM `m_test` ORDER BY `id` DESC LIMIT 10;';
        const config = this._config;
        const readCfg = config.db[service]?.read;
        const readHosts = (Array.isArray(readCfg) ? readCfg : (readCfg ? [readCfg] : []))
            .map(item => item.host)
            .filter((host): host is string => Boolean(host));

        echo.push('<b>DB Read Separation Test</b><hr>');
        echo.push(`<pre>const db = lDb.get(this, { 'service': lDb.ESERVICE.${service} });
const stmt = await db.query('${sql}', [], { 'read': true });</pre>`);
        echo.push(`Service: ${service}`);
        echo.push(`<br>Default host: ${config.db[service]?.default?.host ?? '(not configured)'}`);
        echo.push(`<br>Read host: ${readHosts.length ? readHosts.join(', ') : '(not configured, will fallback to default)'}<br><br>`);

        const stmt = await db.query(sql, [], { 'read': true });
        if (stmt.rows) {
            this._dbTable(stmt, echo);
        }
        else {
            echo.push(`Query error: ${lText.htmlescape(stmt.error ? `${stmt.error.message} (${stmt.error.errno})` : 'Failed')}<br>`);
        }

        return echo.join('') + `<br>queries: ${db.getQueries()}<br><br>` + this._getEnd();
    }

    private _dbTable(stmt: lDb.IData, echo: kebab.Json[]): void {
        echo.push('<table style="width: 100%;"><tr>');
        if (stmt.rows) {
            for (const item of stmt.fields) {
                echo.push('<th>' + lText.htmlescape(item.name) + '</th>');
            }
            echo.push('</tr>');

            for (const row of stmt.rows) {
                echo.push('<tr>');
                for (const key in row) {
                    const val = row[key];
                    echo.push('<td>' + (val === null ? 'null' : lText.htmlescape(JSON.stringify(val))) + '</td>');
                }
                echo.push('</tr>');
            }
        }
        else {
            echo.push('<th>No data</th></tr>');
        }
        echo.push('</table>');
    }

    public async vector(): Promise<any> {
        const vector = lVector.get(this);
        const res = await vector.search({
            'collection': 'ai_wiki_content',
            // --- 内积 ---
            'metric': 'IP',
            'fields': ['id', 'team_uid', 'wiki_uid'],
            'data': [-0.032358210533857346, 0.007840704172849655, -0.023857861757278442, 0.032358210533857346, -0.05684806779026985, -0.003219231264665723, 0.048410918563604355, 0.07286917418241501, 0.040036965161561966, 0.11034655570983887, 0.09656903892755508, -0.0008462825790047646, 0.010854536667466164, 0.024458257481455803, -0.05125490203499794, -0.007058608811348677, -0.006272563245147467, -0.09562104195356369, 0.02521665394306183, -0.001118830987252295, 0.007260057609528303, -0.012750525958836079, 0.1126849427819252, 0.013580020517110825, -0.01306652370840311, 0.08715229481458664, 0.05153929814696312, 0.03128381818532944, 0.017727496102452278, -0.01508101262152195, 0.01628970541059971, -0.04825291782617569, 0.0011129060294479132, -0.013271923176944256, 0.037540581077337265, 0.04278615117073059, -0.012426627799868584, 0.02406325936317444, -0.009590543806552887, -0.042817749083042145, 0.033748604357242584, 0.0010368690127506852, -0.01956028677523136, -0.0035865791141986847, -0.006667561363428831, 0.0034937546588480473, -0.03174201399087906, -0.02456885762512684, -0.013177122920751572, -0.06231483817100525, -0.024300258606672287, 0.004230425227433443, -0.03529699519276619, 0.005723516456782818, -0.01655830442905426, 0.06149324029684067, 0.011810431256890297, 0.01493881270289421, 0.024948054924607277, 0.03599219024181366, 0.0009173821308650076, 0.032358210533857346, 0.01091773621737957, 0.0009188633994199336, 0.03035162389278412, -0.04847411811351776, 0.013959218747913837, 0.04376574605703354, -0.05795406177639961, -0.06553801894187927, -0.003317980794236064, 0.02207247167825699, 0.018106695264577866, 0.030241023749113083, -0.0024331859312951565, 0.05675327032804489, 0.007422006689012051, 0.05311929062008858, -0.01582360826432705, -0.03959456831216812, -0.04847411811351776, 0.03551819175481796, -0.0408901609480381, -0.026069847866892815, 0.06705480813980103, 0.03984736651182175, 0.02845563367009163, -0.05975525081157684, -0.0036260788328945637, 0.11129455268383026, -0.016495103016495705, -0.00541146844625473, 0.050401706248521805, 0.02535885199904442, 0.0033851303160190582, -0.056879669427871704, -0.03627659007906914, 0.03517059609293938, 0.00837395153939724, 0.052297696471214294, -0.014054018072783947, 0.08133792877197266, -0.006892709992825985, -0.00874524936079979, -0.004230425227433443, 0.04098496213555336, -0.024632057175040245, -0.0563424713909626, -0.013919718563556671, 0.025659050792455673, 0.016684703528881073, -0.013516820967197418, -0.008271251805126667, -0.01406191848218441, 0.019528687000274658, 0.07236357778310776, 0.010459539480507374, -0.02433185838162899, -0.005107320379465818, -0.012576727196574211, -0.005213969852775335, -0.030146224424242973, 0.0488533154129982, -0.024553056806325912, 0.007240307983011007, 0.009479944594204426, 0.004649122711271048, -0.05675327032804489, 0.026164647191762924, 0.004617522936314344, 0.02488485537469387, 0.01042793970555067, -0.035960592329502106, -0.009345646016299725, 0.004684672690927982, -0.0408901609480381, 0.038836173713207245, 0.04310214892029762, -0.09947621822357178, -0.033337805420160294, -0.017016500234603882, 0.027002042159438133, 0.014812413603067398, 0.014417416416108608, 0.022167271003127098, -0.010096141137182713, -0.040637362748384476, -0.018438491970300674, 0.042912550270557404, -0.012979624792933464, -0.04515613615512848, -0.009377245791256428, -0.025311453267931938, 0.0543200820684433, 0.045819733291864395, -0.011091534979641438, 0.02915083058178425, 0.0036300288047641516, 0.021171877160668373, -0.03052542172372341, -0.04130095988512039, 0.00032439184724353254, 0.04787372052669525, 0.027191640809178352, 0.0221988707780838, -0.028787432238459587, 0.10396339744329453, -0.010585938580334187, 0.08001073449850082, -0.004447673913091421, 0.014030318707227707, 0.015792008489370346, -0.0022317369002848864, -0.030225224792957306, -0.003898627357557416, 0.06932999938726425, 0.02701784297823906, -0.0007356831920333207, -0.0358973927795887, 0.006264663301408291, 0.02567484974861145, 0.005561567842960358, -0.031157419085502625, -0.013453621417284012, 0.031663015484809875, -0.04913771525025368, 0.027681438252329826, 0.03779337927699089, -0.030225224792957306, 0.005597117356956005, 0.025327252224087715, 0.12722085416316986, 0.03984736651182175, 0.0448717400431633, -0.05097050219774246, -0.06361042708158493, -0.029166629537940025, 0.03700338304042816, 0.06756040453910828, 0.00017799584020394832, 0.050907302647829056, -0.00605926476418972, -0.0363713875412941, 0.01674790307879448, 0.014607015065848827, -0.02802903763949871, 0.06920360028743744, -0.05176049843430519, -0.021756473928689957, -0.017885494977235794, 0.0014190291985869408, 0.0026247596833854914, 0.02932462841272354, -0.008184351958334446, 0.004080326296389103, 0.009811743162572384, -0.061177242547273636, 0.007998703047633171, -0.013580020517110825, 0.01605270616710186, 0.000612740172073245, 0.011652432382106781, -0.054478082805871964, 0.02159847505390644, -0.03460180014371872, 0.030683420598506927, 0.020555680617690086, 0.02687564305961132, -0.0034206800628453493, 0.004305474925786257, -0.013374621979892254, 0.0058262161910533905, -0.05656367167830467, 0.010048741474747658, -0.02211987040936947, -0.06199884042143822, -0.01873869076371193, -0.016779502853751183, -0.02586445026099682, 0.05466768145561218, -0.027507640421390533, 0.03567619249224663, -0.020429281517863274, 0.0076866550371050835, -0.03984736651182175, 0.019512886181473732, -0.009100747294723988, 0.008792649023234844, 0.017569497227668762, -0.009400945156812668, -0.026670245453715324, 0.011818330734968185, -0.02025548182427883, -0.01744309812784195, -0.02387366071343422, 0.00969324354082346, 0.06165124103426933, -0.011952630244195461, 0.023052066564559937, 0.05523647740483284, -0.021867072209715843, -0.021456275135278702, -0.0006013839738443494, 0.006130364257842302, -0.036434587091207504, 0.00685716001316905, 0.01689010113477707, -0.036244988441467285, -0.06730760633945465, -0.005403568502515554, -0.025564251467585564, 0.005743266548961401, 0.002780783921480179, -0.011526033282279968, -0.0044200243428349495, -0.02022388204932213, -0.09928662329912186, 0.011684032157063484, 0.06022924929857254, -0.017032301053404808, -0.007769604679197073, -0.03131541609764099, 0.011518132872879505, -0.01905468851327896, -0.019734084606170654, 0.021124476566910744, 0.026306847110390663, 0.020603079348802567, -0.020002683624625206, 0.025595851242542267, -0.01426731701940298, 0.0767243504524231, -0.0021744624245911837, -0.021424675360322, -0.033369407057762146, 0.03719298169016838, 0.0508757047355175, 0.016668902710080147, 0.025374652817845345, 0.008571449667215347, -0.005067820660769939, -0.007161308079957962, -0.04888491705060005, 0.022609667852520943, 0.01202373020350933, 0.0005485530709847808, -0.021566875278949738, -0.1586310714483261, 0.061082445085048676, -0.05172890052199364, 0.036434587091207504, 0.03896257281303406, -0.009772242978215218, 0.04904291406273842, 0.037540581077337265, -0.0946730449795723, 0.0061106146313250065, -0.00447532394900918, 0.027792038396000862, 0.002166562480852008, 0.08468750864267349, 0.009985541924834251, 0.03747738152742386, 0.012632026337087154, 0.056500472128391266, -0.022909866645932198, -0.01957608573138714, -0.0031836815178394318, -0.027586638927459717, -0.016384504735469818, 0.0009914442198351026, 0.0221988707780838, -0.024458257481455803, 0.03722458332777023, 0.05223449692130089, -0.011273234151303768, -0.0010279815178364515, 0.07059399038553238, -0.0046649230644106865, 0.004811071790754795, 0.05770126357674599, 0.053593289107084274, -0.01547600980848074, -0.0046372730284929276, 0.034949395805597305, 0.07034119218587875, 0.015144212171435356, -0.022925665602087975, 0.009511544369161129, 0.0006428587366826832, 0.002308761468157172, 0.00038067903369665146, 0.034159399569034576, 0.011107334867119789, 0.0008280139300040901, -0.011146835051476955, 0.010933536104857922, -0.01294802501797676, -0.07710354775190353, -0.0019404261838644743, 0.034064602106809616, -0.04714692384004593, -0.0011306809028610587, -0.03343260660767555, -0.04079536348581314, 0.025232452899217606, 0.012663626112043858, 0.004522723611444235, -0.034949395805597305, 0.051096901297569275, -0.0012975673889741302, -0.018375292420387268, 0.0024391107726842165, 0.02548525109887123, -0.020524080842733383, 0.010973036289215088, 0.0005816341144964099, -0.009614244103431702, -0.012434527277946472, -0.006991459056735039, -0.008800548501312733, 0.014030318707227707, 0.01892828941345215, -0.02275186777114868, 0.047210123389959335, -0.03646618872880936, -0.02599084936082363, -0.0468941256403923, 0.010119841434061527, 0.02349446341395378, 0.07369077205657959, 0.03918377310037613, 0.008547750301659107, 0.017016500234603882, 0.012687326408922672, 0.035644590854644775, 0.04126935824751854, -0.008800548501312733, 0.045724932104349136, 0.009290345944464207, -0.02262546867132187, 0.011052035726606846, 0.0035628792829811573, -0.0021507623605430126, -0.000029701976018259302, 0.015792008489370346, 0.032927006483078, 0.03299020603299141, 0.00038783837226219475, -0.0002740296476986259, -0.033559005707502365, 0.025959249585866928, 0.04111136123538017, -0.009574743919074535, -0.02788683772087097, -0.0017972395289689302, -0.001406191848218441, -0.014196217060089111, -0.004842672031372786, 0.022309470921754837, 0.014978312887251377, 0.01034103985875845, -0.015649808570742607, -0.023210065439343452, -0.03965776786208153, 0.30361104011535645, -0.006853210274130106, -0.012189628556370735, 0.007963153533637524, -0.010862437076866627, -0.03747738152742386, -0.019402287900447845, -0.0588388592004776, 0.0034167300909757614, -0.03155241534113884, -0.03371700271964073, 0.0493905134499073, -0.0019295638194307685, -0.056974466890096664, -0.035360194742679596, 0.048695314675569534, 0.009432544931769371, -0.007524705957621336, 0.022056670859456062, 0.02053987979888916, 0.02377886138856411, 0.024505658075213432, 0.01378541998565197, 0.07154197990894318, 0.026891443878412247, -0.01758529804646969, 0.001917713787406683, 0.007678755093365908, 0.050622906535863876, 0.007485206238925457, 0.07305877655744553, 0.020334482192993164, -0.012600426562130451, -0.04240695387125015, -0.005435168277472258, 0.049106113612651825, 0.006402912549674511, -0.07324837148189545, 0.038330577313899994, -0.005676116794347763, 0.011905230581760406, 0.04528253525495529, -0.014093518257141113, -0.004605673253536224, -0.03659258782863617, -0.003258730983361602, 0.03558139130473137, 0.020366081967949867, -0.02174067310988903, 0.024126458913087845, -0.011992130428552628, -0.030651820823550224, 0.046009331941604614, -0.01325612235814333, 0.009345646016299725, 0.030272623524069786, -0.01826469413936138, -0.01221332885324955, -0.015886807814240456, -0.08601469546556473, -0.004396324511617422, -0.022404270246624947, -0.022657068446278572, 0.02248326875269413, 0.03747738152742386, 0.023431263864040375, -0.04130095988512039, -0.011944730766117573, 0.046230532228946686, -0.007896004244685173, 0.00656881183385849, -0.04218575358390808, 0.06269403547048569, -0.029387827962636948, 0.020160682499408722, -0.047905322164297104, 0.0006947022047825158, -0.025374652817845345, 0.011273234151303768, -0.02159847505390644, 0.0072719077579677105, -0.027002042159438133, 0.051697298884391785, -0.012497726827859879, -0.024900654330849648, -0.04038456454873085, 0.006300213281065226, 0.023478662595152855, -0.029356228187680244, 0.02535885199904442, 0.018564891070127487, 0.007619505748152733, 0.039752569049596786, -0.01706390082836151, -0.018343692645430565, -0.0031145568937063217, 0.00550626777112484, -0.047020524740219116, 0.03186841309070587, -0.01730090007185936, -0.030446423217654228, -0.027318041771650314, 0.030825620517134666, 0.04853731766343117, -0.01888089068233967, -0.03457019850611687, 0.01628970541059971, -0.004368674475699663, 0.022830866277217865, 0.007102058734744787, 0.036339789628982544, 0.029782826080918312, -0.007817004807293415, -0.02257806807756424, -0.011059935204684734, 0.03463339805603027, -0.005964465439319611, -0.006797910202294588, 0.03047802299261093, 0.027507640421390533, -0.062472835183143616, 0.03997376561164856, -0.03725618124008179, -0.01306652370840311, 0.022593868896365166, 0.007520756218582392, 0.019971083849668503, 0.0035549793392419815, -0.004747872240841389, 0.0051191700622439384, -0.005166569724678993, 0.01427521649748087, 0.025595851242542267, -0.001800202066078782, -0.030004024505615234, 0.024916455149650574, -0.04098496213555336, 0.004487174097448587, 0.004609622992575169, 0.031347017735242844, 0.006213313899934292, -0.03520219400525093, 0.029988225549459457, 0.011549732647836208, 0.005427268333733082, -0.02210407145321369, 0.03362220525741577, -0.006284413393586874, 0.03463339805603027, -0.015697209164500237, 0.028692632913589478, -0.039246972650289536, 0.013682720251381397, 0.09094426780939102, 0.005269269458949566, 0.004850571975111961, -0.014014518819749355, 0.038741376250982285, -0.042027756571769714, 0.03741418197751045, -0.01436211634427309, 0.028850631788372993, -0.012426627799868584, -0.006991459056735039, -0.011320633813738823, -0.022467469796538353, -0.005225819535553455, -0.00952734425663948, -0.029640628024935722, -0.000792957900557667, -0.017142899334430695, 0.010759737342596054, 0.11628732085227966, -0.030557021498680115, 0.03716138377785683, -0.006075064651668072, 0.008887448348104954, 0.003969727084040642, -0.013635320588946342, 0.015167911536991596, 0.013295622542500496, -0.02853463403880596, 0.02238846942782402, 0.00554971769452095, -0.017285099253058434, 0.03611858934164047, 0.03747738152742386, -0.0017636647680774331, -0.001444704132154584, -0.014701814390718937, 0.00601581484079361, -0.01586310751736164, -0.04047936573624611, -0.00694010965526104, -0.0018011895008385181, -0.013564220629632473, 0.005889415740966797, 0.0001756505371304229, -0.039626169949769974, 0.008429250679910183, -0.0076353056356310844, -0.00578276626765728, -0.0398789681494236, 0.029135029762983322, -0.03460180014371872, -0.0015849282499402761, 0.00876894872635603, -0.011004636064171791, 0.005415418650954962, 0.01269522588700056, 0.02275186777114868, -0.0008398638456128538, -0.0034424050245434046, -0.033148206770420074, 0.02409485913813114, 0.0344121977686882, 0.04177495837211609, -0.004554323386400938, 0.009163946844637394, -0.0533720888197422, 0.008800548501312733, -0.03205801174044609, -0.04569333419203758, 0.021756473928689957, 0.00536801852285862, 0.01489931344985962, 0.05463608354330063, 0.028787432238459587, 0.006963809486478567, 0.048695314675569534, -0.01957608573138714, -0.005036220885813236, -0.03741418197751045, 0.0065253619104623795, -0.043133750557899475, -0.057164065539836884, 0.01790129579603672, 0.003971701953560114, 0.056184474378824234, 0.01775909587740898, -0.02576964907348156, 0.0011780806817114353, -0.043828945606946945, 0.032642610371112823, 0.012963824905455112, -0.005936815403401852, -0.023052066564559937, 0.019971083849668503, 0.009306145831942558, -0.012347628362476826, 0.023684062063694, -0.05463608354330063, -0.022862466052174568, -0.008840048685669899, -0.0066912611946463585, -0.013935518451035023, -0.007343007251620293, -0.01670050248503685, 0.005557617638260126, 0.01267152652144432, -0.026670245453715324, -0.030051425099372864, -0.011889430694282055, -0.0031639316584914923, 0.050591304898262024, 0.014291016384959221, -0.015878908336162567, 0.05874405801296234, -0.0274286400526762, -0.11995290219783783, 0.010443739593029022, -0.014409516006708145, 0.025248253718018532, 0.03867817297577858, 0.048821717500686646, -0.0024786104913800955, -0.03529699519276619, -0.13385681807994843, 0.04288094863295555, 0.030541222542524338, 0.02164587378501892, 0.046325329691171646, -0.03251621127128601, -0.0029427327681332827, -0.06604361534118652, 0.10838736593723297, 0.0274286400526762, -0.032358210533857346, -0.0013824919005855918, -0.016684703528881073, -0.0012748551089316607, -0.0072284578345716, 0.03491779789328575, -0.013350922614336014, 0.013556321151554585, -0.0039480021223425865, 0.039246972650289536, 0.020966477692127228, 0.018011895939707756, 0.07596595585346222, 0.00987494271248579, 0.02423705905675888, -0.01295592449605465, 0.020618880167603493, 0.03561299294233322, -0.01193683035671711, -0.0244266577064991, 0.011115235276520252, 0.03308500722050667, -0.014772914350032806, -0.023478662595152855, 0.0017942771082744002, -0.054604481905698776, -0.0038453026209026575, -0.02253066934645176, 0.03681378439068794, -0.04025816544890404, -0.0011691931867972016, -0.03539179265499115, 0.14877192676067352, 0.040921762585639954, -0.058270059525966644, 0.00008764011727180332, -0.08563549816608429, 0.0023640613071620464, 0.018944090232253075, -0.07470196485519409, -0.009772242978215218, -0.02109287679195404, 0.003975651692599058, -0.08121152967214584, 0.061461642384529114, -0.009653743356466293, -0.008832148276269436, -0.02780783735215664, 0.017285099253058434, 0.010973036289215088, -0.00158394081518054, -0.03099942021071911, -0.017695896327495575, 0.07729315012693405, 0.02229367010295391, -0.03359060361981392]
        });
        const echo = [`<pre>const res = await vector.search({
    'collection': 'ai_wiki_content',
    'metric': 'IP',
    'fields': ['id', 'team_uid', 'wiki_uid'],
    'data': [-0.032358210533857346, 0.007840704172849655, -0.023857861757278442, 0.032358210533857346, -0.05684806779026985, -0.003219231264665723, 0.048410918563604355, 0.07286917418241501, 0.040036965161561966, ...]
});</pre>res:<pre>${lText.stringifyJson(res, 4)}</pre>`];
        return echo.join('') + '<br>' + this._getEnd();
    }

    public async kv(): Promise<kebab.Json> {
        const kv = lKv.get(this);
        const value = this._get['value'] ?? '';
        const ac = this._get['ac'] ?? '';

        const echo = [`<pre>const kv = lKv.get(this);
JSON.stringify(await kv.ping());</pre>${JSON.stringify(await kv.ping())}`];

        if (ac == 'delete') {
            echo.push("<pre>JSON.stringify(await kv.get('test'));</pre>" + JSON.stringify(await kv.get('test')));

            echo.push("<pre>JSON.stringify(await kv.del('test'));</pre>" + JSON.stringify(await kv.del('test')));

            echo.push("<pre>JSON.stringify(await kv.get('test'));</pre>" + JSON.stringify(await kv.get('test')));
        }
        else if (ac === 'ttl') {
            echo.push("<pre>JSON.stringify(await kv.ttl('test'));</pre>" + JSON.stringify(await kv.ttl('test')));
            echo.push("<pre>JSON.stringify(await kv.pttl('test'));</pre>" + JSON.stringify(await kv.pttl('test')));
            echo.push("<pre>JSON.stringify(await kv.set('test', 'ttl', 10));</pre>" + JSON.stringify(await kv.set('test', 'ttl', 10)));
            echo.push("<pre>JSON.stringify(await kv.ttl('test'));</pre>" + JSON.stringify(await kv.ttl('test')));
            echo.push("<pre>JSON.stringify(await kv.pttl('test'));</pre>" + JSON.stringify(await kv.pttl('test')));
        }
        else if (ac == 'incr-decr-replace') {
            echo.push("<pre>JSON.stringify(await kv.del('test'));</pre>" + JSON.stringify(await kv.del('test')));

            echo.push("<pre>JSON.stringify(await kv.replace('test', 'QAQ'));</pre>" + JSON.stringify(await kv.replace('test', 'QAQ')));

            echo.push("<pre>JSON.stringify(await kv.incr('test'));</pre>" + JSON.stringify(await kv.incr('test')));

            echo.push("<pre>JSON.stringify(await kv.get('test'));</pre>" + JSON.stringify(await kv.get('test')));

            echo.push("<pre>JSON.stringify(await kv.set('test', 666));</pre>" + JSON.stringify(await kv.set('test', 666)));

            echo.push("<pre>JSON.stringify(await kv.incr('test'));</pre>" + JSON.stringify(await kv.incr('test')));

            echo.push("<pre>JSON.stringify(await kv.get('test'));</pre>" + JSON.stringify(await kv.get('test')));

            echo.push("<pre>JSON.stringify(await kv.decr('test', 10));</pre>" + JSON.stringify(await kv.decr('test', 10)));

            echo.push("<pre>JSON.stringify(await kv.get('test'));</pre>" + JSON.stringify(await kv.get('test')));

            echo.push("<pre>JSON.stringify(await kv.replace('test', 111));</pre>" + JSON.stringify(await kv.replace('test', 111)));

            echo.push("<pre>JSON.stringify(await kv.get('test'));</pre>" + JSON.stringify(await kv.get('test')));

            echo.push("<pre>JSON.stringify(await kv.replace('test', 'QAQ'));</pre>" + JSON.stringify(await kv.replace('test', 'QAQ')));

            echo.push("<pre>SON.stringify(await kv.incr('test', 10));</pre>" + JSON.stringify(await kv.incr('test', 10)));

            echo.push("<pre>JSON.stringify(await kv.get('test'));</pre>" + JSON.stringify(await kv.get('test')));
        }
        else if (ac === 'append-prepend') {
            echo.push("<pre>SON.stringify(await kv.prepend('test', '0'));</pre>" + JSON.stringify(await kv.prepend('test', '0')));

            echo.push("<pre>JSON.stringify(await kv.get('test'));</pre>" + JSON.stringify(await kv.get('test')));

            echo.push("<pre>JSON.stringify(await kv.set('test', 'bbb'));</pre>" + JSON.stringify(await kv.set('test', 'bbb')));

            echo.push("<pre>JSON.stringify(await kv.append('test', 'end'));</pre>" + JSON.stringify(await kv.append('test', 'end')));

            echo.push("<pre>JSON.stringify(await kv.get('test'));</pre>" + JSON.stringify(await kv.get('test')));

            echo.push("<pre>JSON.stringify(await kv.prepend('test', 'pre'));</pre>" + JSON.stringify(await kv.prepend('test', 'pre')));

            echo.push("<pre>JSON.stringify(await kv.get('test'));</pre>" + JSON.stringify(await kv.get('test')));

            echo.push("<pre>JSON.stringify(await kv.add('test', 'aaa'));</pre>" + JSON.stringify(await kv.add('test', 'aaa')));

            echo.push("<pre>JSON.stringify(await kv.append('tmp_test', 'hehe'));</pre>" + JSON.stringify(await kv.append('tmp_test', 'hehe')));

            echo.push("<pre>JSON.stringify(await kv.get('tmp_test'));</pre>" + JSON.stringify(await kv.get('tmp_test')));

            echo.push("<pre>JSON.stringify(await kv.del('tmp_test'));</pre>" + JSON.stringify(await kv.del('tmp_test')));
        }
        else if (ac === 'hash') {
            echo.push("<pre>JSON.stringify(await kv.hSet('hTest', 'name', 'Cheng Xin'));</pre>" + JSON.stringify(await kv.hSet('hTest', 'name', 'Cheng Xin')));

            echo.push("<pre>JSON.stringify(await kv.hSet('hTest', 'age', '16', 'nx'));</pre>" + JSON.stringify(await kv.hSet('hTest', 'age', '16', 'nx')));

            echo.push(`<pre>JSON.stringify(await kv.hMSet('hTest', {
    'age': '16',
    'sex': 'female'
}));</pre>`);
            echo.push(JSON.stringify(await kv.hMSet('hTest', {
                'age': '16',
                'sex': 'female'
            })));

            echo.push("<pre>JSON.stringify(await kv.hSet('hTest', 'age', '16', 'nx'));</pre>" + JSON.stringify(await kv.hSet('hTest', 'age', '16', 'nx')));

            echo.push("<pre>JSON.stringify(await kv.hGet('hTest', 'name'));</pre>" + JSON.stringify(await kv.hGet('hTest', 'name')));

            echo.push("<pre>JSON.stringify(await kv.hDel('hTest', 'name'));</pre>" + JSON.stringify(await kv.hDel('hTest', 'name')));

            echo.push(`<pre>JSON.stringify(await kv.hMSet('hTest', {
    'ok1': 'bye',
    'ok2': [
        '1', '2', '5', '8', '0'
    ]
}));</pre>`);
            echo.push(JSON.stringify(await kv.hMSet('hTest', {
                'ok1': 'bye',
                'ok2': [
                    '1', '2', '5', '8', '0'
                ]
            })));

            echo.push("<pre>JSON.stringify(await kv.hSet('hTest', 'ok1', ['a', 'b']));</pre>" + JSON.stringify(await kv.hSet('hTest', 'ok1', ['a', 'b'])));

            echo.push("<pre>JSON.stringify(await kv.hGetAll('hTest'));</pre>" + JSON.stringify(await kv.hGetAll('hTest')));

            echo.push("<pre>JSON.stringify(await kv.hGetJson('hTest', 'ok1'));</pre>" + JSON.stringify(await kv.hGetJson('hTest', 'ok1')));

            echo.push("<pre>JSON.stringify(await kv.hKeys('hTest'));</pre>" + JSON.stringify(await kv.hKeys('hTest')));

            echo.push("<pre>JSON.stringify(await kv.hExists('hTest', 'age'));</pre>" + JSON.stringify(await kv.hExists('hTest', 'age')));

            echo.push("<pre>SON.stringify(await kv.hMGet('hTest', ['age', 'sex', 'school']));</pre>" + JSON.stringify(await kv.hMGet('hTest', ['age', 'sex', 'school'])));

            echo.push("<pre>JSON.stringify(await kv.del('hTest'));</pre>" + JSON.stringify(await kv.del('hTest')));

            echo.push("<pre>JSON.stringify(await kv.hGet('hTest', 'name'));</pre>" + JSON.stringify(await kv.hGet('hTest', 'name')));

            echo.push("<pre>JSON.stringify(await kv.hGetAll('hTest'));</pre>" + JSON.stringify(await kv.hGetAll('hTest')));
        }
        else if (ac === 'other') {
            echo.push(`<pre>for (let i = 0; i < 50; ++i) {
    await kv.add('t' + i.toString(), i, 10);
}
echo.push('Added.');</pre>`);
            for (let i = 0; i < 50; ++i) {
                await kv.add('t' + i.toString(), i, 10);
            }
            echo.push('Added.');

            echo.push("<pre>JSON.stringify(await kv.keys('t*'));</pre>" + JSON.stringify(await kv.keys('t*')));

            echo.push('<pre>JSON.stringify(await kv.scan());</pre>' + JSON.stringify(await kv.scan()));

            echo.push(`<pre>let cursor = '0';
while (true) {
    echo.push('WHILE (' + JSON.stringify(cursor) + ')&lt;br&gt;');
    const r = await kv.scan(cursor, '*2*', 5);
    if (r === false || r.cursor === '0') {
        echo.push('DONE&lt;br&gt;');
        break;
    }
    echo.push(JSON.stringify(r.items) + '&lt;br&gt;');
    cursor = r.cursor;
}
echo[echo.length - 1] = echo[echo.length - 1].slice(0, -4);</pre>`);
            let cursor = '0';
            while (true) {
                echo.push('WHILE (' + JSON.stringify(cursor) + ')<br>');
                const r = await kv.scan(cursor, '*2*', 5);
                if (r === false || r.cursor === '0') {
                    echo.push('DONE<br>');
                    break;
                }
                echo.push(JSON.stringify(r.items) + '<br>');
                cursor = r.cursor;
            }
            echo[echo.length - 1] = echo[echo.length - 1].slice(0, -4);
        }
        else {
            // --- default ---
            echo.push("<pre>JSON.stringify(await kv.exists(['test', 'heheda']));</pre>" + JSON.stringify(await kv.exists(['test', 'heheda'])));

            echo.push("<pre>JSON.stringify(await kv.mGet(['test', 'heheda']));</pre>" + JSON.stringify(await kv.mGet(['test', 'heheda'])));

            echo.push("<pre>JSON.stringify(await kv.get('test'));</pre>" + JSON.stringify(await kv.get('test')));

            echo.push("<pre>JSON.stringify(await kv.set('test', $value ? $value : 'ok'));</pre>" + JSON.stringify(await kv.set('test', lText.isTruthy(value) ? value : 'ok')));

            echo.push("<pre>JSON.stringify(await kv.get('test'));</pre>" + JSON.stringify(await kv.get('test')));
        }

        return '<a href="' + this._config.const.urlBase + 'test/kv">Default</a> | ' +
            '<a href="' + this._config.const.urlBase + 'test/kv?value=aaa">Set "aaa"</a> | ' +
            '<a href="' + this._config.const.urlBase + 'test/kv?value=bbb">Set "bbb"</a> | ' +
            '<a href="' + this._config.const.urlBase + 'test/kv?ac=delete">Delete</a> | ' +
            '<a href="' + this._config.const.urlBase + 'test/kv?ac=ttl">ttl</a> | ' +
            '<a href="' + this._config.const.urlBase + 'test/kv?ac=incr-decr-replace">Incr/Decr/Replace</a> | ' +
            '<a href="' + this._config.const.urlBase + 'test/kv?ac=append-prepend">Append/Prepend</a> | ' +
            '<a href="' + this._config.const.urlBase + 'test/kv?ac=hash">Hash</a> | ' +
            '<a href="' + this._config.const.urlBase + 'test/kv?ac=other">Other</a> | ' +
            '<a href="' + this._config.const.urlBase + 'test">Return</a>' + echo.join('') + '<br><br>' + this._getEnd();
    }

    public getResponseJson1(): any[] {
        return [1, {
            'data': 'This is test data from getResponseJson1',
            'timestamp': lTime.stamp()
        }];
    }

    public getResponseJson2(): any[] {
        return [1, {
            'name': 'Kebab Framework',
            'version': kebab.VER,
            'features': ['GET request with JSON parsing', 'Automatic JSON parsing', 'Simple and clean API']
        }];
    }

    public async undici(): Promise<string> {
        const echo = [];

        const res = await lUndici.get('https://cdn.jsdelivr.net/npm/deskrt@2.0.10/package.json');
        echo.push(`<pre>lUndici.get('https://cdn.jsdelivr.net/npm/deskrt@2.0.10/package.json');</pre>
headers: <pre>${JSON.stringify(res.headers, null, 4)}</pre>
content: <pre>${(await res.getContent())?.toString() ?? 'null'}</pre>
error: ${JSON.stringify(res.error)}`);

        const res2 = await lUndici.get(this._internalUrl + 'test?abc', { 'hosts': this._internalAddress });
        echo.push(`<pre>lUndici.get('${this._internalUrl}test?abc', { 'hosts': this._internalAddress });</pre>
headers: <pre>${JSON.stringify(res2.headers, null, 4)}</pre>
content: <pre>${(await res2.getContent())?.toString().slice(0, 500) ?? 'null'}</pre>
error: ${JSON.stringify(res2.error)}`);

        return echo.join('') + '<br><br>' + this._getEnd();
    }

    public async undiciPipe(): Promise<kebab.Json> {
        const echo = [];

        const res = await lUndici.get('https://cdn.jsdelivr.net/npm/deskrt@2.0.10/package.json');
        echo.push(
            `<pre>lUndici.get('https://cdn.jsdelivr.net/npm/deskrt@2.0.10/package.json');</pre>
headers: <pre>${JSON.stringify(res.headers, null, 4)}</pre>
content: <pre>`,
            res,
            `</pre>
error: ${JSON.stringify(res.error)}
<br><br>` + this._getEnd()
        );

        return echo;
    }

    public async undiciPost(): Promise<kebab.Json> {
        const echo = [];

        const res = await lUndici.post(this._internalUrl + 'test/undiciPost1', { 'a': '1', 'b': '2', 'c': ['1', '2', '3'] }, { 'hosts': this._internalAddress });
        echo.push(`<pre>lUndici.post('${this._internalUrl}test/undiciPost1', { 'a': '1', 'b': '2', 'c': ['1', '2', '3'] }, { 'hosts': this._internalAddress });</pre>
headers: <pre>${JSON.stringify(res.headers, null, 4)}</pre>
content: <pre>${(await res.getContent())?.toString() ?? 'null'}</pre>
error: ${JSON.stringify(res.error)}`);

        return echo.join('') + '<br><br>' + this._getEnd();
    }

    public undiciPost1(): string {
        return `_post:\n\n${JSON.stringify(this._post)}\n\nRequest headers:\n\n${JSON.stringify(this._headers, null, 4)}\n\nIP: ${this._req.socket.remoteAddress ?? ''}`;
    }

    public async undiciPostString(): Promise<string> {
        const echo = [];

        const res = await lUndici.post(this._internalUrl + 'test/undiciPostString1', 'HeiHei', { 'hosts': this._internalAddress });
        echo.push(`<pre>lUndici.post('${this._internalUrl}test/undiciPostString1', 'HeiHei', { 'hosts': this._internalAddress });</pre>
headers: <pre>${JSON.stringify(res.headers, null, 4)}</pre>
content: <pre>${(await res.getContent())?.toString() ?? 'null'}</pre>
error: ${JSON.stringify(res.error)}`);

        return echo.join('') + '<br><br>' + this._getEnd();
    }

    public undiciPostString1(): kebab.Json[] {
        return [1, this._input];
    }

    public async undiciOpen(): Promise<kebab.Json> {
        const echo = [];

        const res = await lUndici.open(this._internalUrl + 'test/undiciPost1')
            .hosts(this._internalAddress).post().data({ 'a': '2', 'b': '0', 'c': ['0', '1', '3'] }).request();
        echo.push(`<pre>lUndici.open('${this._internalUrl}test/undiciPost1').hosts(this._internalAddress).post().data({ 'a': '2', 'b': '0', 'c': ['0', '1', '3'] }).request();</pre>
headers: <pre>${JSON.stringify(res.headers, null, 4)}</pre>
content: <pre>${(await res.getContent())?.toString() ?? 'null'}</pre>
error: ${JSON.stringify(res.error)}`);

        return echo.join('') + this._getEnd();
    }

    public async undiciFormTest(): Promise<string> {
        if (!await this._handleFormData()) {
            return '';
        }
        const echo = [
            '<pre>',
            JSON.stringify(this._post, null, 4),
            '\n-----\n',
            JSON.stringify(this._files, null, 4),
            '</pre>'
        ];
        echo.push(`<form enctype="multipart/form-data" method="post">
    text a: <input type="text" name="a" value="a1"> <input type="text" name="a" value="a2"><br>
    file b: <input type="file" name="b"><br>
    file c: <input type="file" name="c"><input type="file" name="c"><br>
    fi d[]: <input type="file" name="d[]"><input type="file" name="d[]"><br>
    <input type="submit" value="Upload">
</form>
<hr>
<form method="post">
    name a: <input type="text" name="a" value="a&1"> <input type="text" name="a" value="a&2"><br>
    na b[]: <input type="text" name="b[]" value="b1"> <input type="text" name="b[]" value="b2"><br>
    name d: <input type="text" name="d" value="d"><br>
    <input type="submit" value="Default post">
</form>`);

        return echo.join('') + this._getEnd();
    }

    public async undiciUpload(): Promise<string> {
        const echo = [];

        const fd = lUndici.getFormData();
        fd.putString('a', '1');
        await fd.putFile('file', kebab.LIB_PATH + 'undici.js');
        await fd.putFile('multiple', kebab.LIB_PATH + 'undici.js');
        await fd.putFile('multiple', kebab.LIB_PATH + 'undici.js');
        const res = await lUndici.post(this._internalUrl + 'test/undici-upload1', fd, { 'hosts': this._internalAddress });
        echo.push(`<pre>const fd = lUndici.getFormData();
fd.putString('a', '1');
await fd.putFile('file', kebab.LIB_PATH + 'undici.js');
await fd.putFile('multiple', kebab.LIB_PATH + 'undici.js');
await fd.putFile('multiple', kebab.LIB_PATH + 'undici.js');
lUndici.post('${this._internalUrl}test/undici-upload1', fd, { 'hosts': this._internalAddress });</pre>
headers: <pre>${JSON.stringify(res.headers, null, 4)}</pre>
content: <pre>${(await res.getContent())?.toString() ?? 'null'}</pre>
error: ${JSON.stringify(res.error)}`);

        return echo.join('') + '<br><br>' + this._getEnd();
    }

    public async undiciUpload1(): Promise<string> {
        if (!await this._handleFormData()) {
            return '{}';
        }
        return JSON.stringify(this._post, null, 4) + '\n\n' + JSON.stringify(this._files, null, 4);
    }

    public async undiciCookie(): Promise<string> {
        const echo = [];

        const cookie = {};
        let res = await lUndici.get(this._internalUrl + 'test/undici-cookie1', {
            'hosts': this._internalAddress,
            'cookie': cookie
        });
        echo.push(`<pre>const cookie = {};
lUndici.get(this._internalUrl + 'test/undici-cookie1', {
    'hosts': this._internalAddress,
    'cookie': cookie
});</pre>
headers: <pre>${lText.htmlescape(JSON.stringify(res.headers, null, 4))}</pre>
content: <pre>${(await res.getContent())?.toString() ?? 'null'}</pre>
cookie: <pre>${JSON.stringify(cookie, null, 4)}</pre><hr>`);

        res = await lUndici.get(this._internalUrl + 'test/undici-cookie2', {
            'hosts': this._internalAddress,
            'cookie': cookie
        });
        echo.push(`<pre>lUndici.get(this._internalUrl + 'test/undici-cookie2', {
    'hosts': this._internalAddress,
    'cookie': cookie
});</pre>
headers: <pre>${JSON.stringify(res.headers, null, 4)}</pre>
content: <pre>${(await res.getContent())?.toString() ?? 'null'}</pre>`);

        lCookie.setCookie(cookie, 'custom1', 'abc1', this._config.const.host);
        lCookie.setCookie(cookie, 'custom2', 'abc2', '172.17.0.1');
        res = await lUndici.get(this._internalUrl + 'test/undici-cookie2', {
            'hosts': this._internalAddress,
            'cookie': cookie
        });
        echo.push(`<pre>lCookie.setCookie(cookie, 'custom1', 'abc1', ${this._config.const.host});
lCookie.setCookie(cookie, 'custom2', 'abc2', '172.17.0.1');
lUndici.get(this._internalUrl + 'test/undici-cookie2', {
    'hosts': this._internalAddress,
    'cookie': cookie
});</pre>
headers: <pre>${JSON.stringify(res.headers, null, 4)}</pre>
content: <pre>${(await res.getContent())?.toString() ?? 'null'}</pre>`);

        return echo.join('') + this._getEnd();
    }

    public undiciCookie1(): string {
        lCore.setCookie(this, 'test0', 'session');
        lCore.setCookie(this, 'test1', 'normal', {
            'ttl': 10
        });
        lCore.setCookie(this, 'test2', 'baidu.com', {
            'ttl': 20,
            'path': '/',
            'domain': 'baidu.com'
        });
        lCore.setCookie(this, 'test3', this._config.const.hostname, {
            'ttl': 30,
            'path': '/',
            'domain': this._config.const.hostname
        });
        lCore.setCookie(this, 'test4', '/ok/', {
            'ttl': 40,
            'path': '/ok/'
        });
        lCore.setCookie(this, 'test5', 'secure', {
            'ttl': 50,
            'ssl': true
        });
        lCore.setCookie(this, 'test6', '0.1', {
            'ttl': 40,
            'path': '/',
            'domain': '0.1'
        });
        lCore.setCookie(this, 'test7', 'localhost', {
            'ttl': 30,
            'path': '/',
            'domain': 'localhost'
        });
        lCore.setCookie(this, 'test8', 'com', {
            'ttl': 20,
            'path': '/',
            'domain': 'com'
        });
        lCore.setCookie(this, 'test9', 'com.cn', {
            'ttl': 10,
            'path': '/',
            'domain': 'com.cn'
        });
        lCore.setCookie(this, 'test10', 'httponly', {
            'ttl': 60,
            'httponly': true
        });

        // --- 用于测试 BUG 的额外 Cookie ---
        this._res.setHeader('Set-Cookie', [
            ...(this._res.getHeader('Set-Cookie') as string[]),
            'test-del=; Max-Age=0; Path=/',
            'test-equals=val=with=equals; Path=/',
            'test-expires=val; Expires=Wed, 21 Oct 2035 07:28:00 GMT; Path=/',
            'test-invalid=%invalid; Path=/'
        ]);

        return `lCore.setCookie(this, 'test0', 'session');
lCore.setCookie(this, 'test1', 'normal', {
    'ttl': 10
});
lCore.setCookie(this, 'test2', 'baidu.com', {
    'ttl': 20,
    'path': '/',
    'domain': 'baidu.com'
});
lCore.setCookie(this, 'test3', this._config.const.hostname, {
    'ttl': 30,
    'path': '/',
    'domain': this._config.const.hostname
});
lCore.setCookie(this, 'test4', '/ok/', {
    'ttl': 40,
    'path': '/ok/'
});
lCore.setCookie(this, 'test5', 'secure', {
    'ttl': 50,
    'ssl': true
});
lCore.setCookie(this, 'test6', '0.1', {
    'ttl': 40,
    'path': '/',
    'domain': '0.1'
});
lCore.setCookie(this, 'test7', 'localhost', {
    'ttl': 30,
    'path': '/',
    'domain': 'localhost'
});
lCore.setCookie(this, 'test8', 'com', {
    'ttl': 20,
    'path': '/',
    'domain': 'com'
});
lCore.setCookie(this, 'test9', 'com.cn', {
    'ttl': 10,
    'path': '/',
    'domain': 'com.cn'
});
lCore.setCookie(this, 'test10', 'httponly', {
    'ttl': 60,
    'httponly': true
});`;
    }

    public undiciCookie2(): string {
        return 'this._cookie: \n\n' + JSON.stringify(this._cookie, null, 4);
    }

    public async undiciSave(): Promise<string> {
        const echo = [];

        const res = await lUndici.get('https://cdn.jsdelivr.net/npm/deskrt@2.0.10/package.json', {
            'follow': 5,
            'save': kebab.LOG_CWD + 'test-must-remove.json'
        });
        echo.push(`<pre>lUndici.get('https://cdn.jsdelivr.net/npm/deskrt@2.0.10/package.json', {
    'follow': 5,
    'save': kebab.LOG_CWD + 'test-must-remove.json'
});</pre>
headers: <pre>${JSON.stringify(res.headers, null, 4)}</pre>
content: <pre>${(await res.getContent())?.toString() ?? 'null'}</pre>
error: ${JSON.stringify(res.error)}`);

        return echo.join('') + this._getEnd();
    }

    public async undiciFollow(): Promise<string> {
        const echo = [];

        const res = await lUndici.post(this._internalUrl + 'test/undici-follow1', {
            'a': '1',
            'b': '2'
        }, {
            'hosts': this._internalAddress,
            'follow': 5
        });
        echo.push(`<pre>lUndici.post(this._internalUrl + 'test/undici-follow1', {
    'a': '1',
    'b': '2'
}, {
    'hosts': this._internalAddress,
    'follow': 5
});</pre>
headers: <pre>${JSON.stringify(res.headers, null, 4)}</pre>
content: <pre>${(await res.getContent())?.toString() ?? 'null'}</pre>
error: ${JSON.stringify(res.error)}</pre>`);

        return echo.join('') + this._getEnd();
    }

    public undiciFollow1(): void {
        this._location('test/undici-follow2');
    }

    public undiciFollow2(): kebab.Json {
        return [1, { 'post': (this._post['a'] as string) + ',' + (this._post['b'] as string) }];
    }

    public async undiciReuse(): Promise<string> {
        const echo = [];

        echo.push('<strong>Reuse:</strong>');

        let time0 = Date.now();
        await lUndici.get('https://cdn.jsdelivr.net/npm/deskrt@2.0.10/package.json');
        let time1 = Date.now();
        echo.push("<pre>lUndici.get('https://cdn.jsdelivr.net/npm/deskrt@2.0.10/package.json');</pre>" + Math.round(time1 - time0).toString() + 'ms.');

        time0 = Date.now();
        await lUndici.get('https://cdn.jsdelivr.net/npm/deskrt@2.0.10/README.md');
        time1 = Date.now();
        echo.push("<pre>lUndici.get('https://cdn.jsdelivr.net/npm/deskrt@2.0.10/README.md');</pre>" + Math.round(time1 - time0).toString() + 'ms.');

        time0 = Date.now();
        await lUndici.get('https://cdn.jsdelivr.net/npm/deskrt@2.0.10/LICENSE');
        time1 = Date.now();
        echo.push("<pre>lUndici.get('https://cdn.jsdelivr.net/npm/deskrt@2.0.10/LICENSE');</pre>" + Math.round(time1 - time0).toString() + 'ms.<hr>');

        return echo.join('') + this._getEnd();
    }

    public async undiciError(): Promise<string> {
        const echo = [];

        const res = await lUndici.get('https://192.111.000.222/xxx.zzz');
        echo.push(`<pre>lUndici.get('https://192.111.000.222/xxx.zzz');</pre>
headers: <pre>${JSON.stringify(res.headers, null, 4)}</pre>
content: <pre>${(await res.getContent())?.toString() ?? 'null'}</pre>
error: <pre>${JSON.stringify(res.error, null, 4)}</pre>`);

        return echo.join('') + this._getEnd();
    }

    public async undiciRetry(): Promise<string> {
        const url = `${this._internalUrl}test/undici-retry-source`;
        const time = Date.now();
        const res = await lUndici.get(url, {
            'hosts': this._internalAddress,
            'retry': 1,
            'log': false,
        });
        const content = await res.getContent();
        return `<pre>const res = await lUndici.get('${url}', {
    'hosts': this._internalAddress,
    'retry': 1,
    'log': false,
});
const content = await res.getContent();</pre>
time: ${Date.now() - time}ms
headers: <pre>${lText.htmlescape(lText.stringifyJson(res.headers))}</pre>
content: <pre>${lText.htmlescape(content?.toString() ?? 'null')}</pre>
error: <pre>${lText.htmlescape(res.error ? lText.stringifyError(res.error) : 'null')}</pre>` + this._getEnd();
    }

    public async undiciRetrySource(): Promise<string | boolean> {
        const etag = '"undici-retry"';
        if ((this._headers['range'] === 'bytes=1-1') && (this._headers['if-match'] === etag)) {
            this._httpCode = 206;
            this._res.setHeader('content-length', '1');
            this._res.setHeader('content-range', 'bytes 1-1/2');
            this._res.setHeader('etag', etag);
            return 'K';
        }
        lCore.writeHead(this._res, 200, {
            'content-length': '2',
            etag,
        });
        lCore.write(this._res, 'O');
        await new Promise<void>(resolve => {
            setImmediate(() => {
                this._res.destroy();
                resolve();
            });
        });
        return false;
    }

    public async undiciHosts(): Promise<string> {
        const echo = [];
        const url = new URL('test', this._internalUrl);
        // --- TLS 保留当前域名以校验证书；HTTP 演示替换域名解析 ---
        if (!this._config.const.https) {
            url.hostname = 'nodejs.org';
        }

        const res = await lUndici.get(url.href, {
            'hosts': this._internalAddress,
        });
        echo.push(`<pre>lUndici.get('${url.href}', {
    'hosts': '${this._internalAddress}',
});</pre>
headers: <pre>${JSON.stringify(res.headers, null, 4)}</pre>
content: <pre>${lText.htmlescape((await res.getContent())?.toString() ?? '')}</pre>
error: <pre>${JSON.stringify(res.error, null, 4)}</pre>`);

        return echo.join('') + this._getEnd();
    }

    public async undiciMproxy(): Promise<string | boolean> {
        const echo = [];
        const res = await lUndici.postJson(this._internalUrl + 'test/undici-mproxy2', {
            'abc': 'ok',
        }, {
            'hosts': this._internalAddress,
            'mproxy': {
                'url': this._internalUrl + 'test/undici-mproxy1',
                'auth': '123456',
                'data': { 'test': '123' },
            }
        });
        echo.push(`<pre>lUndici.postJson('${this._internalUrl}test/undici-mproxy2', {
    'hosts': this._internalAddress,
    'mproxy': {
        'url': '${this._internalUrl}test/undici-mproxy1',
        'auth': '123456',
        'data': { 'test': '123' },
    }
});</pre>
        headers: <pre>${JSON.stringify(res.headers, null, 4)}</pre>
        content: <pre>${(await res.getContent())?.toString() ?? 'null'}</pre>
        error: ${JSON.stringify(res.error)}`);

        return echo.join('') + '<br><br>' + this._getEnd();
    }

    public async undiciMproxy1(): Promise<string | boolean> {
        const data = lUndici.mproxyData(this);
        lCore.debug('Got data', data);
        const rtn = await lUndici.mproxy(this, '123456', { 'hosts': this._internalAddress });
        if (rtn > 0) {
            return false;
        }
        return 'Nothing(' + rtn + ')';
    }

    public undiciMproxy2(): any[] {
        return [1, {
            'data': this._post,
        }];
    }

    public undiciFilterheaders(): string {
        const echo = [];
        const headers = {
            'host': 'www.maiyun.net',
            'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/180.0.0.0 Safari/537.36',
            'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7',
            'accept-encoding': 'gzip, deflate',
            'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
            'cache-control': 'no-cache',
            'cdn-loop': 'TencentEdgeOne; loops=2',
            'eo-connecting-ip': 'xx:xx:xx:xx:xx',
            'eo-log-uuid': '102780998859203995',
            'pragma': 'no-cache',
            'priority': 'u=0, i',
            'sec-ch-ua': '"Chromium";v="140", "Not=A?Brand";v="24", "Google Chrome";v="180"',
            'sec-ch-ua-mobile': '?0',
            'sec-ch-ua-platform': '"Windows"',
            'sec-fetch-dest': 'document',
            'sec-fetch-mode': 'navigate',
            'sec-fetch-site': 'none',
            'sec-fetch-user': '?1',
            'upgrade-insecure-requests': '1',
            'x-forwarded-for': '127.1.2.3',
            'x-forwarded-host': 'www.maiyun.net',
            'x-forwarded-proto': 'http',
            'authorization': ''
        };
        echo.push(`origin:<pre>${JSON.stringify(headers, null, 4)}</pre>`);
        const filtered = lUndici.filterProxyHeaders(headers, undefined, h => {
            return !['x-', 'eo-'].some(i => h.startsWith(i));
        });
        echo.push(`const filtered = lUndici.filterProxyHeaders(headers);<pre>${JSON.stringify(filtered, null, 4)}</pre>`);
        return echo.join('') + this._getEnd();
    }

    public async undiciFetch(): Promise<string | boolean> {
        const echo = [];
        try {
            const res = await lUndici.fetch(this._internalUrl + 'test/undici-fetch1', {
                'hosts': this._internalAddress,
                'method': 'POST',
                'headers': {
                    'content-type': 'application/json',
                },
                'body': JSON.stringify({ 'test': '123' }),
            });
            echo.push(`<pre>lUndici.fetch('${this._internalUrl}test/undici-fetch1', {
    'hosts': this._internalAddress,
    'method': 'POST',
    'headers': {
        'content-type': 'application/json',
    },
    'body': JSON.stringify({ 'test': '123' }),
});</pre>
            headers: <pre>${JSON.stringify(Object.fromEntries(res.headers.entries()), null, 4)}</pre>
            content: <pre>${await res.text()}</pre>`);
        }
        catch (e) {
            echo.push(`error: <pre>${JSON.stringify(e)}</pre>`);
        }

        echo.push(`mproxy:`);

        try {
            const res = await lUndici.fetch(this._internalUrl + 'test/undici-fetch1', {
                'hosts': this._internalAddress,
                'method': 'POST',
                'headers': {
                    'content-type': 'application/json',
                },
                'body': JSON.stringify({ 'test': '456' }),
                'mproxy': {
                    'url': this._internalUrl + 'test/undici-mproxy1',
                    'auth': '123456',
                    'data': { 'test': '789' },
                },
            });
            echo.push(`<pre>lUndici.fetch('${this._internalUrl}test/undici-fetch1', {
    'hosts': this._internalAddress,
    'method': 'POST',
    'headers': {
        'content-type': 'application/json',
    },
    'body': JSON.stringify({ 'test': '123' }),
    'mproxy': {
        'url': this._internalUrl + 'test/undici-mproxy1',
        'auth': '123456',
        'data': { 'test': '789' },
    },
});</pre>
            headers: <pre>${JSON.stringify(Object.fromEntries(res.headers.entries()), null, 4)}</pre>
            content: <pre>${await res.text()}</pre>`);
        }
        catch (e) {
            echo.push(`error: <pre>${JSON.stringify(e)}</pre>`);
        }

        return echo.join('') + '<br>' + this._getEnd();
    }

    public undiciFetch1(): any[] {
        return [1, {
            'post': this._post,
        }];
    }

    public async undiciGetResponseJson(): Promise<string> {
        const echo = [];

        const json = await lUndici.getResponseJson(this._internalUrl + 'test/undici-get-response-json1', { 'hosts': this._internalAddress });
        echo.push(`<pre>const json = await lUndici.getResponseJson('${this._internalUrl}test/undici-get-response-json1', { 'hosts': this._internalAddress });</pre>
result: <pre>${lText.htmlescape(JSON.stringify(json, null, 4))}</pre><hr>`);

        const json2 = await lUndici.getResponseJson(this._internalUrl + 'test/undici-get-response-json2', { 'hosts': this._internalAddress });
        echo.push(`<pre>const json2 = await lUndici.getResponseJson('${this._internalUrl}test/undici-get-response-json2', { 'hosts': this._internalAddress });</pre>
result: <pre>${lText.htmlescape(JSON.stringify(json2, null, 4))}</pre><hr>`);

        /** --- JSON 重试验证方法的执行次数 --- */
        let retryJsonHandlerCount = 0;
        const json3 = await lUndici.getResponseJson(this._internalUrl + 'test/undici-get-response-json1', {
            'hosts': this._internalAddress,
            'retryJson': 1,
            'retryJsonHandler': (value) => {
                ++retryJsonHandlerCount;
                return (retryJsonHandlerCount > 1) && (value.result === 1);
            },
        });
        echo.push(`<pre>let retryJsonHandlerCount = 0;
const json3 = await lUndici.getResponseJson('${this._internalUrl}test/undici-get-response-json1', {
    'hosts': this._internalAddress,
    'retryJson': 1,
    'retryJsonHandler': (value) => {
        ++retryJsonHandlerCount;
        return (retryJsonHandlerCount > 1) && (value.result === 1);
    },
});</pre>
handler count: ${retryJsonHandlerCount}
result: <pre>${lText.htmlescape(JSON.stringify(json3, null, 4))}</pre>`);

        return echo.join('') + '<br>' + this._getEnd();
    }

    public undiciGetResponseJson1(): any[] {
        return [1, {
            'data': 'This is test data from undiciGetResponseJson1',
            'timestamp': lTime.stamp()
        }];
    }

    public undiciGetResponseJson2(): any[] {
        return [1, {
            'name': 'Kebab Framework',
            'version': kebab.VER,
            'features': ['GET request with JSON parsing', 'Automatic JSON parsing', 'Simple and clean API']
        }];
    }

    /** --- 测试 ProxyAgent --- */
    private readonly _undiciProxyAgent = lUndici.getProxyAgent('http://192.168.31.10:20809');

    public async undiciProxy(): Promise<string> {
        const echo = [];

        const res = await lUndici.get('https://www.google.com/', { 'reuse': this._undiciProxyAgent });
        echo.push(`<pre>lUndici.get('https://www.google.com/', { 'reuse': this._undiciProxyAgent });</pre>
headers: <pre>${JSON.stringify(res.headers, null, 4)}</pre>
content: <pre>${lText.htmlescape((await res.getContent())?.toString().slice(0, 500) ?? 'null')}</pre>
error: ${JSON.stringify(res.error)}`);

        return echo.join('') + '<br><br>' + this._getEnd();

    }

    public async scan(): Promise<kebab.Json> {
        const link = await this._scanLink();
        if (!link) {
            return [0, 'Failed, link can not be connected.'];
        }
        const s = this._get['s'] ?? 'db';

        const echo = [];
        const scan = await lScan.get(link, undefined, { 'ttl': 30, 'ctr': this });
        const token = scan.getToken();
        echo.push(`<pre>const scan = await lScan.get(this, link, undefined, { 'ttl': 30, 'ctr': this });
const token = scan.getToken();</pre>
token: ${token ?? 'null'}<br><br>
Scan status: <b id="status" style="color: red;">Waiting...</b><br>
Poll count: <span id="count">0</span>, expiration date: <span id="exp"></span><br><br>
Simulated scan URL: http://www.test.simu/scan?token=${token ?? 'null'} (QR Code can be generated)<br><br>
<input type="button" value="Visit the simulated URL" onclick="this.disabled=true;document.getElementById('url').innerText='http://www.test.simu/scan?token=${token ?? 'null'}';visit();"><br><br>
<div style="border: solid 1px rgba(0,0,0,.3); box-shadow: 0 5px 20px rgba(0, 0, 0, .25); width: 90%; margin: auto;">
    <div id="url" style="background: rgba(0,0,0,.07); border-bottom: solid 1px rgba(0,0,0,.3); padding: 10px;">about:blank</div>
    <div id="content" style="height: 200px; font-size: 16px; display: flex; justify-content: center; align-items: center; flex-direction: column;"></div>
</div>
<script>
var token = '${token ?? 'null'}';
var count = 0;
function poll() {
    fetch('${this._config.const.urlBase}test/scan1?s=${s}', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: 'token=${token ?? 'null'}'
    }).then(function(r) {
        return r.json();
    }).then(function(j) {
        ++count;
        document.getElementById('status').innerText = j.msg;
        document.getElementById('count').innerText = count;
        if (j.result > 0) {
            document.getElementById('exp').innerText = j.exp;
            setTimeout(poll, 1000);
        }
    }).catch(function(e) {
        ++count;
        document.getElementById('status').innerText = 'Network error.';
        document.getElementById('count').innerText = count;
        setTimeout(poll, 1000);
    });
}
poll();

function visit() {
    document.getElementById('content').innerText = 'Loading...';
    fetch('${this._config.const.urlBase}test/scan2?s=${s}', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: 'token=${token ?? 'null'}'
    }).then(function(r) {
        return r.json();
    }).then(function(j) {
        if (j.result > 0) {
            document.getElementById('content').innerHTML = 'Are you sure logged in the computer?<br><br><button id="confirm" style="padding: 10px 20px;" onclick="this.disabled=true;confirm()">Confirm</button>';
        }
        else {
            document.getElementById('content').innerText = j.msg;
        }
    });
}

function confirm() {
    fetch('${this._config.const.urlBase}test/scan3?s=${s}', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: 'token=${token ?? 'null'}'
    }).then(function(r) {
        return r.json();
    }).then(function(j) {
        if (j.result > 0) {
            document.getElementById('content').innerText = 'Finish the operation!';
        }
        else {
            document.getElementById('content').innerText = j.msg;
        }
    });
}
</script>`);

        return '<a href="' + this._config.const.urlBase + 'test/scan?s=db">db</a> | ' +
        '<a href="' + this._config.const.urlBase + 'test/scan?s=kv">kv</a> | ' +
        '<a href="' + this._config.const.urlBase + 'test">Return</a>' + echo.join('') + '<br>' + this._getEnd();
    }

    public async scan1(): Promise<kebab.Json> {
        const link = await this._scanLink();
        if (!link) {
            return [0, 'Failed, link can not be connected.'];
        }

        const scan = await lScan.get(link, this._post['token'], {
            'ctr': this
        });
        const rtn = await scan.poll();
        switch (rtn) {
            case -3: {
                return [0, 'System error.'];
            }
            case -2: {
                return [0, 'Token has expired.'];
            }
            case -1: {
                return [1, 'Waiting...', { 'exp': scan.getTimeLeft() }];
            }
            case 0: {
                return [1, 'Scanned, waiting for confirmation...', { 'exp': scan.getTimeLeft() }];
            }
        }
        return [0, 'Scan result: ' + JSON.stringify(rtn)];
    }

    public async scan2(): Promise<kebab.Json> {
        const link = await this._scanLink();
        if (!link) {
            return [0, 'Failed, link can not be connected.'];
        }
        if (!await lScan.scanned(link, this._post['token'], {
            'ctr': this
        })) {
            return [0, 'Token has expired.'];
        }
        return [1];
    }

    public async scan3(): Promise<kebab.Json> {
        const link = await this._scanLink();
        if (!link) {
            return [0, 'Failed, link can not be connected.'];
        }
        if (!await lScan.setData(link, this._post['token'], {
            'uid': '5'
        }, {
            'ctr': this
        })) {
            return [0, 'Token has expired.'];
        }
        return [1];
    }

    private async _scanLink(): Promise<kebab.Json> {
        const s = this._get['s'] ?? 'db';
        let link: lDb.Pool | lKv.Kv;
        if (s === 'db') {
            const db = lDb.get(this);
            link = db;
        }
        else {
            const kv = lKv.get(this);
            if (!await kv.ping()) {
                return false;
            }
            if (!kv) {
                return false;
            }
            link = kv;
        }
        return link;
    }

    /**
     * --- 在隔离的三个模拟客户端上演示登录授权的六种操作 ---
     * @returns 操作代码、返回值和各客户端状态；输入或存储失败时返回错误
     */
    public async sessionLogin(): Promise<string | kebab.Json[]> {
        if (this._req.method !== 'GET' && this._req.method !== 'POST') {
            return [-405, 'Use GET or POST.'];
        }
        const kv = lKv.get(this);
        if (!await this._startSession(kv, false, { 'ttl': 600 })) {
            return [-520, 'Could not initialize the example Session.'];
        }
        this._enabledXsrf();
        /** --- 每个访问者独享模拟客户端和 Redis 命名空间，不触碰业务登录 --- */
        let demo = this._session['loginExample'] as ILoginExample | undefined;
        if (!demo) {
            demo = {
                'pre': `example:login:${lCrypto.uuid()}:`,
                'clients': {},
            };
            for (const name of ['A', 'B', 'C']) {
                demo.clients[name] = { 'token': lCrypto.uuid(), 'uid': '', 'previous': '' };
            }
            this._session['loginExample'] = demo;
        }
        let clientName = 'A';
        let subject = 'alice';
        let scope = 'shop-1';
        let version = '1';
        let uidMode = 'current';
        let single = 'no';
        let target = 'others';
        let code = 'Choose a method below. Opening or refreshing this page only reads login records.';
        let result: unknown = null;
        if (this._req.method === 'POST') {
            const v = lCore.v;
            const parsed = this._valibotx(v.object({
                'action': v.picklist(['create', 'get', 'touch', 'remove', 'list', 'revoke']),
                'client': v.picklist(['A', 'B', 'C']),
                'subject': v.picklist(['alice', 'bob']),
                'scope': v.picklist(['shop-1', 'shop-2']),
                'version': v.picklist(['1', '2']),
                'uidMode': v.picklist(['current', 'previous']),
                'single': v.picklist(['no', 'yes']),
                'target': v.union([v.literal('others'), v.pipe(v.string(), v.regex(/^[a-f0-9]{32}$/))]),
            }), this._post);
            if (!parsed.success) {
                return parsed.response;
            }
            const input = parsed.output;
            clientName = input.client;
            subject = input.subject;
            scope = input.scope;
            version = input.version;
            uidMode = input.uidMode;
            single = input.single;
            target = input.target;
            const client = demo.clients[clientName];
            const logins = new lSession.Login(kv, client.token, { 'name': this._sess!.getName(), 'pre': demo.pre, 'ttl': 60 });
            /** --- 使用前一次登录 UID，可验证换号后旧请求无法影响新授权 --- */
            const uid = uidMode === 'previous' ? client.previous : client.uid;
            switch (input.action) {
                case 'create': {
                    const identity = { 'subject': subject, 'scope': scope, 'version': version, 'data': { 'client': clientName } };
                    code = `await logins.create(${JSON.stringify(identity, null, 4)}, { single: ${single === 'yes'} });`;
                    const login = await logins.create(identity, { 'single': single === 'yes' });
                    if (login !== false) {
                        client.previous = client.uid;
                        client.uid = login.uid;
                    }
                    result = login;
                    break;
                }
                case 'get':
                    code = 'await logins.get();';
                    result = await logins.get();
                    break;
                case 'touch':
                    code = `await logins.touch('${uid}');`;
                    result = await logins.touch(uid);
                    break;
                case 'remove':
                    code = `await logins.remove('${uid}');`;
                    result = await logins.remove(uid);
                    break;
                case 'list':
                    code = `await logins.list('${uid}');`;
                    result = await logins.list(uid);
                    break;
                case 'revoke':
                    code = `await logins.revoke('${uid}', '${target}');`;
                    result = await logins.revoke(uid, target);
                    break;
            }
        }
        const echo = [
            '<b>Session.Login: multiple clients</b><br><br>',
            '<a href="' + this._config.const.urlBase + 'test">Return</a><br><br>',
            'This page simulates three clients in your own test namespace. Login TTL: 60 seconds. Reading does not renew it.',
            '<pre>import * as lSession from \'@maiyunnet/kebab/lib/session.js\';\n' +
                'const logins = new lSession.Login(kv, this, { pre: examplePrefix, ttl: 60 });\n' +
                '// Passing this automatically rotates the Session ID on create() and remove().</pre>',
            '<p>Create A and B as alice/shop-1/version 1, then list A. Revoke others from A to remove B. ' +
                'Create A again as bob, then try touch or remove with the previous UID: the result is null.</p>',
            '<p>Scope separates accounts; version filters the list. In real applications, verify the password before create; ' +
                'passing the controller rotates the Session ID automatically on create/remove. Check current account state, ' +
                'version and permissions before touch.</p>',
            '<form method="post" action="' + this._config.const.urlBase + 'test/session-login">',
            '<input type="hidden" name="_xsrf" value="' + lText.htmlescape(this._xsrf) + '">',
        ];
        for (const field of [
            { 'name': 'client', 'label': 'Client', 'value': clientName, 'values': ['A', 'B', 'C'] },
            { 'name': 'subject', 'label': 'Account for create', 'value': subject, 'values': ['alice', 'bob'] },
            { 'name': 'scope', 'label': 'Scope for create', 'value': scope, 'values': ['shop-1', 'shop-2'] },
            { 'name': 'version', 'label': 'Version for create', 'value': version, 'values': ['1', '2'] },
            { 'name': 'single', 'label': 'Single login for create', 'value': single, 'values': ['no', 'yes'] },
            { 'name': 'uidMode', 'label': 'UID for touch/remove/list/revoke', 'value': uidMode, 'values': ['current', 'previous'] },
        ]) {
            echo.push(`<label>${field.label}: <select name="${field.name}">`);
            for (const value of field.values) {
                echo.push(`<option${value === field.value ? ' selected' : ''}>${value}</option>`);
            }
            echo.push('</select></label><br>');
        }
        echo.push('<label>Revoke target (others or a login UID): <input name="target" value="' +
            lText.htmlescape(target) + '"></label><br><br>');
        for (const action of ['create', 'get', 'touch', 'remove', 'list', 'revoke']) {
            echo.push(`<button name="action" value="${action}" style="margin-right:8px">${action}</button>`);
        }
        echo.push('</form><br><b>Method call:</b><pre>' + lText.htmlescape(code) + '</pre>',
            '<b>Result:</b><pre>' + lText.htmlescape(JSON.stringify(result, null, 4)) + '</pre>',
            '<p>true: completed; null: no active login or stale UID; false: invalid input or storage failure. ' +
                'Before the first create, UID is empty and UID-based methods return false.</p>',
            '<b>Client snapshots — get(), without renewal:</b>');
        for (const [name, client] of Object.entries(demo.clients)) {
            echo.push(`<pre>${lText.htmlescape(JSON.stringify({
                'client': name, 'currentUid': client.uid, 'previousUid': client.previous,
                'login': await new lSession.Login(kv, client.token, { 'name': this._sess!.getName(), 'pre': demo.pre, 'ttl': 60 }).get(),
            }, null, 4))}</pre>`);
        }
        return echo.join('') + '<br>' + this._getEnd();
    }

    public async session(): Promise<string | kebab.Json[]> {
        const retur: kebab.Json[] = [];
        if (!(this._checkInput(this._get, {
            's': ['require', ['db', 'kv'], [0, 'Object not found.']],
            'auth': [['', '1'], [0, 'Bad request.']],
            'value': []
        }, retur))) {
            return retur;
        }

        const echo = ['<pre>'];

        let link: lDb.Pool | lKv.Kv | false;
        if (this._get['s'] === 'db') {
            link = lDb.get(this);
            echo.push('link = lDb.get(this);\n');
        }
        else {
            link = lKv.get(this);
            if (!await link.ping()) {
                return [0, 'Failed, Redis can not be connected.'];
            }
            echo.push('link = lKv.get(this);\n');
        }

        if (this._get['auth'] === '') {
            const r = await this._startSession(link, false, { 'ttl': 60 });
            echo.push(`await this._startSession(link, false, {'ttl': 60});  // ${r}
JSON.stringify(this._session);</pre>` + lText.htmlescape(JSON.stringify(this._session)));

            this._session['value'] = lText.logicalOr(this._get['value'], 'ok');
            echo.push(`<pre>this._session['value'] = '${lText.logicalOr(this._get['value'], 'ok')}';
JSON.stringify(this._session);</pre>` + lText.htmlescape(JSON.stringify(this._session)));

            return '<a href="' + this._config.const.urlBase + 'test/session?s=' + this._get['s'] + '">Default</a> | ' +
                '<a href="' + this._config.const.urlBase + 'test/session?s=' + this._get['s'] + '&value=aaa">Set "aaa"</a> | ' +
                '<a href="' + this._config.const.urlBase + 'test/session?s=' + this._get['s'] + '&value=bbb">Set "bbb"</a> | ' +
                '<a href="' + this._config.const.urlBase + 'test">Return</a>' + echo.join('') + '<br><br>' + this._getEnd();
        }
        else {
            // --- AUTH 模式 ---
            const r = await this._startSession(link, true, { 'ttl': 60 });
            if (Object.keys(this._post).length > 0) {
                if (this._session['count'] === undefined) {
                    this._session['count'] = 1;
                }
                else {
                    ++this._session['count'];
                }
                return [1, { 'txt': 'this._session: ' + JSON.stringify(this._session) + '\nToken: ' + this._sess!.getToken(), 'token': this._sess?.getToken(), '_auth': this._getBasicAuth('token', this._sess!.getToken()) }];
            }
            else {
                echo.push(`await this._startSession(link, true, {'ttl': 60});  // ${r}
JSON.stringify(this._session));</pre>` + lText.htmlescape(JSON.stringify(this._session)));

                this._session['value'] = lTime.format(this, 'H:i:s');
                echo.push(`<pre>this._session['value'] = '${lTime.format(this, 'H:i:s')}';
JSON.stringify(this._session);</pre>` + lText.htmlescape(JSON.stringify(this._session)));

                echo.push(`<br><br><input type="button" value="Post with header" onclick="document.getElementById('result').innerText='Waiting...';fetch('${this._config.const.urlBase}test/session?s=${this._get['s']}&auth=1',{method:'POST',credentials:'omit',headers:{'Authorization':document.getElementById('_auth').innerText,'content-type':'application/x-www-form-urlencoded'},body:'key=val'}).then(function(r){return r.json();}).then(function(j){document.getElementById('result').innerText=j.txt;document.getElementById('token').innerText=j.token;document.getElementById('_auth').innerText=j._auth;});"><input type='button' value="Post without header" style="margin-left: 10px;" onclick="document.getElementById('result').innerText='Waiting...';fetch('${this._config.const.urlBase}test/session?s=${this._get['s']}&auth=1',{method:'POST',credentials:'omit',headers:{'content-type':'application/x-www-form-urlencoded'},body:'key=val'}).then(function(r){return r.json();}).then(function(j){document.getElementById('result').innerText=j.txt;});"><br><br>
Token: <span id="token">${this._sess!.getToken()}</span><br>
Post Authorization header: <span id="_auth">${this._getBasicAuth('token', this._sess!.getToken())}</span><br><br>
Result:<pre id="result">Nothing.</pre>`);

                return '<a href="' + this._config.const.urlBase + 'test">Return</a>' + echo.join('') + this._getEnd();
            }
        }
    }

    public sql(): string {
        const echo: string[] = [];
        let sql = lSql.get({
            'service': this._get['s'] === 'pgsql' ? lSql.ESERVICE.PGSQL : lSql.ESERVICE.MYSQL,
            'ctr': this,
            'pre': 'test'
        });
        switch (this._get['type']) {
            case 'insert': {
                let s = sql.insert('user').values(['name', 'age'], [
                    ['Ah', '16'],
                    ['Bob', '24']
                ]).getSql();
                let sd = sql.getData();
                echo.push(`<pre>sql.insert('user').values(['name', 'age'], [
    ['Ah', '16'],
    ['Bob', '24']
]);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                s = sql.insert('user').values(['name', 'age'], ['Ah', '16']).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.insert('user').values(['name', 'age'], ['Ah', '16']);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                s = sql.insert('user', true).values(['name', 'age'], ['Ah', '16']).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.insert('user', true).values(['name', 'age'], ['Ah', '16']);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                s = sql.insert('user').values({ 'name': 'Bob', 'age': '24' }).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.insert('user').values({ 'name': 'Bob', 'age': '24' });</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                // --- insert 中使用函数（必须用 lSql.raw 显式标记，普通数组按普通值绑定） ---

                s = sql.insert('geo').values({ 'point': lSql.raw('ST_POINTFROMTEXT(?)', ['POINT(122.147775 30.625014)']) }).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.insert('geo').values({ 'point': lSql.raw('ST_POINTFROMTEXT(?)', ['POINT(122.147775 30.625014)']) });</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                s = sql.insert('geo').values(['name', 'point', 'point2', 'polygon', 'json'], [
                    [
                        'POINT A', lSql.raw('ST_POINTFROMTEXT(?)', ['POINT(122.147775 30.625015)']), { 'x': 1, 'y': 1 }, [
                            { 'x': 1, 'y': 1 },
                            { 'x': 2, 'y': 2 },
                            { 'x': 3, 'y': 3 },
                            { 'x': 1, 'y': 1 }
                        ],
                        lSql.json({ 'x': { 'y': 'ghi' } })
                    ],
                    [
                        'POINT B', lSql.raw('ST_POINTFROMTEXT(?)', ['POINT(123.147775 30.625016)']), { 'x': 1, 'y': 1 }, null, null
                    ]
                ]).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.insert('geo').values(['name', 'point', 'point2', 'polygon', 'json'], [
    [
        'POINT A', lSql.raw('ST_POINTFROMTEXT(?)', ['POINT(122.147775 30.625015)']), { 'x': 1, 'y': 1 }, [
            { 'x': 1, 'y': 1 },
            { 'x': 2, 'y': 2 },
            { 'x': 3, 'y': 3 },
            { 'x': 1, 'y': 1 }
        ],
        lSql.json({ 'x': { 'y': 'ghi' } })
    ],
    [
        'POINT B', lSql.raw('ST_POINTFROMTEXT(?)', ['POINT(123.147775 30.625016)']), { 'x': 1, 'y': 1 }, null, null
    ]
]);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}`);
                break;
            }
            case 'select': {
                let s = sql.select('*', 'user').getSql();
                let sd = sql.getData();
                echo.push(`<pre>sql.select('*', 'user');</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                s = sql.select(['id', 'name'], 'user').getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select(['id', 'name'], 'user');</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                s = sql.select('*', ['user', 'order']).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select('*', ['user', 'order']);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                s = sql.select('*', ['db1.user', 'db2.user']).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select('*', ['db1.user', 'db2.user']);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                s = sql.select(['order.no', 'user.nick'], ['order']).leftJoin('user', { 'order.user_id': lSql.column('user.id'), 'state': '1' }).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select(['order.no', 'user.nick'], ['order']).leftJoin('user', { 'order.user_id': lSql.column('user.id'), 'state': '1' });</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                s = sql.select(['o.*', 'u.nick as unick'], ['order o']).leftJoin('`user` AS u', { 'o.user_id': lSql.column('u.id'), 'u.state': '1' }).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select(['o.*', 'u.nick as unick'], ['order o']).leftJoin('\`user\` AS u', { 'o.user_id': lSql.column('u.id'), 'u.state': '1' });</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                const data = this._get['s'] === 'pgsql' ?
                    [`IFNULL(user.nick, '') nick`, `IFNULL(user.nick, 'a2') nick2`] :
                    [`IFNULL(user.nick, "") nick`, `IFNULL(user.nick, "a2") nick2`];
                s = sql.select(['SUM(user.age) age', 'UTC_TIMESTAMP', 'FROM_UNIXTIME(user.time, \'%Y-%m\') as time', ...data], 'order').leftJoin('user', { 'order.user_id': lSql.column('user.id') }).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select(['SUM(user.age) age', 'UTC_TIMESTAMP', 'FROM_UNIXTIME(user.time, \\'%Y-%m\\') as time', \`${data[0]}\`, \`${data[1]}\`], 'order').leftJoin('user', { 'order.user_id': lSql.column('user.id') });</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                s = sql.select('*', 'order').leftJoin('user', { 'order.user_id': lSql.column('user.id') }, '_0').leftJoin('group a', { 'order.group_id': lSql.column('a.id') }, '_0').getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select('*', 'order').leftJoin('user', { 'order.user_id': lSql.column('user.id') }, '_0').leftJoin('group a', { 'order.group_id': lSql.column('a.id') }, '_0');</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                s = sql.select('*', 'order').where({ 'a': 1, 'b': 2 }).unionAll(sql.copy('abc')).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select('*', 'order').where({ 'a': 1, 'b': 2 }).unionAll(sql.copy('abc'));</pre>
                <b>getSql() :</b> ${s}<br>
                <b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
                <b>format() :</b> ${sql.format(s, sd)}<hr>`);

                sql = sql.copy('abcd', { 'where': { 'c': 2 } });
                s = sql.getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.copy('abcd', { 'where': { 'c': 2 } });</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}`);
                break;
            }
            case 'update': {
                // --- 1, 2 ---

                let s = sql.update('user', [['age', '+', '1'], ['month', '=', '5'], { 'name': 'Serene', 'nick': lSql.column('name') }, ['year', '+', lSql.column('age')]]).where({ 'name': 'Ah' }).getSql();
                let sd = sql.getData();
                echo.push(`<pre>sql.update('user', [['age', '+', '1'], ['month', '=', '5'], { 'name': 'Serene', 'nick': lSql.column('name') }, ['year', '+', lSql.column('age')]]).where({ 'name': 'Ah' });</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                // --- 3：原生 SQL 表达式使用 lSql.raw() 显式标记；普通数组（即使含括号）一律按普通参数绑定 ---

                s = sql.update('user', {
                    'name': 'Serene',
                    'type': lSql.raw('(CASE `id` WHEN 1 THEN ? WHEN 2 THEN ? END)', ['val1', 'val2']),
                    'tags': ['Item (1)']
                }).where({ 'name': 'Ah' }).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.update('user', {
    'name': 'Serene',
    'type': lSql.raw('(CASE \`id\` WHEN 1 THEN ? WHEN 2 THEN ? END)', ['val1', 'val2']),
    'tags': ['Item (1)']
}).where({ 'name': 'Ah' });</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                // --- # ---

                s = sql.update('user', { 'age': lSql.column('age_verify'), 'date': '#12', 'he': ['he2'] }).where({ 'date_birth': '2001' }).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.update('user', { 'age': lSql.column('age_verify'), 'date': '#12', 'he': ['he2'] }).where({ 'date_birth': '2001' });</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                // --- update order limit ---

                s = sql.update('user', { 'he': 'he2' }).where([ ['birth', '>', '2001'] ]).by('birth').limit(0, 10).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.update('user', { 'he': 'he2' }).where([ ['birth', '>', '2001'] ]).by('birth').limit(0, 10);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}`);

                // --- JSON/jsonb 字段使用 json() 显式标记 ---

                s = sql.update('json', {
                    'json1': lSql.json({ 'key': 'val', 'key2': 'val2' }),
                    'json2': lSql.json([ { 'k1': 'v1' }, { 'k2': 'v2' } ]),
                    'json3': lSql.json({ 'x': 1, 'y': 2 }),
                    'json4': lSql.json([]),
                    'json5': lSql.json({})
                }).where({ 'id': 1 }).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.update('json', {
    'json1': lSql.json({ 'key': 'val', 'key2': 'val2' }),
    'json2': lSql.json([ { 'k1': 'v1' }, { 'k2': 'v2' } ]),
    'json3': lSql.json({ 'x': 1, 'y': 2 }),
    'json4': lSql.json([]),
    'json5': lSql.json({})
}).where({ 'id': 1 });</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}`);

                break;
            }
            case 'upsert': {
                // --- 对象形式 ---
                let s = sql.insert('user').values({ 'id': 1, 'name': 'Bob', 'age': 25 }).upsert({ 'name': 'Updated Bob', 'age': 26 }).getSql();
                let sd = sql.getData();
                echo.push(`<pre>sql.insert('user').values({ 'id': 1, 'name': 'Bob', 'age': 25 }).upsert({ 'name': 'Updated Bob', 'age': 26 });</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                // --- 数组形式 ---
                s = sql.insert('user').values(['id', 'name', 'age'], [1, 'Alice', 30]).upsert({ 'name': 'Updated Alice', 'age': 31 }).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.insert('user').values(['id', 'name', 'age'], [1, 'Alice', 30]).upsert({ 'name': 'Updated Alice', 'age': 31 });</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                // --- 列引用 ---
                s = sql.insert('user').values({ 'id': 1, 'name': 'Charlie', 'age': 35 }).upsert([ { 'name': 'abc' }, ['age', '+', lSql.column('age')] ]).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.insert('user').values({ 'id': 1, 'name': 'Charlie', 'age': 35 }).upsert([ { 'name': 'abc' }, ['age', '+', lSql.column('age')] ]);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                // --- 多字段 ---
                s = sql.insert('user').values({ 'id': 1, 'name': 'Dave', 'age': 40, 'city': 'Beijing' }).upsert({ 'name': 'Updated Dave', 'age': 41, 'city': 'Shanghai' }).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.insert('user').values({ 'id': 1, 'name': 'Dave', 'age': 40, 'city': 'Beijing' }).upsert({ 'name': 'Updated Dave', 'age': 41, 'city': 'Shanghai' });</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}`);
                break;
            }
            case 'delete': {
                const s = sql.delete('user').where({ 'id': '1' }).getSql();
                const sd = sql.getData();
                echo.push(`<pre>sql.delete('user').where({ 'id': '1' });</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}`);
                break;
            }
            case 'json': {
                // --- json contains ---
                let s = sql.select('*', 'user').where([['info', lSql.EJSON.CONTAINS, { 'a': 1 }]]).getSql();
                let sd = sql.getData();
                echo.push(`<pre>sql.select('*', 'user').where([['info', lSql.EJSON.CONTAINS, { 'a': 1 }]]);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                // --- json contained by ---
                s = sql.select('*', 'user').where([['info', lSql.EJSON.CONTAINED_BY, { 'a': 1, 'b': 2 }]]).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select('*', 'user').where([['info', lSql.EJSON.CONTAINED_BY, { 'a': 1, 'b': 2 }]]);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                // --- json key exists ---
                s = sql.select('*', 'user').where([['info', lSql.EJSON.HAS_KEY, 'age']]).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select('*', 'user').where([['info', lSql.EJSON.HAS_KEY, 'age']]);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                // --- json any key exists ---
                s = sql.select('*', 'user').where([['info', lSql.EJSON.HAS_ANY_KEYS, ['age', 'name']]]).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select('*', 'user').where([['info', lSql.EJSON.HAS_ANY_KEYS, ['age', 'name']]]);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                // --- json all keys exist ---
                s = sql.select('*', 'user').where([['info', lSql.EJSON.HAS_ALL_KEYS, ['age', 'name']]]).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select('*', 'user').where([['info', lSql.EJSON.HAS_ALL_KEYS, ['age', 'name']]]);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                // --- overlaps ---
                s = sql.select('*', 'test').where([['tags', lSql.EJSON.OVERLAPS, ['a', 'b']]]).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select('*', 'test').where([['tags', lSql.EJSON.OVERLAPS, ['a', 'b']]]);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}`);
                break;
            }
            case 'where': {
                let s = sql.select('*', 'user').where([{ 'city': 'la' }, ['age', '>', '10'], ['level', 'in', ['1', '2', '3']], ['age + age2 + age3 + 10', '>', 20]]).getSql();
                let sd = sql.getData();
                echo.push(`<pre>sql.select('*', 'user').where([{ 'city': 'la' }, ['age', '>', '10'], ['level', 'in', ['1', '2', '3']], ['age + age2 + age3 + 10', '>', 20]]);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                s = sql.update('order', { 'state': '1' }).where({
                    '$or': [{
                        'type': '1'
                    }, {
                        'type': '2'
                    }],
                    '$or-2': [{
                        'type2': '3'
                    }, {
                        'type2': '4'
                    }],
                    '$or-other': [{
                        'type3': '5'
                    }, {
                        'type3': '6'
                    }]
                }).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.update('order', { 'state': '1' }).where({
    '$or': [{
        'type': '1'
    }, {
        'type': '2'
    }],
    '$or-2': [{
        'type2': '3'
    }, {
        'type2': '4'
    }],
    '$or-other': [{
        'type3': '5'
    }, {
        'type3': '6'
    }]
});</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                s = sql.update('order', { 'state': '1' }).where({
                    'user_id': '2',
                    'state': ['1', '2', '3'],
                    '(a, b, c)': [['1', '2', '3'], ['4', '5', '6']],
                    '$or': [{ 'type': '1', 'find': '0' }, { 'type': '2', 'find': '1' }, [['type', '<', '-1']]]
                }).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.update('order', { 'state': '1' }).where({
    'user_id': '2',
    'state': ['1', '2', '3'],
    '(a, b, c)': [['1', '2', '3'], ['4', '5', '6']],
    '$or': [{ 'type': '1', 'find': '0' }, { 'type': '2', 'find': '1' }, [['type', '<', '-1']]]
});</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                s = sql.select('*', 'user').where({
                    'time_verify': lSql.column('time_add')
                }).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select('*', 'user').where({
    'time_verify': lSql.column('time_add')
});</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                s = sql.delete('user').where([
                    [['MATCH(name_sc, name_tc) AGAINST(?)', ['search']], '>=', '0.9']
                ]).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.delete('user').where([
    [['MATCH(name_sc, name_tc) AGAINST(?)', ['search']], '>=', '0.9']
]);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                s = sql.select('*', 'user').where([{ 'city': 'la', 'area': null }, ['age', '>', '10'], ['soft', '<>', null], ['ware', 'IS', null]]).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select('*', 'user').where([{ 'city': 'la', 'area': null }, ['age', '>', '10'], ['soft', '<>', null], ['ware', 'IS', null]]);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                s = sql.select('*', 'user').where([
                    ['info', 'json', { 'a': 1 }]
                ]).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select('*', 'user').where([
    ['info', 'json', { 'a': 1 }]
]);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                // --- 正则匹配：MySQL 用 REGEXP，PostgreSQL 用 ~ ---
                // --- value() 对比 column()：左侧为字面量值，右侧为字段 ---
                s = sql.select('*', 'user').where([
                    [lSql.value('info'), this._get['s'] === 'pgsql' ? '~' : 'REGEXP', lSql.column('pattern')]
                ]).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select('*', 'user').where([
    [lSql.value('info'), '${this._get['s'] === 'pgsql' ? '~' : 'REGEXP'}', lSql.column('pattern')]
]);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                // --- value() 与普通字段混用 ---
                s = sql.select('*', 'user').where([
                    [lSql.value(10), '<', lSql.column('age')]
                ]).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select('*', 'user').where([
    [lSql.value(10), '&lt;', lSql.column('age')]
]);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                // --- 对象条件显式操作符：lSql.op() 与 Mod.op() ---
                s = sql.select('*', 'product').where({
                    'price': lSql.op('<', 0),
                    'stock': lSql.op('>=', 10),
                    'status': mTest.op('NOT IN', ['draft', 'archived']),
                    'name': mTest.op('LIKE', '%kebab%'),
                }).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select('*', 'product').where({
    'price': lSql.op('&lt;', 0),
    'stock': lSql.op('&gt;=', 10),
    'status': mTest.op('NOT IN', ['draft', 'archived']),
    'name': mTest.op('LIKE', '%kebab%'),
});</pre>
<b>getSql() :</b> ${lText.htmlescape(s)}<br>
<b>getData():</b> <pre>${lText.htmlescape(lText.stringifyJson(sd, 4))}</pre>
<b>format() :</b> ${lText.htmlescape(sql.format(s, sd))}`);
                break;
            }
            case 'having': {
                let s = sql.select(['id', 'name', '(6371 * ACOS(COS(RADIANS(31.239845)) * COS(RADIANS(`lat`)) * COS(RADIANS(`lng`) - RADIANS(121.499662)) + SIN(RADIANS(31.239845)) * SIN(RADIANS(`lat`)))) AS distance'], 'location').having([
                    ['distance', '<', '2']
                ]).getSql();
                let sd = sql.getData();
                echo.push(`<pre>sql.select(['id', 'name', '(6371 * ACOS(COS(RADIANS(31.239845)) * COS(RADIANS(\`lat\`)) * COS(RADIANS(\`lng\`) - RADIANS(121.499662)) + SIN(RADIANS(31.239845)) * SIN(RADIANS(\`lat\`)))) AS distance'], 'location').having([
    ['distance', '<', '2']
]);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                s = sql.select(['id', 'name',
                    lSql.raw(
                        '(6371 * ACOS(COS(RADIANS(?)) * COS(RADIANS(`lat`)) * COS(RADIANS(`lng`) - RADIANS(?)) + SIN(RADIANS(?)) * SIN(RADIANS(`lat`)))) AS distance',
                        ['31.239845', '121.499662', '31.239845']
                    )
                ], 'location').having([
                    ['distance', '<', '2']
                ]).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select(['id', 'name',
    lSql.raw(
        '(6371 * ACOS(COS(RADIANS(?)) * COS(RADIANS(\`lat\`)) * COS(RADIANS(\`lng\`) - RADIANS(?)) + SIN(RADIANS(?)) * SIN(RADIANS(\`lat\`)))) AS distance',
        ['31.239845', '121.499662', '31.239845']
    )
], 'location').having([
    ['distance', '<', '2']
]);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}`);
                break;
            }
            case 'by': {
                let s = sql.select('*', 'test').by('id').getSql();
                let sd = sql.getData();
                echo.push(`<pre>sql.select('*', 'test').by('id');</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                s = sql.select('*', 'test').by(['index', 'id']).getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select('*', 'test').by(['index', 'id']);</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                s = sql.select('*', 'test').by(['index', ['id', 'ASC']], 'DESC').getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.select('*', 'test').by(['index', ['id', 'ASC']], 'DESC');</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}`);
                break;
            }
            case 'seek': {
                echo.push(`<p><b>Without cursor values, seek() and by() generate the same first-batch SQL.</b>
With cursor values, seek() adds a WHERE boundary and sets ORDER BY. Compare the two next-batch examples below:
by() + OFFSET skips rows by position, while seek() continues after the preceding batch's last row.</p>
<p>by() only sets ORDER BY;
do not call by() again after seek(). Call seek() before limit().
Cursor fields must be non-null and jointly unique. Pass large integer IDs as strings.</p>`);
                sql.select(['t.id', 't.time_add'], 'test t').where([
                    ['t.time_add', '>=', 1700000000],
                    ['t.time_add', '<=', 1700600000],
                ]);
                echo.push(`<pre>sql.select(['t.id', 't.time_add'], 'test t').where([
    ['t.time_add', '&gt;=', 1700000000],
    ['t.time_add', '&lt;=', 1700600000],
]);</pre>`);

                // --- 同一筛选条件，对比普通排序与游标定位 ---
                const sorted = sql.copy().by(['t.time_add', 't.id'], 'DESC').limit(2);
                echo.push(`<b>by(): sort only</b>
<pre>const sorted = sql.copy().by(['t.time_add', 't.id'], 'DESC').limit(2);</pre>
<b>getSql():</b> ${lText.htmlescape(sorted.getSql())}<br>
<b>getData():</b><pre>${lText.htmlescape(lText.stringifyJson(sorted.getData(), 4))}</pre>
<p>This always reads the first two rows of the current matching result.</p><hr>`);

                const offsetNext = sql.copy().by(['t.time_add', 't.id'], 'DESC').limit(2, 2);
                echo.push(`<b>by() + OFFSET: next batch by position</b>
<pre>const offsetNext = sql.copy().by(['t.time_add', 't.id'], 'DESC').limit(2, 2);</pre>
<b>getSql():</b> ${lText.htmlescape(offsetNext.getSql())}<br>
<b>getData():</b><pre>${lText.htmlescape(lText.stringifyJson(offsetNext.getData(), 4))}</pre>
<p>limit(offset, count) skips the first two matching rows. Larger offsets require skipping more rows;
new rows inserted before that position can shift subsequent pages.</p><hr>`);

                const next = sql.copy().seek(['t.time_add', 't.id'], [1700500000, '9007199254740993']).limit(2);
                echo.push(`<b>seek() with a cursor: next batch after a row</b>
<pre>const next = sql.copy().seek(
    ['t.time_add', 't.id'], [1700500000, '9007199254740993']
).limit(2);</pre>
<b>getSql():</b> ${lText.htmlescape(next.getSql())}<br>
<b>getData():</b><pre>${lText.htmlescape(lText.stringifyJson(next.getData(), 4))}</pre>
<p>This adds a WHERE boundary based on the last row's time_add and id, with no OFFSET.
Use the actual last row from the preceding batch as the cursor; the values here are illustrative.
A matching composite index lets the database locate that boundary.</p><hr>`);

                const first = sql.copy().seek(['t.time_add', 't.id']).limit(2);
                echo.push(`<b>seek() without a cursor: same SQL as by() for the first batch</b>
<pre>const first = sql.copy().seek(['t.time_add', 't.id']).limit(2);</pre>
<b>getSql():</b> ${lText.htmlescape(first.getSql())}<br>
<b>getData():</b><pre>${lText.htmlescape(lText.stringifyJson(first.getData(), 4))}</pre>
<p>Without a cursor, seek() generates the same SQL as the by() first-batch example above.
It is the cursor values in the preceding seek() example that add the WHERE boundary.</p><hr>`);

                const previous = sql.copy().seek(['t.time_add', 't.id'], [1700500000, '9007199254740993'], 'ASC').limit(2);
                echo.push(`<pre>const previous = sql.copy().seek(
    ['t.time_add', 't.id'], [1700500000, '9007199254740993'], 'ASC'
).limit(2);</pre>
<b>getSql():</b> ${lText.htmlescape(previous.getSql())}<br>
<b>getData():</b><pre>${lText.htmlescape(lText.stringifyJson(previous.getData(), 4))}</pre>
<p>SQL seek() scans the previous batch in ASC order; reverse the rows for DESC display.
Model allCursor(..., { before: true }) handles that reversal automatically.</p><hr>`);

                const unpaged = first.copy(undefined, { 'order': false, 'limit': false });
                echo.push(`<pre>const unpaged = first.copy(undefined, { 'order': false, 'limit': false });</pre>
<b>getSql():</b> ${lText.htmlescape(unpaged.getSql())}<br>
<b>getData():</b><pre>${lText.htmlescape(lText.stringifyJson(unpaged.getData(), 4))}</pre>
<b>first remains:</b> ${lText.htmlescape(first.getSql())}<br><br>
copy() removes the outer ordering and pagination without changing the original.<br>
It keeps WHERE conditions, including any cursor boundary; estimate the base filter before adding a cursor.`);
                break;
            }
            case 'field': {
                echo.push(`<pre>sql.field('abc');</pre>` + sql.field('abc'));
                echo.push(`<pre>sql.field('abc', 'a_');</pre>` + sql.field('abc', 'a_'));
                echo.push(`<pre>sql.field('x.abc');</pre>` + sql.field('x.abc'));
                echo.push(`<pre>sql.field('def f');</pre>` + sql.field('def f'));
                echo.push(`<pre>sql.field('def \`f\`', 'a_');</pre>` + sql.field('def `f`', 'a_'));
                echo.push(`<pre>sql.field('x.def f');</pre>` + sql.field('x.def f'));
                echo.push(`<pre>sql.field('x.def as f');</pre>` + sql.field('x.def as f'));
                echo.push(`<pre>sql.field('SUM(num) all');</pre>` + sql.field('SUM(num) all'));
                echo.push(`<pre>sql.field('SUM(x.num) all');</pre>` + sql.field('SUM(x.num) all'));
                echo.push(`<pre>sql.field('SUM(x.\`num\`) all');</pre>` + sql.field('SUM(x.`num`) all'));
                echo.push(`<pre>sql.field('FROM_UNIXTIME(time, \\'%Y-%m-%d\\') time');</pre>` + sql.field(`FROM_UNIXTIME(time, '%Y-%m-%d') time`));
                echo.push(`<pre>sql.field('(6371 * ACOS(COS(RADIANS(31.239845)) * COS(RADIANS(lat)) * COS(RADIANS(\`lng\`) - RADIANS(121.499662)) + SIN(RADIANS(31.239845)) * SIN(RADIANS(\`lat\`))))');</pre>` + sql.field('(6371 * ACOS(COS(RADIANS(31.239845)) * COS(RADIANS(lat)) * COS(RADIANS(`lng`) - RADIANS(121.499662)) + SIN(RADIANS(31.239845)) * SIN(RADIANS(`lat`))))'));
                echo.push(`<pre>sql.field('MATCH(name_sc, name_tc) AGAINST("ok") tmp'));</pre>` + sql.field('MATCH(name_sc, name_tc) AGAINST("ok") tmp'));
                echo.push(`<pre>sql.field('a\\'bc');</pre>` + sql.field('a\'bc'));
                echo.push(`<pre>sql.field('\`a\`WHERE\`q\` = SUM(0) AND \`b\` = "abc" LEFT JOIN \`abc\`');</pre>` + sql.field('`a`WHERE`q` = SUM(0) AND `b` = "abc" LEFT JOIN `abc`'));
                echo.push(`<pre>sql.field('TEST(UTC_TIMESTAMP)');</pre>` + sql.field('TEST(UTC_TIMESTAMP)'));
                echo.push(`<pre>sql.field('a + b + 10 + c');</pre>` + sql.field('a + b + 10 + c'));
                echo.push(`<pre>sql.field('*');</pre>` + sql.field('*'));
                break;
            }
            case 'hint': {
                let s = sql.hint('INDEX(`supply_date_0_0` `idx_supply_date_query`)').select('*', 'supply_date_0_0').getSql();
                let sd = sql.getData();
                echo.push(`<pre>sql.hint('INDEX(\`supply_date_0_0\` \`idx_supply_date_query\`)').select('*', 'supply_date_0_0');</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}<hr>`);

                s = sql.hint('INDEX(`supply_date_0_0` `idx_supply_date_query`) NO_INDEX(`supply_date_0_0` `idx_old`)').select('*', 'supply_date_0_0').getSql();
                sd = sql.getData();
                echo.push(`<pre>sql.hint('INDEX(\`supply_date_0_0\` \`idx_supply_date_query\`) NO_INDEX(\`supply_date_0_0\` \`idx_old\`)').select('*', 'supply_date_0_0');</pre>
<b>getSql() :</b> ${s}<br>
<b>getData():</b> <pre>${JSON.stringify(sd, undefined, 4)}</pre>
<b>format() :</b> ${sql.format(s, sd)}`);
                break;
            }
            case 'vector': {
                const vec = [0.1, -0.25, 0.5];
                const pgSql = lSql.get({
                    'service': lSql.ESERVICE.PGSQL,
                    'ctr': this,
                });

                pgSql.insert('kb_chunk').values({
                    'kb_id': 7,
                    'content': 'hello vector',
                    'embedding': lSql.vector(vec),
                });
                let s = pgSql.getSql();
                let sd = pgSql.getData();
                echo.push(`<pre>${lText.htmlescape(`sql.insert('kb_chunk').values({
    'kb_id': 7,
    'content': 'hello vector',
    'embedding': lSql.vector([0.1, -0.25, 0.5]),
});`)}</pre>
<b>getSql() :</b> ${lText.htmlescape(s)}<br>
<b>getData():</b> <pre>${lText.htmlescape(JSON.stringify(sd, undefined, 4))}</pre>
<b>format() :</b> ${lText.htmlescape(pgSql.format(s, sd))}<hr>`);

                pgSql.update('kb_chunk', {
                    'embedding': lSql.vector([0.4, 0.5, 0.6]),
                }).where({ 'id': 1, 'kb_id': 7 });
                s = pgSql.getSql();
                sd = pgSql.getData();
                echo.push(`<pre>${lText.htmlescape(`sql.update('kb_chunk', {
    'embedding': lSql.vector([0.4, 0.5, 0.6]),
}).where({ 'id': 1, 'kb_id': 7 });`)}</pre>
<b>getSql() :</b> ${lText.htmlescape(s)}<br>
<b>getData():</b> <pre>${lText.htmlescape(JSON.stringify(sd, undefined, 4))}</pre>
<b>format() :</b> ${lText.htmlescape(pgSql.format(s, sd))}<hr>`);

                pgSql.select(['id', 'content'], 'kb_chunk')
                    .where({ 'kb_id': 7 })
                    .near('embedding', vec, {
                        'metric': lSql.EVECTOR.COSINE,
                        'maxDistance': 0.3,
                        'as': 'distance',
                    })
                    .limit(10);
                s = pgSql.getSql();
                sd = pgSql.getData();
                echo.push(`<pre>${lText.htmlescape(`sql.select(['id', 'content'], 'kb_chunk')
    .where({ 'kb_id': 7 })
    .near('embedding', vec, {
        'metric': lSql.EVECTOR.COSINE,
        'maxDistance': 0.3,
        'as': 'distance',
    })
    .limit(10);`)}</pre>
<b>getSql() :</b> ${lText.htmlescape(s)}<br>
<b>getData():</b> <pre>${lText.htmlescape(JSON.stringify(sd, undefined, 4))}</pre>
<b>format() :</b> ${lText.htmlescape(pgSql.format(s, sd))}<hr>`);

                const parsed = lSql.parseVector('[0.1,-0.25,0.5]');
                const invalid = lSql.get({ 'service': lSql.ESERVICE.PGSQL, 'ctr': this });
                invalid.insert('kb_chunk').values({ 'embedding': lSql.vector([]) });
                echo.push(`<pre>${lText.htmlescape(`lSql.parseVector('[0.1,-0.25,0.5]');
// Invalid vector fails closed:
sql.insert('kb_chunk').values({ 'embedding': lSql.vector([]) });`)}</pre>
<b>parseVector():</b> ${lText.htmlescape(JSON.stringify(parsed))}<br>
<b>invalid getSql():</b> ${lText.htmlescape(JSON.stringify(invalid.getSql()))}<br>
<b>invalid getError():</b> ${lText.htmlescape(invalid.getError())}`);
                break;
            }
        }
        return echo.join('') + '<br><br>' + this._getEnd();
    }

    public consistentHash(): string {
        const echo: string[] = [];

        echo.push(`<pre>lConsistent.hash('abc');</pre>` + lConsistent.hash('abc').toString());
        echo.push(`<pre>lConsistent.hash('thisisnone');</pre>` + lConsistent.hash('thisisnone').toString());
        echo.push(`<pre>lConsistent.hash('haha');</pre>` + lConsistent.hash('haha').toString());

        return echo.join('') + '<br><br>' + this._getEnd();
    }

    public consistentDistributed(): string {
        const echo: string[] = [];

        const servers = ['srv-sh.test.simu', 'srv-cd.test.simu', 'srv-tk.test.simu'];
        const files = [8, 12, 18, 32, 89, 187, 678, 1098, 3012, 8901, 38141, 76291, 99981];
        const map: Record<string, string | null> = {};
        const cons = lConsistent.get();
        cons.add(servers);
        for (const file of files) {
            map[file] = cons.find(file);
        }
        echo.push(`<pre>const servers = ['srv-sh.test.simu', 'srv-cd.test.simu', 'srv-tk.test.simu'];
const files = [8, 12, 18, 32, 89, 187, 678, 1098, 3012, 8901, 38141, 76291, 99981];
const map: Record<string, string | null> = {};
const cons = lConsistent.get();
cons.add(servers);
for (const file of files) {
    map[file] = cons.find(file);
}</pre>`);
        echo.push('<table style="width: 100%;">');
        for (const k in map) {
            const v = map[k];
            echo.push('<tr><th>' + lText.htmlescape(k) + '</th><td>' + lText.htmlescape(v ?? 'null') + ' (' + lConsistent.hash(k).toString() + ')</td></tr>');
        }
        echo.push('</table>');

        cons.add('srv-sg.test.simu');
        const file = files[lCore.rand(0, files.length - 1)];
        // const file = files[3];
        const oldSrv = map[file];
        const newSrv = cons.find(file);
        echo.push(`<pre>cons.add('srv-sg.test.simu');
const file = files[lText.rand(0, files.length - 1)];
const oldSrv = map[file];
const newSrv = cons.find(file);</pre>`);
        echo.push(`<table style="width: 100%;">
    <tr><th>File</th><td>${file}</td></tr>
    <tr><th>Old</th><td>${oldSrv ?? 'null'}</td></tr>
    <tr><th>New</th><td>${newSrv ?? 'null'}</td></tr>
    <tr><th>State</th><td>${((oldSrv === newSrv) ? '<b>Hit</b>' : 'Miss')}</td></tr>
</table>`);

        return echo.join('') + '<br>' + this._getEnd();
    }

    public consistentMigration(): string {
        const echo: string[] = [];

        // --- 生成初始数据，5000 条数据分 5 长表 ---
        const tables = ['table-0', 'table-1', 'table-2', 'table-3', 'table-4'];
        const rows: number[] = [];
        for (let i = 1; i <= 5000; ++i) {
            rows.push(i);
        }
        const cons = lConsistent.get();
        cons.add(tables);

        echo.push('Row length: ' + rows.length.toString() + '<br>Old tables:');
        for (const table of tables) {
            echo.push(' ' + table);
        }

        echo.push(`<pre>const newTables = ['table-5', 'table-6', 'table-7', 'table-8', 'table-9'];
const rtn = cons.migration(rows, newTables);</pre>`);

        // --- 即将增长到 10000 条数据，然后先模拟 5 表拆分为 10 表，再查看要迁移哪些数据，迁移量有多少 ---
        const newTables = ['table-5', 'table-6', 'table-7', 'table-8', 'table-9'];
        const rtn = cons.migration(rows, newTables);

        const count = Object.keys(rtn).length;
        echo.push('Migration length: ' + count.toString() + '<br>Added new tables: ');
        for (const table of newTables) {
            echo.push(' ' + table);
        }
        echo.push('<br><br>');

        let i = 0;
        echo.push('<table style="width: 100%;">');
        for (const key in rtn) {
            const item = rtn[key];
            echo.push('<tr><th>' + key + '</th><td>' + item.old + '</td><td>' + item.new + '</td></tr>');
            if (i === 199) {
                break;
            }
            ++i;
        }
        echo.push('</table>');

        return echo.join('') + '... More ' + (count - 200).toString() + ' ...<br><br>' + this._getEnd();
    }

    public consistentFast(): string {
        const echo: string[] = [];

        let rtn = lConsistent.fast('a', lConsistent.getRange(0, 30));
        echo.push(`<pre>Consistent.fast('a', lConsistent.getRange(0, 30))</pre>`);
        echo.push(JSON.stringify(rtn));

        rtn = lConsistent.fast('b', lConsistent.getRange(0, 30));
        echo.push(`<pre>Consistent.fast('b', lConsistent.getRange(0, 30))</pre>`);
        echo.push(JSON.stringify(rtn));

        return echo.join('') + '<br><br>' + this._getEnd();
    }

    public async text(): Promise<string> {
        const echo = `<pre>json_encode(lText.parseUrl('HtTp://uSer:pAss@sUBDom.TopdOm23.CoM:29819/Adm@xw2Ksiz/dszas?Mdi=KdiMs1&a=JDd#hehHe'))</pre>
${lText.htmlescape(JSON.stringify(lText.parseUrl('HtTp://uSer:pAss@sUBDom.TopdOm23.CoM:29819/Adm@xw2Ksiz/dszas?Mdi=KdiMs1&a=JDd#hehHe')))}
<pre>json_encode(lText.parseUrl('HtTp://uSer:pAss@[::1]:29819/Adm@xw2Ksiz/dszas?Mdi=KdiMs1&a=JDd#hehHe'))</pre>
${lText.htmlescape(JSON.stringify(lText.parseUrl('HtTp://uSer:pAss@[::1]:29819/Adm@xw2Ksiz/dszas?Mdi=KdiMs1&a=JDd#hehHe')))}
<pre>json_encode(lText.parseUrl('HtTp://uSer@sUBDom.TopdOm23.CoM/Admx%20w2Ksiz/dszas'))</pre>
${lText.htmlescape(JSON.stringify(lText.parseUrl('HtTp://uSer@sUBDom.TopdOm23.CoM/Admx%20w2Ksiz/dszas')))}
<pre>json_encode(lText.parseUrl('C:\\Windows\\Mi@sc'))</pre>
${lText.htmlescape(JSON.stringify(lText.parseUrl('C:\\Windows\\Mi@sc')))}
<pre>json_encode(lText.parseUrl('../../abc?q=e'))</pre>
${lText.htmlescape(JSON.stringify(lText.parseUrl('../../abc?q=e')))}
<pre>lText.urlResolve('/', 'path?id=1');</pre>
${lText.htmlescape(lText.urlResolve('/', 'path?id=1'))}
<pre>lText.urlResolve('https://www.url.com/view/path', 'find');</pre>
${lText.htmlescape(lText.urlResolve('https://www.url.com/view/path', 'find'))}
<pre>lText.urlResolve('https://www.url.com/view/path', '/');</pre>
${lText.htmlescape(lText.urlResolve('https://www.url.com/view/path', '/'))}
<pre>lText.urlResolve('https://www.url.com/view/path/oh', '../ok/./index.js');</pre>
${lText.htmlescape(lText.urlResolve('https://www.url.com/view/path/oh', '../ok/./index.js'))}
<pre>lText.urlResolve('https://www.url.com/view/path/oh', '../hah/../dodo/../112/666/777/../en');</pre>
${lText.htmlescape(lText.urlResolve('https://www.url.com/view/path/oh', '../hah/../dodo/../112/666/777/../en'))}
<pre>lText.urlResolve('/hehe/ooo/', '../../../../../index.html');</pre>
${lText.htmlescape(lText.urlResolve('/hehe/ooo/', '../../../../../index.html'))}
<pre>lText.urlResolve('https://www.url.com/view/path', '/xxx/yyy');</pre>
${lText.htmlescape(lText.urlResolve('https://www.url.com/view/path', '/xxx/yyy'))}
<pre>lText.urlResolve('/', '//www.url.com/path');</pre>
${lText.htmlescape(lText.urlResolve('/', '//www.url.com/path'))}
<pre>lText.urlResolve('http://www.url.com/path', 'hTtps://www.url.com/path');</pre>
${lText.htmlescape(lText.urlResolve('http://www.url.com/path', 'hTtps://www.url.com/path'))}
<pre>lText.urlResolve('hTtp://www.url.com/path?ok=b', '?do=some');</pre>
${lText.htmlescape(lText.urlResolve('hTtp://www.url.com/path?ok=b', '?do=some'))}
<pre>lText.urlResolve('/', 'C:\\Windows\\Boot');</pre>
${lText.htmlescape(lText.urlResolve('/', 'C:\\Windows\\Boot'))}
<pre>lText.urlResolve('C:\\Windows\\Misc', '/');</pre>
${lText.htmlescape(lText.urlResolve('C:\\Windows\\Misc', '/'))}
<pre>lText.urlResolve('C:\\Windows\\Misc', '/xxx/yyy');</pre>
${lText.htmlescape(lText.urlResolve('C:\\Windows\\Misc', '/xxx/yyy'))}
<pre>lText.urlResolve('/abc/def/', '');</pre>
${lText.htmlescape(lText.urlResolve('/abc/def/', ''))}
<pre>lText.urlResolve('/abc/def/', '../1/2/3', true);</pre>
${lText.htmlescape(lText.urlResolve('/abc/def/', '../1/2/3', true))}
<pre>lText.isEMail('test@gmail.com');</pre>
${JSON.stringify(lText.isEMail('test@gmail.com'))}
<pre>lText.isEMail('test@x');</pre>
${JSON.stringify(lText.isEMail('test@x'))}
<pre>lText.isIPv4('192.168.0.1');</pre>
${JSON.stringify(lText.isIPv4('192.168.0.1'))}
<pre>lText.isIPv4('192.168.0');</pre>
${JSON.stringify(lText.isIPv4('192.168.0'))}
<pre>lText.isIPv6(':');</pre>
${JSON.stringify(lText.isIPv6(':'))}
<pre>lText.isIPv6('::');</pre>
${JSON.stringify(lText.isIPv6('::'))}
<pre>lText.isIPv6('::1');</pre>
${JSON.stringify(lText.isIPv6('::1'))}
<pre>lText.isIPv6('::FFFF:C0A8:0201');</pre>
${JSON.stringify(lText.isIPv6('::FFFF:C0A8:0201'))}
<pre>lText.isIPv6('2031:0000:1F1F:0000:0000:0100:11A0:ADDF');</pre>
${JSON.stringify(lText.isIPv6('2031:0000:1F1F:0000:0000:0100:11A0:ADDF'))}
<pre>lText.isIPv6('2031:0000:1F1F:0000:0000:0100:11A0:ADDF:AZ');</pre>
${JSON.stringify(lText.isIPv6('2031:0000:1F1F:0000:0000:0100:11A0:ADDF:AZ'))}
<pre>lText.isIPv6('::FFFF:192.168.0.1');</pre>
${JSON.stringify(lText.isIPv6('::FFFF:192.168.0.1'))}
<pre>lText.isDomain('::FFFF:192.168.0.1');</pre>
${JSON.stringify(lText.isDomain('::FFFF:192.168.0.1'))}
<pre>lText.isDomain('www.xxx.com.cn');</pre>
${JSON.stringify(lText.isDomain('www.xxx.com.cn'))}
<pre>lText.isDomain('com');</pre>
${JSON.stringify(lText.isDomain('com'))}
<pre>lText.parseDomain('www.xxx.com.cn');</pre>
${JSON.stringify(await lText.parseDomain('www.xxx.com.cn'))}
<pre>lText.parseDomain('www.xxx.us');</pre>
${JSON.stringify(await lText.parseDomain('www.xxx.us'))}
<pre>lText.parseDomain('xxx.co.jp');</pre>
${JSON.stringify(await lText.parseDomain('xxx.co.jp'))}
<pre>lText.parseDomain('js.cn');</pre>
${JSON.stringify(await lText.parseDomain('js.cn'))}
<pre>lText.parseDomain('xxx.cn');</pre>
${JSON.stringify(await lText.parseDomain('xxx.cn'))}
<pre>lText.parseJson('{"num":90071992547409993149,"num2":3242354,"num3":"16565","str":"abc","bool":false}');</pre>
${lText.stringifyJson(lText.parseJson('{"num":90071992547409993149,"num2":3242354,"num3":"16565","str":"abc","bool":false}'))}
<pre>lText.isIdCardCN('110101200007284901')</pre>
${JSON.stringify(lText.isIdCardCN('110101200007284901'))}
<pre>lText.queryStringify({'a': 1, 'b': '2'});</pre>
${lText.queryStringify({ 'a': 1, 'b': '2' })}
<pre>lText.queryStringify({ 'a': 1, 'b': '2' }, false);</pre>
${lText.queryStringify({ 'a': 1, 'b': '2' }, false)}
<pre>lText.queryStringify({ 'a': 1, 'b': '2' }, { 'equal': ':', 'hyphen': '|' });</pre>
${lText.queryStringify({ 'a': 1, 'b': '2' }, { 'equal': ':', 'hyphen': '|' })}
<pre>lText.queryStringify({ 'a': [1, 2], 'b': '3' }, { 'equal': ':', 'hyphen': '|' });</pre>
${lText.queryStringify({ 'a': [1, 2], 'b': '3' }, { 'equal': ':', 'hyphen': '|' })}
<pre>lText.queryStringify({ 'a': [1, 2], 'b': '3' }, { 'equal': '', 'hyphen': '' });</pre>
${lText.queryStringify({ 'a': [1, 2], 'b': '3' }, { 'equal': '', 'hyphen': '' })}
<pre>lText.sizeFormat(1024 * 1024 * 2);</pre>
${lText.sizeFormat(1024 * 1024 * 2)}`;
        return echo + '<br><br>' + this._getEnd();
    }

    public time(): string {
        const echo = `<pre>lTime.format(this, 'Y-m-d H:i:s');</pre>
${lTime.format(this, 'Y-m-d H:i:s')}
<pre>lTime.format(0, 'Y-m-d H:i:s');</pre>
${lTime.format(0, 'Y-m-d H:i:s')}
<pre>lTime.format(null, 'Y-m-d H:i:s');</pre>
${lTime.format(null, 'Y-m-d H:i:s')}
<pre>lTime.format(9, 'Y-m-d H:i:s');</pre>
${lTime.format(9, 'Y-m-d H:i:s')}
<pre>lTime.format(9.5, 'Y-m-d H:i:s');</pre>
${lTime.format(9.5, 'Y-m-d H:i:s')}
<pre>lTime.format(null, 'd|D|j|l|N|w|Y|y|F|M|m|H|h|i|s|T');</pre>
${lTime.format(null, 'd|D|j|l|N|w|Y|y|F|M|m|H|h|i|s|T')}`;
        return echo + '<br><br>' + this._getEnd();
    }

    public wsServer(): string {
        const echo = '<a href="' + this._config.const.urlBase + 'test/ws-server">Default</a> | ' +
        '<a href="' + this._config.const.urlBase + 'test/ws-server?ac=rproxy">rproxy</a> | ' +
        '<a href="' + this._config.const.urlBase + 'test/ws-server?ac=rproxy2">rproxy2</a> | ' +
        '<a href="' + this._config.const.urlBase + 'test">Return</a><br><br>' +
`Nick: <input id="nick"> <input id="btn" type="button" value="Enter" onclick="enter()"> <input id="stop" type="button" value="Stop" onclick="stop()" disabled>
<div id="list" style="border: solid 1px #000; line-height: 1.5; height: 300px; overflow-y: scroll; margin-top: 10px; padding: 10px;"></div>
<div style="margin-top: 10px; display: flex;">
    <input id="text" style="flex: 1;">
    <input id="send" type="button" value="Send" onclick="send()" disabled style="margin-left: 10px;">
    <input type="button" value="!Ping" onclick="pinging = !pinging; this.value = pinging ? 'Ping' : '!Ping';" style="margin-left: 10px;">
</div>
<script>
var ws = null;
var nickEl = document.getElementById('nick');
var listEl = document.getElementById('list');
var btnEl = document.getElementById('btn');
var stopEl = document.getElementById('stop');

var textEl = document.getElementById('text');
var sendEl = document.getElementById('send');

function dateStr() {
    const date = new Date();
    return date.getHours().toString().padStart(2, '0') + ':' + date.getMinutes().toString().padStart(2, '0') + ':' + date.getSeconds().toString().padStart(2, '0');
}

function enter() {
    var nick = nickEl.value.trim();
    if (nick === '') {
        alert('Must input nick.');
        return;
    }
    nickEl.disabled = true;
    btnEl.disabled = true;
    listEl.insertAdjacentHTML('afterbegin', '<div>[' + dateStr() + '] Connecting...</div>');
    ws = new WebSocket('ws${this._config.const.https ? 's' : ''}://${this._config.const.host}/${(this._get['ac'] === 'rproxy' || this._get['ac'] === 'rproxy2') ? this._get['ac'] : 'test'}');
    ws.onopen = function() {
        listEl.insertAdjacentHTML('afterbegin', '<div>[' + dateStr() + '] Event: onOpen.</div>');
        ws.send('Hello: ' + nick);
        listEl.insertAdjacentHTML('afterbegin', '<div>[' + dateStr() + '] Client: send "Hello: ' + nick + '".</div>');
        stopEl.disabled = false;
        sendEl.disabled = false;
    };
    ws.onmessage = function(ev) {
        listEl.insertAdjacentHTML('afterbegin', '<div>[' + dateStr() + '] Server: ' + ev.data + '.</div>');
    };
    ws.onclose = function() {
        listEl.insertAdjacentHTML('afterbegin', '<div>[' + dateStr() + '] Event: onClose.</div>');
        nickEl.disabled = false;
        btnEl.disabled = false;
        stopEl.disabled = true;
        sendEl.disabled = true;
    };
    ws.onerror = function(ev) {
        listEl.insertAdjacentHTML('afterbegin', '<div>[' + dateStr() + '] Event: onError.</div>');
        nickEl.disabled = false;
        btnEl.disabled = false;
        stopEl.disabled = true;
        sendEl.disabled = true;
    };
}
function stop() {
    ws.close();
    ws = null;
}
function send() {
    ws.send(textEl.value);
    textEl.value = '';
}
var pinging = false;
setInterval(() => {
    if (!ws) {
        return;
    }
    if (!pinging) {
        return;
    }
    ws.send('ping');
}, 5_000);
</script>`;
        return echo + '<br>' + this._getEnd();
    }

    public async wsClient(): Promise<string> {
        const url = new URL('test', this._internalUrl);
        url.protocol = this._config.const.https ? 'wss:' : 'ws:';
        if (this._get['ac'] === 'hosts' && !this._config.const.https) {
            url.hostname = 'www.maiyun.net';
        }
        const proxyUrl = new URL('mproxy', this._internalUrl);
        proxyUrl.protocol = url.protocol;
        const ws = await lWs.connect(url.href, {
            'hosts': this._internalAddress,
            'mproxy': this._get['ac'] === 'mproxy' ? {
                'url': proxyUrl.href,
                'auth': '123456',
            } : undefined,
        });
        if (!ws) {
            return `<div>Connect "${url.href}" failed.</div><br>` + this._getEnd();
        }
        const echo: string[] = [`<div>Connected "${url.href}".</div>`];
        // --- 绑定事件 ---
        await new Promise<void>((resolve) => {
            (async () => {
                ws.on('message', (frame) => {
                    echo.push('<div>Server: ' + frame.data.toString() + '.</div>');
                });
                ws.on('end', () => {
                    lCore.display('CLIENT onEnd');
                });
                ws.on('close', () => {
                    resolve();
                });
                ws.writeText('Hello: clientws');
                echo.push('<div>Client: send "Hello: clientws".</div>');
                await lCore.sleep(1000);
                ws.writeText('aaa');
                await lCore.sleep(1000);
                ws.writeText('abc');
                await lCore.sleep(1000);
                ws.writeText('ok');
                await lCore.sleep(1000);
                ws.end();
            })().catch(() => {
                //
            });
        });

        return echo.join('') + '<br>' + this._getEnd();
    }

    public async ssh(): Promise<string | kebab.Json[]> {
        const retur: kebab.Json[] = [];
        if (!(this._checkInput(this._get, {
            'type': ['require', ['shell', 'sftp'], [0, 'Type not found.']]
        }, retur))) {
            return retur;
        }

        const host = '1.1.1.1';
        const port = 22;
        const user = 'root';
        const pwd = 'xxx';

        // --- 连接 ssh 服务器 ---
        let ms = Date.now();
        const ssh = await lSsh.get({
            'host': host,
            'port': port,
            'username': user,
            'password': pwd
        });
        const echo: string[] = [
            `<pre>const ssh = await lSsh.get({
    'host': '${host}',
    'port': ${port},
    'username': '${user}',
    'password': '${pwd}'
});</pre>`
        ];
        if (!ssh) {
            echo.push('Connection failed.');
            return echo.join('') + '<br><br>' + this._getEnd();
        }
        echo.push(`Connection successful, ${Date.now() - ms}ms.`);

        // --- 执行一个命令 ---
        echo.push(`<pre>const rtn = await ssh.exec('ls');</pre>`);
        const rtn = await ssh.exec('ls');
        if (!rtn) {
            echo.push('Execution failed.');
            return echo.join('') + '<br><br>' + this._getEnd();
        }
        echo.push(lText.htmlescape(rtn.toString()));

        if (this._get['type'] === 'shell') {
            // --- 获取 shell ---
            ms = Date.now();
            const shell = await ssh.getShell();
            echo.push(`<pre>const shell = await ssh.getShell();</pre>`);
            if (!shell) {
                echo.push(`Get failed.`);
                return echo.join('') + '<br><br>' + this._getEnd();
            }
            echo.push(`Get successful, ${Date.now() - ms}ms:<pre>${lText.htmlescape((await shell.getContent()).toString())}</pre>`);

            // --- 执行一些命令 ---
            ms = Date.now();
            await shell.sendLine('cd ../../');
            echo.push(`await shell.sendLine('cd ../../'), ${Date.now() - ms}ms:<pre>${lText.htmlescape((await shell.getContent()).toString())}</pre>`);

            await shell.sendLine('ls');
            ms = Date.now();
            echo.push(`await shell.sendLine('ls'), ${Date.now() - ms}ms:<pre>${lText.htmlescape((await shell.getContent()).toString())}</pre>`);

            await shell.close();
        }
        else {
            // --- 获取 sftp ---
            ms = Date.now();
            const sftp = await ssh.getSftp();
            echo.push(`<pre>const sftp = await ssh.getSftp();</pre>`);
            if (!sftp) {
                echo.push(`Get failed.`);
                return echo.join('') + '<br><br>' + this._getEnd();
            }
            echo.push(`Get successful, ${Date.now() - ms}ms, ${sftp.pwd()}:`);
            const list = await sftp.readDir('./');
            echo.push(`<table width="100%"><tr><th>Name</th><th>Size</th><th>Uid</th><th>Gid</th><th>PMSN</th><th>Mode</th><th>Atime</th><th>Mtime</th></tr>`);
            for (const item of list) {
                echo.push(`<tr><td>${item.filename}</td><td>${lText.sizeFormat(item.attrs.size)}</td><td>${item.attrs.uid}</td><td>${item.attrs.gid}</td><td>${item.attrs.mode}</td><td>${item.attrs.mode.toString(8).slice(-4)}</td><td>${lTime.format(this, 'Y-m-d H:i:s', new Date(item.attrs.atime * 1000))}</td><td>${lTime.format(this, 'Y-m-d H:i:s', new Date(item.attrs.mtime * 1000))}</td></tr>`);
            }
            echo.push(`</table><br>`);
        }

        ssh.disconnect();

        return '<a href="' + this._config.const.urlBase + 'test/ssh?type=shell">shell</a> | ' +
        '<a href="' + this._config.const.urlBase + 'test/ssh?type=sftp">sftp</a> | ' +
        '<a href="' + this._config.const.urlBase + 'test">Return</a>' + echo.join('') + this._getEnd();
    }

    public async s3(): Promise<string> {
        const s3 = lS3.get(this, {
            'service': lS3.ESERVICE.AMAZON,
            'region': 'ap-southeast-1',
            'bucket': 'xxx'
        });
        const echo = [`<pre>const s3 = lS3.get(this, {
    'service': lS3.SERVICE.AMAZON,
    'region': 'ap-southeast-1',
    'bucket': 'xxx'
});</pre>`];
        const putr = await s3.putObject('a/b.txt', 'x');
        echo.push(`<pre>await s3.putObject('a/b.txt', 'x');</pre>` + (putr ? JSON.stringify(putr) : 'false'));
        const r = await s3.headObject('a.txt');
        echo.push(`<pre>await s3.headObject('a.txt');</pre>` + (r ? JSON.stringify(r) : 'false'));
        const r2 = await s3.deleteObjects(['a.txt', 'a/b.txt']);
        echo.push(`<pre>s3.deleteObjects(['a.txt', 'a/b.txt']);</pre>` + (r2 ? 'true' : 'false'));
        return echo.join('') + '<br><br>' + this._getEnd();
    }

    public async zip(): Promise<string> {
        const path = this._config.const.dataPath + 'test.zip';
        const echo: string[] = ['Path: ' + path + '<br><br>'];
        const buf = await lFs.getContent(path);
        if (!buf) {
            return 'Failed<br><br>' + this._getEnd();
        }
        const z = await lZip.get(buf);
        if (!z) {
            return 'Failed<br><br>' + this._getEnd();
        }
        const ls = await z.getList();
        echo.push('<table style="width: 100%;"><tr>');
        if (Object.keys(ls).length) {
            for (const path in ls) {
                echo.push('<tr>');
                echo.push('<td>' + lText.htmlescape(path) + '</td>');
                echo.push('<td>' + lText.sizeFormat(z.stats(path)?.uncompressedSize ?? 0) + '</td>');
                echo.push('<td>' + Object.prototype.toString.call(ls[path]) + '</td>');
                echo.push('</tr>');
            }
        }
        else {
            echo.push('<th>Empty</th></tr>');
        }
        echo.push('</table>');
        return echo.join('') + '<br>' + this._getEnd();
    }

    public buffer(): string {
        // --- 写 ---
        const writer = lBuffer.getWriter(8);
        writer.writeUInt8(8);
        writer.writeUInt16BE(2024);
        writer.writeBCDString('1213141516');
        const b = writer.get();
        const echo: string[] = [`<pre>const buf = lBuffer.getWriter(8);
writer.writeUInt8(8);
writer.writeUInt16BE(2024);
writer.writeBCDString('1213141516');
const b = writer.get();</pre>${b.toString('hex').replace(/(.{2})/g, '$1 ')}`];
        // --- 读 ---
        const reader = lBuffer.getReader(b);
        const rtn: any[] = [];
        rtn.push(reader.readUInt8());
        rtn.push(reader.readUInt16BE());
        rtn.push(reader.readBCDString());
        echo.push(`<pre>const reader = lBuffer.getReader(b);
const rtn: any[] = [];
rtn.push(reader.readUInt8());
rtn.push(reader.readUInt16BE());
rtn.push(reader.readBCDString());</pre>${JSON.stringify(rtn)}`);

        // --- Bug Checks ---
        echo.push('<h3>Bug Checks</h3>');

        // --- 1. writeString Offset Bug ---
        const wBug = lBuffer.getWriter(10);
        wBug.writeString('A');
        wBug.writeUInt8(0xFF);
        const bBug = wBug.get();
        echo.push(`<div>writeString('A') + writeUInt8(0xFF) [Expected: 41ff]: <b>${bBug.toString('hex')}</b></div>`);

        // --- 2. writeUInt32BE Typo Check ---
        try {
            const wTypo = lBuffer.getWriter(4);
            wTypo.writeUInt32BE(0xAABBCCDD);
            echo.push(`<div>writeUInt32BE(0xAABBCCDD) [Expected: Success]: <b>Success</b></div>`);
        }
        catch (e) {
            echo.push(`<div>writeUInt32BE(0xAABBCCDD) [Expected: Success]: <b style="color:red">Failed: ${(e as Error).message}</b></div>`);
        }

        return echo.join('') + '<br>' + this._getEnd();
    }

    public async lan(): Promise<string> {
        const echo: string[] = [];

        const r = await lLan.card();
        echo.push(`<pre>lLan.card();</pre>` + JSON.stringify(r));

        const r2 = await lLan.scan();
        echo.push(`<pre>await lLan.scan();</pre>` + JSON.stringify(r2));

        return echo.join('') + '<br><br>' + this._getEnd();
    }

    public async cron(): Promise<string> {
        // --- 注意，这个只是演示，你实际需要在 ind 目录中创建计划任务 ---
        // --- 并用 --ind 单线程模式运行 ---
        const echo: string[] = [];
        const rtn = await lCron.regular({
            'name': 'test',
            'rule': '40 * * * *',
            'callback': (date, immediate) => {
                lCore.debug(`[${date}] test task run, immediate: ${immediate}`);
            },
        }, '202511062305');
        echo.push(`<pre>await lCron.regular({
    'name': 'test',
    'date': {
        'month': -1,
        'day': -1,
        'hour': -1,
        'minute': -1,
        'week': -1,
    },
    'callback': (date) => {
        lCore.debug(\`[\${date}] test task run\`);
    },
});</pre>${JSON.stringify(rtn)}
<pre>${JSON.stringify(lCron.getRegulars(), null, 4)}</pre>`);
        return echo.join('') + '<br>' + this._getEnd();
    }

    public async ai(): Promise<string> {
        this.timeout = 60_000 * 10;

        const serviceKey = this._get['service']?.toUpperCase() ?? 'ALICN';
        const protocolKey = this._get['protocol']?.toUpperCase();
        const protocol: lAi.EPROTOCOL | undefined = protocolKey && Object.hasOwn(lAi.EPROTOCOL, protocolKey)
            ? (lAi.EPROTOCOL as any)[protocolKey]
            : undefined;
        const echo = [`<pre>const ai = lAi.get(this, {
    'service': lAi.ESERVICE.${lText.htmlescape(serviceKey)},${protocol !== undefined && protocolKey ? `\n    'protocol': lAi.EPROTOCOL.${lText.htmlescape(protocolKey)},` : ''}
});</pre>`];

        const ai = lAi.get(this, {
            'service': (lAi.ESERVICE as any)[serviceKey] ?? lAi.ESERVICE.ALICN,
            ...(protocol !== undefined ? { 'protocol': protocol } : {}),
        });

        switch (this._get['action']) {
            case 'text-to-image': {
                // --- 文生图 ---
                let model = 'z-image-turbo';
                let size = [1280, 720];
                if (
                    ai.service !== lAi.ESERVICE.ALICN &&
                    ai.service !== lAi.ESERVICE.ALIAS &&
                    ai.service !== lAi.ESERVICE.ALINE
                ) {
                    switch (ai.service) {
                        case lAi.ESERVICE.AZURE:
                        case lAi.ESERVICE.AZURE2:
                        case lAi.ESERVICE.AZURE3: {
                            model = 'FLUX.2-pro';
                            break;
                        }
                        default: {
                            // --- 火山引擎 ---
                            model = 'doubao-seedream-4-5-251128';
                            size = [2560, 1440];
                        }
                    }
                }
                const imgResult = await ai.image({
                    'model': model,
                    'prompt': 'A cute cat sitting on a windowsill watching the sunset',
                    'size': size,
                    'n': 1,
                });
                echo.push(`<pre>await ai.image({
    'model': '${model}',
    'prompt': 'A cute cat sitting on a windowsill watching the sunset',
    'size': [${size[0]}, ${size[1]}],
    'n': 1,
});</pre>`);
                if (imgResult && imgResult.list?.length) {
                    for (const img of imgResult.list) {
                        const url = img.url.startsWith('http') ? img.url : 'data:image/png;base64,' + img.url;
                        echo.push(`<div><img src="${lText.htmlescape(url)}" style="max-width: 512px;" /></div>${lText.htmlescape(img.text)}`);
                    }
                    echo.push('<br>request: ' + imgResult.request, ', seed: ' + imgResult.seed);
                }
                else {
                    echo.push('Failed');
                }
                break;
            }
            case 'image-to-image': {
                // --- 图生图 ---
                let model = 'wan2.6-image';
                let size = [1280, 720];
                const prompt = '用图1的绘画风格重绘图2的场景，桌上增加一盘番茄炒蛋';
                if (
                    ai.service !== lAi.ESERVICE.ALICN &&
                    ai.service !== lAi.ESERVICE.ALIAS &&
                    ai.service !== lAi.ESERVICE.ALINE
                ) {
                    switch (ai.service) {
                        default: {
                            // --- 火山引擎 ---
                            model = 'doubao-seedream-4-5-251128';
                            size = [2560, 1440];
                        }
                    }
                }
                const imgResult = await ai.image({
                    'model': model,
                    'imgs': [
                        'https://cdn.wanx.aliyuncs.com/tmp/pressure/umbrella1.png',
                        'https://img.alicdn.com/imgextra/i3/O1CN01SfG4J41UYn9WNt4X1_!!6000000002530-49-tps-1696-960.webp',
                    ],
                    'prompt': prompt,
                    'size': size,
                    'n': 1,
                });
                echo.push(`<pre>await ai.image({
    'model': '${model}',
    'imgs': [
        'https://cdn.wanx.aliyuncs.com/tmp/pressure/umbrella1.png',
        'https://img.alicdn.com/imgextra/i3/O1CN01SfG4J41UYn9WNt4X1_!!6000000002530-49-tps-1696-960.webp',
    ],
    'prompt': '${prompt}',
    'size': [${size[0]}, ${size[1]}],
    'n': 1,
});</pre>`);
                if (imgResult && imgResult.list?.length) {
                    echo.push(`<div>Reference Images:</div><div>
    <img src="https://cdn.wanx.aliyuncs.com/tmp/pressure/umbrella1.png" style="max-width: 256px; margin-right: 5px;" />
    <img src="https://img.alicdn.com/imgextra/i3/O1CN01SfG4J41UYn9WNt4X1_!!6000000002530-49-tps-1696-960.webp" style="max-width: 256px;" />
</div>`);
                    for (const img of imgResult.list) {
                        const url = img.url.startsWith('http') ? img.url : 'data:image/png;base64,' + img.url;
                        echo.push(`<div><img src="${lText.htmlescape(url)}" style="max-width: 512px;" /></div>${lText.htmlescape(img.text || prompt)}`);
                    }
                    echo.push('<br>request: ' + imgResult.request, ', seed: ' + imgResult.seed);
                }
                else {
                    echo.push('Failed');
                }
                break;
            }
            case 'text-to-video': {
                // --- 文生视频 ---
                const model = 'wan2.6-t2v';
                const vidResult = await ai.video({
                    'prompt': 'A cat playing with a ball of yarn',
                    'model': model,
                });
                echo.push(`<pre>await aiVid.video({
    'prompt': 'A cat playing with a ball of yarn',
    'model': '${model}',
});</pre>`);
                if (vidResult) {
                    echo.push(`<pre>${JSON.stringify(vidResult, null, 4)}</pre><a href="${this._config.const.urlBase}test/ai?action=video-poll&task=${vidResult.task}">poll</a>`);
                }
                else {
                    echo.push('Failed');
                }
                break;
            }
            case 'image-to-video': {
                // --- 图生视频 ---
                echo.push('Not yet implemented');
                break;
            }
            case 'video-poll': {
                // --- 视频生成轮询 ---
                if (!this._get['task']) {
                    echo.push('Task ID not found.');
                    break;
                }
                const pollResult = await ai.poll({
                    'type': 'video',
                    'task': this._get['task'],
                });
                echo.push(`<pre>await ai.poll({
    'type': 'video',
    'task': '${this._get['task']}',
});</pre>`);
                if (pollResult) {
                    echo.push(`<pre>${JSON.stringify(pollResult, null, 4)}</pre>Result.`);
                }
                else {
                    echo.push('Failed');
                }
                break;
            }
            case 'response': {
                // --- Responses API：多轮对话 + Function Calling + 数据库存储方案 ---
                let model = this._get['model'] ?? '';
                if (!model) {
                    if (ai.service === lAi.ESERVICE.ALICN) {
                        model = 'qwen3.8-flash';
                    }
                    else if (ai.service === lAi.ESERVICE.GEMINI) {
                        model = 'gemini-helium';
                    }
                    else if (ai.service === lAi.ESERVICE.ANTHROPIC) {
                        model = 'claude-haiku-5-5';
                    }
                    else if (ai.service === lAi.ESERVICE.OFOX && ai.protocol === lAi.EPROTOCOL.ANTHROPIC) {
                        model = 'anthropic/claude-haiku-5.5';
                    }
                    else {
                        model = 'openai/gpt-6-luna';
                    }
                }
                const responseInstructions = 'You are Kebab, a helpful assistant. Do not mention any model names or AI identity. Respond in Chinese.';
                // --- 工具定义 ---
                const responseTools: any[] = [
                    {
                        'type': 'function',
                        'name': 'get_weather',
                        'description': '获取指定城市的当前天气，返回 `false`: 调用失败, `null`: 无数据, 成功: 温度和天气',
                        'parameters': {
                            'type': 'object',
                            'required': ['city'],
                            'properties': {
                                'city': { 'type': 'string', 'description': '城市名称，如"北京"' },
                            },
                        },
                    },
                ];
                // --- 模拟本地工具执行 ---
                const execTool = (name: string, argsJson: string): string => {
                    const args = lText.parseJson<Record<string, string>>(argsJson);
                    if (!args) {
                        return 'false';
                    }
                    if (name === 'get_weather') {
                        const table: Record<string, any> = {
                            '北京': { 'temp': '22°C', 'condition': '晴' },
                            '上海': { 'temp': '28°C', 'condition': '多云' },
                        };
                        return table[args['city']] ? lText.stringifyJson(table[args['city']]) : 'null';
                    }
                    return 'false';
                };
                // --- 完整对话历史（同时作为数据库存储内容） ---
                const conversation: any[] = [];
                // --- 运行一轮（自动处理 function_call 循环） ---
                const runTurn = async (userMsg: string) => {
                    conversation.push({ 'role': 'user', 'content': userMsg });
                    let data = await ai.response({
                        'model': model,
                        'store': false,
                        'reasoning': {
                            'effort': 'minimal',
                        },
                        'instructions': responseInstructions,
                        'input': conversation,
                        'tools': responseTools,
                    });
                    while (data) {
                        const calls = data.output.filter(item => item.type === 'function_call');
                        if (!calls.length) {
                            // --- 无工具调用，追加 assistant 回复，供下一轮使用 ---
                            conversation.push({ 'role': 'assistant', 'content': data.output_text });
                            return data;
                        }
                        // --- 将 function_call 追加到 conversation（保留 Gemini 思考签名等扩展字段） ---
                        for (const call of calls) {
                            const thoughtSig = (call as Record<string, any>)['thought_signature'];
                            conversation.push({
                                'type': 'function_call',
                                'name': call.name,
                                'arguments': call.arguments,
                                'call_id': call.call_id,
                                ...(typeof thoughtSig === 'string' && thoughtSig ? { 'thought_signature': thoughtSig } : {}),
                            });
                        }
                        // --- 全部追加完后再统一执行工具，将结果追加到 conversation，再次调用 ---
                        for (const call of calls) {
                            conversation.push({
                                'type': 'function_call_output',
                                'call_id': call.call_id,
                                'output': execTool(call.name, call.arguments),
                            });
                        }
                        data = await ai.response({
                            'model': model,
                            'store': false,
                            'reasoning': {
                                'effort': 'minimal',
                            },
                            'instructions': responseInstructions,
                            'input': conversation,
                            'tools': responseTools,
                        });
                    }
                    return false;
                };
                // --- 第一轮：自我介绍 + 查北京天气（触发 Function Calling） ---
                const d1str = '你是谁？今天北京天气怎么样？';
                const d1 = await runTurn(d1str);
                if (!d1) {
                    echo.push('Turn 1 Failed');
                    break;
                }
                echo.push(`<b>第一轮（触发 get_weather 工具）：</b><br>${d1str + '<br>' + lText.htmlescape(d1.output_text)}<br><br>`);
                // --- 第二轮：续接上文，查上海天气 ---
                const d2str = '那上海呢？';
                const d2 = await runTurn(d2str);
                if (!d2) {
                    echo.push('Turn 2 Failed');
                    break;
                }
                echo.push(`<b>第二轮（conversation 续接，自动触发工具）：</b><br>${d2str + '<br>' + lText.htmlescape(d2.output_text)}<br><br>`);
                // --- 第三轮：基于前两轮结果直接推理，无需工具 ---
                const d3str = '两个城市比较，今天哪个更适合出行？';
                const d3 = await runTurn(d3str);
                if (!d3) {
                    echo.push('Turn 3 Failed');
                    break;
                }
                echo.push(`<b>第三轮（直接推理）：</b><br>${d3str + '<br>' + lText.htmlescape(d3.output_text)}<br>`);
                // --- 数据库存储格式 ---
                // --- conversation 顺序：user → function_call → function_call_output → assistant → user → ... ---
                echo.push(`<hr><b>数据库存储 input：</b><pre>${lText.htmlescape(lText.stringifyJson(conversation, 4))}</pre>`);
                // --- 从头重建（直接将 dbRecord.input 发送即可） ---
                echo.push(`<hr><b>从头重建：</b><pre>${lText.htmlescape(
`const replay = await ai.response({
    'model': model,
    'instructions': instructions,
    'input': conversation,
    'tools': tools,
});`)}</pre>`);
                break;
            }
            default: {
                // --- CHAT ---
                let model = ai.service === lAi.ESERVICE.ALICN ? 'qwen3.7-flash' : 'doubao-seed-2-0-mini-260215';
                if (ai.service === lAi.ESERVICE.AZURE) {
                    model = 'gpt-4.1-nano';
                }
                const completion = await ai.chat({
                    'model': model,
                    'messages': [
                        { 'role': 'system', 'content': 'You are Kebab, a friendly and knowledgeable assistant based on an open-source Node framework. You do not mention any model names or AI identity. You can chat casually, answer questions, and provide guidance naturally. Respond in a human-like, approachable manner, as if you are a helpful companion rather than a traditional AI assistant.' },
                        { 'role': 'user', 'content': '你是谁？' },
                    ],
                });
                echo.push(`<pre>await ai.chat({
    'model': '${model}',
    'messages': [
        { 'role': 'system', 'content': 'You are Kebab, a friendly and knowledgeable assistant based on an open-source Node framework. You do not mention any model names or AI identity. You can chat casually, answer questions, and provide guidance naturally. Respond in a human-like, approachable manner, as if you are a helpful companion rather than a traditional AI assistant.' },
        { 'role': 'user', 'content': '你是谁？' },
    ],
});</pre>`);
                if (completion) {
                    echo.push(JSON.stringify(completion.choices[0].message.content));
                }
                else {
                    echo.push('Failed');
                }
            }
        }
        return echo.join('') + '<br>' + this._getEnd();
    }

    public aiStream(): string {
        const echo = `<input id="text" type="text"><button id="send">Send</button>
<hr>
<div id="content"></div>
<script>
let controller;
const text = document.getElementById('text');
const send = document.getElementById('send');
const content = document.getElementById('content');
send.addEventListener('click', async () => {
    if (send.innerHTML === 'Stop') {
        controller.abort();
        return;
    }
    if (!text.value) {
        alert('Please input content');
        return;
    }
    send.innerHTML = 'Stop';
    send.disabled = true;
    controller = new AbortController();
    const res = await fetch('http${this._config.const.https ? 's' : ''}://${this._config.const.host}/test/ai-stream1', {
        'method': 'POST',
        'headers': { 'content-type': 'application/json' },
        'body': JSON.stringify({ 'content': text.value, }),
        'signal': controller.signal,
    });
    send.disabled = false;
    text.value = '';
    content.textContent = '';
    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf8');
    let buf = '';
    while (true) {
        try {
            const { value, done } = await reader.read();
            if (done) {
                break;
            }
            buf += decoder.decode(value, { 'stream': true, });
            if (!buf.includes('\\n\\n')) {
                // --- 还没接收完 ---
                continue;
            }
            const events = buf.split('\\n\\n');
            buf = events.pop(); // --- 最后一个可能不完整 ---
            for (const ev of events) {
                content.textContent += JSON.parse(ev.slice(5).trim());
            }
        }
        catch {
            break;
        }
    }
    send.innerHTML = 'Send';
});
</script>`;
        return echo + '<br>' + this._getEnd();
    }

    public async aiStream1(): Promise<any> {
        if (!this._cross()) {
            return '';
        }

        if (!this._post['content']) {
            return '';
        }

        const ai = lAi.get(this, {
            'service': lAi.ESERVICE.ALICN,
        });
        const stream = await ai.chat({
            'model': 'qwen-plus',
            'stream': true,
            'messages': [
                { 'role': 'system', 'content': 'You are Kebab, a friendly and knowledgeable assistant based on an open-source Node framework. You do not mention any model names or AI identity. You can chat casually, answer questions, and provide guidance naturally. Respond in a human-like, approachable manner, as if you are a helpful companion rather than a traditional AI assistant.' },
                { 'role': 'user', 'content': this._post['content'] },
            ],
            'stream_options': {
                'include_usage': true,
            },
        });
        lCore.writeEventStreamHead(this._res);
        if (!stream) {
            lCore.write(this._res, 'data: ' + 'Faild\n\n');
            return '';
        }

        for await (const chunk of stream) {
            if (!this._isAvail) {
                lCore.debug('Client disconnect');
                stream.controller.abort();
                break;
            }
            if (chunk.choices.length) {
                const content = chunk.choices[0].delta.content;
                if (!content) {
                    continue;
                }
                if (!this._isAvail) {
                    // --- 测试上面 abort 后不 break 的话还会执行到这里吗 ---
                    // --- 测试结果：可能会，大概率只有一次，就证明连接确实断开了只不过有延迟 ---
                    // --- 但上面 break 的话就肯定不会执行到这里了 ---
                    lCore.debug('Client has been closed', content);
                    continue;
                }
                lCore.write(this._res, 'data: ' + JSON.stringify(content) + '\n\n');
                continue;
            }
            if (!chunk.usage) {
                continue;
            }
            lCore.debug('--- All over ---');
            lCore.debug(`Input Tokens: ${chunk.usage.prompt_tokens}`);
            lCore.debug(`Output Tokens: ${chunk.usage.completion_tokens}`);
            lCore.debug(`Total Tokens: ${chunk.usage.total_tokens}`);
        }
        lCore.debug('AI DONE');
    }

    // --- Monitor ---

    /**
     * --- 示例只允许本机和框架配置的节点，不能将浏览器输入作为任意 RPC host ---
     * @param host 请求选择的节点
     * @returns 节点地址；本机返回 undefined，未配置的节点返回 false
     */
    private _monitorHost(host: unknown): string | undefined | false {
        if (host === undefined || host === null || host === '') {
            return undefined;
        }
        if (typeof host !== 'string' || !(lCore.globalConfig.hosts ?? []).includes(host)) {
            return false;
        }
        return host;
    }

    /**
     * --- 演示通过 master RPC 读取事件列表，并选择配置中的远程节点 ---
     * @returns 事件列表页面或输入/读取错误
     */
    public async monitorEvents(): Promise<string | kebab.Json[]> {
        const input = {
            'path': this._get['path'] ?? lTime.format(null, 'Y/m/d'),
            'offset': this._get['offset'] ?? '0',
            'host': this._get['host'],
        };
        const rtn: kebab.Json[] = [];
        if (!this._checkInput(input, {
            'path': ['require', 'string', /^\d{4}\/\d{2}\/\d{2}$/, [0, 'Invalid date path.']],
            'offset': ['require', 'string', /^\d+$/, [0, 'Invalid offset.']],
            'host': ['string', [0, 'Invalid host.']],
        }, rtn)) {
            return rtn;
        }
        const host = this._monitorHost(input.host);
        if (host === false) {
            return [0, 'Host must be a configured node.'];
        }
        const offset = Number(input.offset);
        const events = await lCore.getMonitorEvents({ 'path': input.path, host, offset, 'limit': 20 });
        if (events === false) {
            return [0, 'Failed to read monitor events.'];
        }
        const echo = [
            '<b>Saved Monitor Events</b><hr>',
            `<form method="get">Date (YYYY/MM/DD): <input name="path" value="${lText.htmlescape(input.path)}"> `,
            '<select name="host"><option value="">Local</option>',
        ];
        for (const node of lCore.globalConfig.hosts ?? []) {
            echo.push(`<option value="${lText.htmlescape(node)}"${node === host ? ' selected' : ''}>${lText.htmlescape(node)}</option>`);
        }
        echo.push('</select> <button>Read events</button></form>',
            '<pre>await lCore.getMonitorEvents({ path, host, offset, limit: 20 });</pre>',
            `Total: ${events.total}<table><tr><th>Time</th><th>PID</th><th>Source</th><th>Status</th><th>Reasons</th><th>Details</th></tr>`);
        for (const event of events.list) {
            const url = `${this._config.const.urlBase}test/monitor-event?${lText.queryStringify({ 'path': event.path, host })}`;
            echo.push(`<tr><td>${lTime.format(null, 'Y-m-d H:i:s', new Date(event.time))}</td><td>${event.pid}</td>` +
                `<td>${event.source}</td><td>${lText.htmlescape(event.status)}</td><td>${lText.htmlescape(event.reasons.join(', '))}</td>` +
                `<td><a href="${lText.htmlescape(url)}">View event</a></td></tr>`);
        }
        echo.push('</table><div>');
        if (offset > 0) {
            const query = lText.queryStringify({ 'path': input.path, host, 'offset': Math.max(0, offset - 20) });
            echo.push(`<a href="?${lText.htmlescape(query)}">Previous</a> `);
        }
        if (offset + events.list.length < events.total) {
            const query = lText.queryStringify({ 'path': input.path, host, 'offset': offset + 20 });
            echo.push(`<a href="?${lText.htmlescape(query)}">Next</a>`);
        }
        echo.push('</div><br>' + this._getEnd());
        return echo.join('');
    }

    /**
     * --- 演示事件详情及取证文件清单，预览和下载链接均指向本应用 ---
     * @returns 事件详情页面或输入/读取错误
     */
    public async monitorEvent(): Promise<string | kebab.Json[]> {
        const rtn: kebab.Json[] = [];
        if (!this._checkInput(this._get, {
            'path': ['require', 'string', [0, 'Missing event path.']],
            'host': ['string', [0, 'Invalid host.']],
        }, rtn)) {
            return rtn;
        }
        const host = this._monitorHost(this._get['host']);
        if (host === false) {
            return [0, 'Host must be a configured node.'];
        }
        const event = await lCore.getMonitorEvent({ 'path': this._get['path'], host });
        if (event === false) {
            return [0, 'Failed to read monitor event.'];
        }
        if (event === null) {
            this._httpCode = 404;
            return [0, 'Monitor event not found.'];
        }
        const echo = [
            '<b>Monitor Event</b><hr>',
            `<pre>${lText.htmlescape(`await lCore.getMonitorEvent(${lText.stringifyJson({ 'path': this._get['path'], host }, 4)});`)}</pre>`,
            `<b>Record:</b> ${event.recordStatus}<pre>${lText.htmlescape(lText.stringifyJson(event.data, 4))}</pre>`,
            '<table><tr><th>File</th><th>Size</th><th>Actions</th></tr>',
        ];
        for (const file of event.files) {
            const query = lText.queryStringify({ 'path': file.path, host });
            const url = `${this._config.const.urlBase}test/monitor-file?${query}`;
            echo.push(`<tr><td>${lText.htmlescape(file.name)}</td><td>${lText.sizeFormat(file.size)}</td>` +
                `<td><a href="${lText.htmlescape(url)}">Download</a>`);
            if (file.preview) {
                echo.push(` <a href="${lText.htmlescape(url + '&preview=1')}">Preview</a>`);
            }
            echo.push('</td></tr>');
        }
        const downloadFile = event.files[0];
        const previewFile = event.files.find(file => file.preview !== null);
        const hostCode = `const host = ${host === undefined ? 'undefined' : lText.stringifyJson(host)};`;
        const pathCode = `// host works like getLog(); undefined means this server.
${hostCode}
const events = await lCore.getMonitorEvents({
    'path': ${lText.stringifyJson(event.summary.path.split('/').slice(0, 3).join('/'))},
    host
});
if (events === false) {
    return [0, 'Failed to read monitor events.'];
}
// Select an event returned by getMonitorEvents().
// This page uses the following event; request another page if needed.
const summary = events.list.find(item => item.path === ${lText.stringifyJson(event.summary.path)});
if (!summary) {
    return [0, 'Event is not on this page. Adjust offset in getMonitorEvents().'];
}
const event = await lCore.getMonitorEvent({ 'path': summary.path, host });
if (event === false) {
    return [0, 'Failed to read monitor event.'];
}
if (event === null) {
    return [0, 'Monitor event not found.'];
}
// event.files contains each file's path, name, size and preview metadata.
// Pass event.files[].path to getMonitorFile(); do not construct a path from the PID.`;
        const downloadCode = `import * as stream from 'stream/promises';

// Continue with the event and host obtained above.
const entry = event.files[0];
if (!entry) {
    return [0, 'No saved files are available for download.'];
}
const path = entry.path;
// Example returned path on this page: ${lText.stringifyJson(downloadFile?.path ?? '')}
const file = await lCore.getMonitorFile({ path, host });
if (file === false) {
    return [0, 'Failed to read monitor file.'];
}
if (file === null) {
    this._httpCode = 404;
    return [0, 'Monitor file not found.'];
}
const body = file.getStream();
if (!body) {
    return [0, 'Failed to open download stream.'];
}
this._res.setHeader('content-type', 'application/octet-stream');
this._res.setHeader('content-disposition', file.headers?.['content-disposition'] ?? 'attachment');
this._res.setHeader('cache-control', 'no-store');
lCore.writeHead(this._res, 200);
try {
    await stream.pipeline(body, this._res);
}
catch {
    this._res.destroy();
}
return false;`;
        const previewCode = `// Continue with the event and host obtained above.
const entry = event.files.find(item => item.preview !== null);
if (!entry) {
    return [0, 'No files in this event support preview.'];
}
const path = entry.path;
// Example returned path on this page: ${lText.stringifyJson(previewFile?.path ?? '')}
const file = await lCore.getMonitorFile({ path, host, 'preview': true });
if (file === false) {
    return [0, 'Failed to read file, or preview is unavailable.'];
}
if (file === null) {
    this._httpCode = 404;
    return [0, 'Monitor file not found.'];
}
const text = await file.getText();
if (text === null) {
    return [0, 'Failed to read preview.'];
}
return '<pre>' + lText.htmlescape(text) + '</pre>';`;
        echo.push('</table><br><b>Get file paths (controller):</b>',
            `<pre style="white-space: pre-wrap; overflow-wrap: anywhere;">${lText.htmlescape(pathCode)}</pre>`,
            '<b>Download (controller):</b>',
            `<pre style="white-space: pre-wrap; overflow-wrap: anywhere;">${downloadFile ? lText.htmlescape(downloadCode) : 'No saved files are available for download.'}</pre>`,
            '<b>Preview (controller):</b>',
            `<pre style="white-space: pre-wrap; overflow-wrap: anywhere;">${previewFile ? lText.htmlescape(previewCode) : 'No files in this event support preview.'}</pre>`,
            'JSON preview can also use file.getJson(). Files over 1 MiB, CPU profiles and heap snapshots are download-only.',
            '<br><br>' + this._getEnd());
        return echo.join('');
    }

    /**
     * --- 小型 JSON/文本预览或原始文件下载；复杂文件直接流式返回 ---
     * @returns 预览页面或错误；完成流式下载后返回 false
     */
    public async monitorFile(): Promise<string | kebab.Json[] | false> {
        const rtn: kebab.Json[] = [];
        if (!this._checkInput(this._get, {
            'path': ['require', 'string', [0, 'Missing file path.']],
            'host': ['string', [0, 'Invalid host.']],
            'preview': ['string', ['0', '1'], [0, 'Invalid preview option.']],
        }, rtn)) {
            return rtn;
        }
        const host = this._monitorHost(this._get['host']);
        if (host === false) {
            return [0, 'Host must be a configured node.'];
        }
        const preview = this._get['preview'] === '1';
        const file = await lCore.getMonitorFile({ 'path': this._get['path'], host, preview });
        if (file === false) {
            return [0, 'Failed to read file, or preview is unavailable.'];
        }
        if (file === null) {
            this._httpCode = 404;
            return [0, 'Monitor file not found.'];
        }
        if (preview) {
            const text = await file.getText();
            if (text === null) {
                return [0, 'Failed to read preview.'];
            }
            const code = `const file = await lCore.getMonitorFile(${lText.stringifyJson({ 'path': this._get['path'], host, 'preview': true }, 4)});`;
            return `<b>Monitor File Preview</b><hr><pre>${lText.htmlescape(code)}</pre>` +
                `<pre>${lText.htmlescape(text)}</pre><br><br>` + this._getEnd();
        }
        const body = file.getStream();
        if (!body) {
            return [0, 'Failed to open download stream.'];
        }
        this._res.setHeader('content-type', 'application/octet-stream');
        this._res.setHeader('content-disposition', file.headers?.['content-disposition'] ?? 'attachment');
        this._res.setHeader('cache-control', 'no-store');
        const size = file.headers?.['content-length'];
        if (size !== undefined) {
            this._res.setHeader('content-length', size);
        }
        lCore.writeHead(this._res, 200);
        // --- 下载响应已经开始；pipeline 使浏览器断开同时关闭远程读取流 ---
        try {
            await stream.pipeline(body, this._res);
        }
        catch {
            this._res.destroy();
        }
        return false;
    }

    /**
     * --- 获取当前性能快照 ---
     */
    public monitorSnapshot(): string {
        const snapshot = sMonitor.getSnapshot();
        const echo: string[] = [
            '<b>Monitor Snapshot</b>',
            '<hr>',
            `<b>PID:</b> ${snapshot.pid}`,
            `<br><b>Process CPU (100% per core):</b> ${snapshot.cpuProcess}%`,
            `<br><b>System CPU (total):</b> ${snapshot.cpuOs}%`,
            `<br><b>Event Loop Lag:</b> ${snapshot.eloopLag}ms`,
            '<br><br><b>Memory:</b>',
            `<br>RSS: ${lText.sizeFormat(snapshot.mem.rss)}`,
            `<br>Heap Used: ${lText.sizeFormat(snapshot.mem.heapUsed)}`,
            `<br>Heap Total: ${lText.sizeFormat(snapshot.mem.heapTotal)}`,
            `<br>External: ${lText.sizeFormat(snapshot.mem.external)}`,
            `<br>ArrayBuffers: ${lText.sizeFormat(snapshot.mem.arrayBuffers)}`,
            '<br><br><b>V8 Heap:</b>',
            `<br>Used: ${lText.sizeFormat(snapshot.heap.usedSize)}`,
            `<br>Total: ${lText.sizeFormat(snapshot.heap.totalSize)}`,
            `<br>Limit: ${lText.sizeFormat(snapshot.heap.sizeLimit)}`,
            '<br><br><b>OS Memory:</b>',
            `<br>Used: ${lText.sizeFormat(snapshot.osMem.total - snapshot.osMem.free)}`,
            `<br>Total: ${lText.sizeFormat(snapshot.osMem.total)}`,
            `<br><br><b>Active Requests:</b> ${snapshot.activeCount}`,
        ];
        for (const req of snapshot.activeRequests) {
            echo.push(`<br>[${req.method}] ${lText.htmlescape(req.url)} - ${req.duration}ms, PROCESS_CPU_DELTA: ${req.cpuUser + req.cpuSystem}us, PROCESS_MEM_DELTA: ${lText.sizeFormat(req.memDelta)}`);
        }
        echo.push('<br><br>' + this._getEnd());
        return echo.join('');
    }

    /**
     * --- 模拟 CPU 骤升或事件循环阻塞，触发 monitor 告警和诊断采集 ---
     * --- ?mode=block 模拟死循环阻塞，否则模拟非阻塞 CPU 骤升 ---
     */
    public async monitorSpike(): Promise<string> {
        const mode = (this._get['mode'] === 'block')
            ? 'block'
            : 'spike';
        const echo: string[] = [
            `<b>Monitor Spike Simulation (${mode})</b>`,
            '<hr>',
        ];
        const before = sMonitor.getSnapshot();
        echo.push(
            `<b>Before:</b> Process CPU ${before.cpuProcess}%, ` +
            `System CPU ${before.cpuOs}%, ` +
            `RSS ${lText.sizeFormat(before.mem.rss)}`,
        );
        const start = Date.now();
        let count = 0;
        if (mode === 'block') {
            // --- 阻塞事件循环 20 秒，测试看门狗远程诊断采集 ---
            while (Date.now() - start < 20_000) {
                Math.sqrt(Math.random());
                ++count;
            }
        }
        else {
            // --- 不阻塞事件循环，测试 check() 的 spike 检测 ---
            await new Promise<void>((resolve) => {
                const burn = (): void => {
                    const batchEnd = Date.now() + 50;
                    while (Date.now() < batchEnd) {
                        Math.sqrt(Math.random() * 1000000);
                        ++count;
                    }
                    if (Date.now() - start < 20_000) {
                        setImmediate(burn);
                    }
                    else {
                        resolve();
                    }
                };
                burn();
            });
        }
        const after = sMonitor.getSnapshot();
        echo.push(
            `<br><b>After:</b> Process CPU ${after.cpuProcess}%, ` +
            `System CPU ${after.cpuOs}%, ` +
            `RSS ${lText.sizeFormat(after.mem.rss)}, ` +
            `Iterations: ${count}`,
        );
        echo.push(
            '<br><br>Check <code>log/monitor/YYYY/MM/DD/HHmmss-pid-{pid}/</code> for' +
            ` diagnostic files, or <a href="${this._config.const.urlBase}test/monitor-events">view saved events and download files</a>.`,
        );
        echo.push('<br><br>' + this._getEnd());
        return echo.join('');
    }

    /**
     * --- Rate Limit 限流测试 ---
     */
    public async ratelimit(): Promise<string> {
        const echo: string[] = [];
        echo.push('<b>Rate Limit Test</b><hr>');
        const kv = lKv.get(this);
        // --- 滑动窗口限流 ---
        echo.push('<pre>const kv = lKv.get(this);\nconst rtn = await lRateLimit.check(kv, \'test-api\', { \'max\': 5, \'window\': 60 });</pre>');
        const rtn = await lRateLimit.check(kv, 'test-api', { 'max': 5, 'window': 60 });
        echo.push(`Result: ${JSON.stringify(rtn)}`);
        // --- 固定窗口限流 ---
        echo.push('<br><br><pre>const rtn2 = await lRateLimit.checkFixed(kv, \'test-fixed\', { \'max\': 10, \'window\': 60 });</pre>');
        const rtn2 = await lRateLimit.checkFixed(kv, 'test-fixed', { 'max': 10, 'window': 60 });
        echo.push(`Result: ${JSON.stringify(rtn2)}`);
        return echo.join('') + '<br><br>' + this._getEnd();
    }

    /**
     * --- React 最简页面示例：展示一个 React 页面最少需要写哪些内容 ---
     */
    public async reactHelloPage(): Promise<string> {
        return this._loadReactPage('view/hello', {
            'greeting': 'Hello, Kebab React!',
        });
    }

    /**
     * --- React 全页模式测试：组件自主渲染完整 HTML 文档 + 客户端水合，无需 EJS ---
     */
    public async reactPage(): Promise<string> {
        // --- Ctr 方法负责数据准备（可以查数据库、调接口等），组件不包含任何服务端专属代码 ---
        return this._loadReactPage('view/react', {
            'title': 'Kebab React Full Page',
            'serverTime': lTime.format(this, 'Y-m-d H:i:s'),
            'node': process.version,
        });
    }

    /**
     * --- 根据前端路由路径获取对应页面数据，SSR 和 API 共用此方法 ---
     * @param routePath 前端路由路径，如 /user、/user/42
     */
    private _getRouteData(routePath: string): Record<string, kebab.Json> {
        const data: Record<string, kebab.Json> = {};
        // --- 演示用户数据（实际项目中可查数据库） ---
        const users = [
            { 'id': '1', 'name': 'Alice', 'email': 'alice@example.com' },
            { 'id': '2', 'name': 'Bob', 'email': 'bob@example.com' },
            { 'id': '42', 'name': 'Eve', 'email': 'eve@example.com' },
        ];
        if (routePath === '/user' || routePath === '/user/') {
            data['users'] = users;
        }
        else {
            const match = /^\/user\/(\d+)/.exec(routePath);
            if (match) {
                const user = users.find(u => u.id === match[1]);
                if (user) {
                    data['user'] = user;
                }
            }
        }
        return data;
    }

    /**
     * --- BrowserRouter 全页面演示：地址栏联动 + 嵌套路由 + 深链接直接访问 ---
     * --- SSR 时通过 _getRouteData 获取匹配路由的数据注入 props ---
     */
    public async reactRouterPage(): Promise<string> {
        // --- 从请求 URL 中解析前端路由路径 ---
        const reqUrl = (this._req.url ?? '/').split('?')[0];
        const basePrefix = this._config.const.urlBase + 'test/react-router-page';
        const routePath = reqUrl.startsWith(basePrefix)
            ? (reqUrl.substring(basePrefix.length) || '/')
            : '/';
        const routeData = this._getRouteData(routePath);
        return this._loadReactPage('view/react-router', {
            'title': 'Kebab React Router',
            'serverTime': lTime.format(this, 'Y-m-d H:i:s'),
            'node': process.version,
            ...routeData,
        }, {
            'router': 'browser',
            'routerBase': 'test/react-router-page',
        });
    }

    /**
     * --- BrowserRouter SPA 导航时的数据 API，与 SSR 共用 _getRouteData ---
     */
    public reactRouterPageData(): kebab.Json[] {
        const routePath = this._get['path'] ?? '/';
        return [1, this._getRouteData(routePath)];
    }

    /**
     * --- .env 环境变量测试 ---
     */
    public coreEnv(): string {
        const echo: string[] = [];
        echo.push('<b>Env Test</b><hr>');
        echo.push('<pre>process.env.NODE_ENV</pre>');
        echo.push(`Result: ${lText.htmlescape(process.env.NODE_ENV ?? '(not set)')}`);
        echo.push('<br><br><pre>lCore.globalConfig.logFormat</pre>');
        echo.push(`Result: ${lText.htmlescape(lCore.globalConfig.logFormat ?? 'jsonl')}`);
        echo.push('<br><br><pre>lCore.globalConfig.debug</pre>');
        echo.push(`Result: ${lCore.globalConfig.debug}`);
        return echo.join('') + '<br><br>' + this._getEnd();
    }

    /**
     * --- CORS 精细化配置测试 ---
     */
    public ctrCrossFine(): string {
        const echo: string[] = [];
        echo.push('<b>CORS Fine-grained Test</b><hr>');
        echo.push('<pre>this._cross({ \'origins\': [\'http://localhost:3000\'], \'credentials\': true });</pre>');
        this._cross({
            'origins': ['http://localhost:3000', 'http://127.0.0.1:8081'],
            'credentials': true,
        });
        const headers: Record<string, string> = {};
        for (const [key, val] of Object.entries(this._res.getHeaders())) {
            if (key.startsWith('access-control-')) {
                headers[key] = String(val);
            }
        }
        echo.push(`Response CORS Headers: <pre>${JSON.stringify(headers, null, 4)}</pre>`);
        return echo.join('') + '<br><br>' + this._getEnd();
    }

    /**
     * --- 文件上传限制演示页面 ---
     */
    public ctrUploadLimits(): string {
        const urlBase = this._config.const.urlBase;
        return `
<b>File Upload Limits Demo</b><br><br>
<b>Rules:</b>
<ul>
<li>Allowed extensions: <code>.jpg</code>, <code>.png</code>, <code>.pdf</code></li>
<li>Max file size: <code>100 KB</code></li>
<li>If any file is rejected, the entire upload is rejected (returns <code>false</code>)</li>
</ul>
<b>Test cases:</b>
<ol>
<li>Upload a <code>.jpg</code> under 100KB → should succeed</li>
<li>Upload a <code>.exe</code> → should be rejected (extension)</li>
<li>Upload a <code>.jpg</code> over 100KB → should be rejected (size)</li>
<li>Upload 2 files: one valid + one invalid → should reject entire upload</li>
</ol>
<form id="uploadForm" enctype="multipart/form-data">
<input type="file" id="fileInput" multiple><br><br>
<input type="button" value="Upload" onclick="doUpload()">
</form>
Result:<pre id="result">Nothing.</pre>
<script>
function doUpload() {
    var fd = new FormData();
    var files = document.getElementById('fileInput').files;
    for (var i = 0; i < files.length; i++) {
        fd.append('file' + i, files[i]);
    }
    document.getElementById('result').innerText = 'Uploading...';
    fetch('${urlBase}test/ctr-upload-limits1', {
        method: 'POST',
        body: fd
    }).then(function(r) { return r.text(); }).then(function(t) {
        document.getElementById('result').innerText = t;
    }).catch(function(e) {
        document.getElementById('result').innerText = 'Error: ' + e.message;
    });
}
</script>` + this._getEnd();
    }

    /**
     * --- 文件上传限制演示接口 ---
     */
    public async ctrUploadLimits1(): Promise<kebab.Json[]> {
        const rtn = await this._handleFormData({}, {
            'maxFileSize': 100 * 1024,
            'allowedExts': ['jpg', 'png', 'pdf'],
        });
        if (!rtn) {
            return [0, 'Upload rejected. File extension not allowed or size exceeds 100KB limit.'];
        }
        const fileSummary: Record<string, kebab.Json> = {};
        for (const key in this._files) {
            const f = this._files[key];
            fileSummary[key] = Array.isArray(f)
                ? f.map(item => ({ 'name': item.name, 'size': item.size }))
                : { 'name': f.name, 'size': f.size };
        }
        return [1, { 'files': fileSummary, 'post': this._post }];
    }

    /**
     * --- END ---
     */
    private _getEnd(): string {
        const rt = this._getRunTime();
        return 'Processed in ' + rt.toString() + ' second(s), ' + (Math.round(rt * 10000000) / 10000).toString() + 'ms, ' + (Math.round(this._getMemoryUsage() / 1024 * 100) / 100).toString() + ` K.
<style>
body{margin:20px;font-family:system-ui,-apple-system,"Segoe UI","Noto Sans",sans-serif;font-size:16px;line-height:1.65;color:#1f2937;background:#fff;overflow-wrap:anywhere;}
pre,code,kbd,samp{font-family:ui-monospace,"Cascadia Code","SFMono-Regular",Consolas,"Liberation Mono",monospace;font-size:15px;line-height:1.6;}
pre{margin:16px 0;padding:14px 16px;border:1px solid #e5e7eb;border-radius:6px;background:#f3f4f6;white-space:pre-wrap;word-break:normal;}
b,strong,th{font-weight:600;}
input,button,select,textarea{font:inherit;}
hr{margin:24px 0;border:0;border-top:1px solid #d1d5db;}
td,th{padding:8px 10px;border:1px solid #d1d5db;}
@media(max-width:600px){body{margin:12px;}pre{padding:12px;}}
</style><meta name="viewport" content="width=device-width,initial-scale=1">`;
    }

}

// --- 下面是测试代码 ---

/*
class B {

    public a: number = 0;

    protected _data = {
        'a': 0,
    };

    public self(): this {
        return this;
    }

    public selfArray(): this[] {
        return [this];
    }

    public static get<T extends B>(): T & Record<string, any> {
        return new this() as T & Record<string, any>;
    }

}

const d = B.get();
const e = d.self();
console.log('e', e);    // --- B & Record<string, any> ---
const ea = d.selfArray();
console.log('ea', ea);  // --- (B & Record<string, any>)[] ---

// --- 测试代码结束 ---
//*/
