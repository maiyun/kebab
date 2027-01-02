/**
 * Project: Kebab, User: JianSuoQiYue
 * Date: 2019-6-5 22:01:40
 * Last: 2020-3-30 00:11:15, 2022-12-29 00:10:28, 2023-5-24 18:59:27, 2025-11-6 16:32:11
 */

/*
 * --- Mysql ---
CREATE TABLE `session` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `token` char(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  `data` text NOT NULL,
  `time_update` bigint NOT NULL,
  `time_add` bigint NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `token` (`token`),
  KEY `time_update` (`time_update`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci

--- Pgsql ---
CREATE TABLE "session" (
  "id" BIGINT NOT NULL GENERATED ALWAYS AS IDENTITY,
  "token" char(32) NOT NULL,
  "data" text NOT NULL,
  "time_update" bigint NOT NULL,
  "time_add" bigint NOT NULL,
  PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "session_token" ON "session" ("token");
CREATE INDEX "session_time_update" ON "session" ("time_update");
*/

// --- 库和定义 ---
import * as lCore from '#kebab/lib/core.js';
import * as lTime from '#kebab/lib/time.js';
import * as lDb from '#kebab/lib/db.js';
import * as lKv from '#kebab/lib/kv.js';
import * as lSql from '#kebab/lib/sql.js';
import * as lText from '#kebab/lib/text.js';
import * as sCtr from '#kebab/sys/ctr.js';

export interface IOptions {
    /** --- Session 名称，默认取配置 --- */
    'name'?: string;
    /** --- 有效期秒数，默认 172800 --- */
    'ttl'?: number;
    /** --- Cookie 是否仅 HTTPS 发送 --- */
    'ssl'?: boolean;
    /** --- Cookie 生效域名 --- */
    'domain'?: string;
    /** --- 数据库存储时的表名前缀 --- */
    'sqlPre'?: string;
    /** --- 显式指定 Session ID，优先于请求凭据；空字符串表示新建匿名会话 --- */
    'token'?: string;
    /** --- auth 开启时读取的专用头名，值为原始 Session ID；未设置则读取 Authorization / _auth --- */
    'header'?: string;
    /** --- 是否读取和写入 Cookie；省略时仅在未提供外部凭据时写入，true 强制写入，false 不读不写 --- */
    'cookie'?: boolean;
}

export class Session {

    /** --- 数据库操作对象 --- */
    private _link!: lDb.Pool | lKv.Kv;

    /** --- Sql 对象 ---  */
    private _sql!: lSql.Sql;

    /** --- session 在前端或 Kv 中储存的名前缀 --- */
    private _name!: string;

    /** --- 当前 Session 的 token --- */
    private _token: string = '';

    /** --- Session 有效期 --- */
    private _ttl: number = 0;

    /** --- Cookie 是否仅 HTTPS 发送 --- */
    private _ssl: boolean = false;

    /** --- Cookie 生效域名 --- */
    private _domain?: string;

    /** --- 本次会话是否需要写入 Cookie --- */
    private _writeCookie: boolean = false;

    /** --- ctr 对象 --- */
    private _ctr!: sCtr.Ctr;

    /** --- 关联到当前会话的控制器集合（如 middle 与业务 ctr），轮换时同步刷新 _session 引用 --- */
    private readonly _boundCtrs: Set<sCtr.Ctr> = new Set();

    /** --- Session 是否已完成初始化，失败时禁止 update 写回存储 --- */
    private _ready: boolean = false;

    /**
     * --- 初始化函数，相当于 construct ---
     * @param ctr 模型实例
     * @param link Kv 或 Db 实例
     * @param auth 开启请求凭据读取，使用 opt.header 或 Authorization / GET、POST 的 _auth；提供无效凭据不回退 Cookie
     * @param opt 选项
     * @returns false 表示系统错误
     */
    public async init(
        ctr: sCtr.Ctr,
        link: lDb.Pool | lKv.Kv,
        auth: boolean = false,
        opt: IOptions = {}
    ): Promise<boolean> {
        const config = ctr.getPrototype('_config');
        this._ssl = opt.ssl ?? config.session.ssl ?? false;
        this._domain = opt.domain;
        this._name = opt.name ?? config.session.name;
        this._ttl = opt.ttl ?? config.session.ttl ?? 172800;
        const tim: number = lTime.stamp();
        this._ctr = ctr;
        this._boundCtrs.clear();
        this._boundCtrs.add(ctr);
        this._token = '';
        this._ready = false;
        this._writeCookie = false;

        /** --- 用户是否已明确提供了凭据，空值或格式错误也禁止回退 Cookie --- */
        let supplied = false;
        if (opt.token !== undefined) {
            supplied = true;
            this._token = opt.token;
        }
        else if (auth) {
            const headers = ctr.getPrototype('_headers');
            if (opt.header !== undefined) {
                const value = headers[opt.header.toLowerCase()];
                supplied = value !== undefined;
                if (typeof value === 'string') {
                    this._token = value.trim();
                }
            }
            else {
                supplied = headers['authorization'] !== undefined ||
                    ctr.getPrototype('_get')['_auth'] !== undefined ||
                    ctr.getPrototype('_post')['_auth'] !== undefined;
                const a = ctr.getAuthorization();
                if (a && a.type === 'bearer') {
                    this._token = a.token;
                }
                else if (a && a.type === 'basic' && a.user === 'token') {
                    // --- 已有客户端以 Basic 的密码字段传递 Session ID ---
                    this._token = a.pwd;
                }
            }
        }
        const cookie = ctr.getPrototype('_cookie');
        if (opt.cookie !== false && !supplied && cookie[this._name]) {
            this._token = cookie[this._name];
        }
        // --- 限制客户端传入 Token 的格式与长度，防止拼接非法存储键或超大键 ---
        if (this._token !== '' && !/^[A-Za-z0-9_-]{1,128}$/.test(this._token)) {
            this._token = '';
        }

        this._link = link;
        if (link instanceof lDb.Pool) {
            this._sql = lSql.get({
                'service': link.getService(),
                'ctr': ctr,
                'pre': opt.sqlPre,
            });
            await this._gc();    // --- 执行 gc ---
        }

        // --- 初始化 Session 数组 ---
        let session: Record<string, any> = {};
        let needInsert: boolean = false;
        // --- 有 token 则查看 token 的信息是否存在 ---
        if (this._token !== '') {
            // --- 如果启用了内存加速则在内存找 ---
            if (this._link instanceof lKv.Kv) {
                // --- Kv ---
                const data = await this._link.getJson(this._name + '_' + this._token);
                if (data === null) {
                    needInsert = true;
                }
                else if (data === false) {
                    this._token = '';
                    return false;
                }
                else {
                    session = data;
                }
            }
            else {
                // --- 数据库 ---
                this._sql.select('*', 'session').where([
                    ['time_update', '>=', tim - this._ttl],
                    { 'token': this._token }
                ]);
                const data = await this._link.query(this._sql.getSql(), this._sql.getData());
                if (data.rows?.[0]) {
                    const parsed = lText.parseJson<Record<string, any>>(data.rows[0].data);
                    if (parsed === false || parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
                        this._token = '';
                        return false;
                    }
                    session = parsed;
                }
                else if (data.result === -500) {
                    this._token = '';
                    return false;
                }
                else {
                    needInsert = true;
                }
            }
        }
        else {
            // --- 全新的机子 ---
            needInsert = true;
        }
        ctr.setPrototype('_session', session);
        // --- 本来就该添加个新 Session ---
        // --- 内存和数据库里没找到的也该添加个新 Session ---
        // --- 数据库的 Session 已经过期加新 Session ---
        // --- 如果不存在不允许加新则返回错误 ---
        if (needInsert) {
            const created = await this._createRecord({}, tim);
            if (created === false) {
                this._token = '';
                return false;
            }
            this._token = created;
        }

        // --- 客户端通过 Authorization/_auth/header/token 提供凭据时默认不写回 Cookie，防止会话固定 ---
        this._writeCookie = opt.cookie === true || (opt.cookie !== false && !supplied);
        if (this._writeCookie) {
            this._setSessionCookie();
        }

        this._ready = true;
        return true;
    }

    /**
     * --- 轮换当前 Session ID，写入新存储并作废旧 token；用于登录、提权、改密后防会话固定 ---
     * @param opt.keepData 是否保留当前会话数据，默认 true
     * @returns 是否轮换成功；未初始化或写入失败返回 false
     */
    public async regenerate(opt: { 'keepData'?: boolean; } = {}): Promise<boolean> {
        if (!this._ready || !this._token) {
            return false;
        }
        const oldToken = this._token;
        const nextData: Record<string, unknown> = opt.keepData === false
            ? {}
            : (this._ctr.getPrototype('_session') ?? {});
        const newToken = await this._createRecord(nextData, lTime.stamp());
        if (newToken === false) {
            return false;
        }
        if (this._link instanceof lKv.Kv) {
            await this._link.del(`${this._name}_${oldToken}`);
        }
        else {
            this._sql.delete('session').where([{ 'token': oldToken }]);
            await this._link.execute(this._sql.getSql(), this._sql.getData());
        }

        this._token = newToken;
        for (const boundCtr of this._boundCtrs) {
            boundCtr.setPrototype('_session', nextData);
        }
        if (this._writeCookie) {
            this._setSessionCookie();
        }
        return true;
    }

    /**
     * --- 绑定后续接管请求的控制器，确保轮换会话与结束写回与当前控制器保持同步 ---
     * @param ctr 业务控制器实例
     */
    public bindCtr(ctr: sCtr.Ctr): void {
        this._ctr = ctr;
        this._boundCtrs.add(ctr);
    }

    /**
     * --- 生成不冲突的新 token 并写入 KV 或数据库，最多重试 5 次 ---
     * @param data 初始会话数据
     * @param tim 当前秒级时间戳
     * @returns 新生成的 token；写入失败或重试耗尽返回 false
     */
    private async _createRecord(data: Record<string, unknown>, tim: number): Promise<string | false> {
        if (this._link instanceof lKv.Kv) {
            for (let count = 0; count < 5; ++count) {
                const token = lCore.random(32, lCore.RANDOM_LUN);
                if (await this._link.set(`${this._name}_${token}`, data, this._ttl, 'nx')) {
                    return token;
                }
            }
            return false;
        }
        const jsonData = lText.stringifyJson(data);
        for (let count = 0; count < 5; ++count) {
            const token = lCore.random(32, lCore.RANDOM_LUN);
            this._sql.insert('session').values({
                'token': token,
                'data': jsonData,
                'time_update': tim,
                'time_add': tim,
            });
            const r = await this._link.execute(this._sql.getSql(), this._sql.getData());
            if (!r.error) {
                return token;
            }
            if (r.error.errno !== 1062) {
                return false;
            }
        }
        return false;
    }

    /**
     * --- 向响应写入当前 Session Cookie，并替换同响应中已存在的同名 Cookie ---
     * @returns void
     */
    private _setSessionCookie(): void {
        const res = this._ctr.getPrototype('_res');
        if (res) {
            const existing = res.getHeader('set-cookie');
            let list: string[] = [];
            if (Array.isArray(existing)) {
                list = existing.map(String);
            }
            else if (existing !== undefined) {
                list = [String(existing)];
            }
            const prefix = `${this._name}=`;
            const filtered = list.filter(item => !item.startsWith(prefix));
            if (filtered.length !== list.length) {
                res.setHeader('set-cookie', filtered);
            }
        }
        lCore.setCookie(this._ctr, this._name, this._token, {
            'ttl': this._ttl,
            'domain': this._domain,
            'ssl': this._ssl,
            'httponly': true,
            'samesite': 'Lax',
        });
    }

    /**
     * --- 获取当前的 token 值 ---
     */
    public getToken(): string {
        return this._token;
    }

    /**
     * --- 获取当前的 cookie 的 name 值 ---
     */
    public getName(): string {
        return this._name;
    }

    /**
     * --- 页面整体结束时，要写入到 Kv 或 数据库 ---
     */
    public async update(): Promise<void> {
        if (!this._ready || !this._token) {
            return;
        }
        if (this._link instanceof lKv.Kv) {
            await this._link.set(this._name + '_' + this._token, this._ctr.getPrototype('_session'), this._ttl);
        }
        else {
            this._sql.update('session', [{
                'data': lText.stringifyJson(this._ctr.getPrototype('_session')),
                'time_update': lTime.stamp(),
            }]).where([{
                'token': this._token
            }]);
            await this._link.execute(this._sql.getSql(), this._sql.getData());
        }
    }

    /**
     * --- 根据情况清空 Db 状态下的 session 表垃圾数据 ---
     * --- 仅能在 Db 模式执行，非 Db 模式则等于没运行 ---
     */
    private async _gc(): Promise<void> {
        if (!(this._link instanceof lDb.Pool)) {
            return;
        }
        if (lCore.rand(0, 20) !== 10) {
            return;
        }
        this._sql.delete('session').where([
            ['time_update', '<', lTime.stamp() - this._ttl]
        ]);
        await this._link.execute(this._sql.getSql(), this._sql.getData());
    }

}

export { Login } from './session/login.js';
export type { ILoginCreateOptions, ILoginIdentity, ILoginRecord, IListLogin, ILoginOptions, LoginValue } from './session/login.js';
