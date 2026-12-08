import * as mysql2 from 'mysql2/promise';
import * as pg from 'pg';
import * as lCore from '#kebab/lib/core.js';
import * as lTime from '#kebab/lib/time.js';
import * as lDb from '#kebab/lib/db.js';
import * as lSqlValue from '#kebab/lib/sql/value.js';
import * as lText from '#kebab/lib/text.js';
import * as kebab from '#kebab/index.js';

// --- 注册解析器 ---
// --- pg 库对以下类型默认返回 string，为与 MySQL 行为保持一致，在此注册解析器转为 JS 原生类型 ---
// --- POLYGON: 返回如 ((1,1),(2,2)) 的字符串，解析为 {x, y}[] ---
pg.types.setTypeParser(pg.types.builtins.POLYGON, val => {
    if (val === null) {
        return null;
    }
    // --- val 如 ((1,1),(2,2),(3,3),(1,1)) ---
    // --- 去除两端括号，然后按分隔解析坐标 ---
    const matches = val
        .replace(/^\(\(/, '')
        .replace(/\)\)$/, '')
        .split('),(');
    const points = matches.map(pair => {
        const [xStr, yStr] = pair.split(',');
        return { 'x': parseFloat(xStr), 'y': parseFloat(yStr) };
    });
    // --- 返回 [{x: 1, y: 1}, {x :2, y: 2}, ... ] ---
    return points;
});
// --- INT8 (bigint): JS Number 无法安全表示 64 位整数，pg 默认返回 string，parseInt 转为 number ---
pg.types.setTypeParser(pg.types.builtins.INT8, val => {
    if (val === null) {
        return null;
    }
    return parseInt(val);
});

/** --- 数据库连接对象 --- */
export class Connection {
    /** --- 本连接最后一次使用时间 --- */
    private _last: number = 0;

    /** --- 最后两次执行的 sql 完整串 --- */
    private readonly _lastSql: Array<{
        'sql': string;
        'values'?: kebab.DbValue[];
    }> = [];

    /** --- 数据库连接对象 --- */
    private readonly _link: mysql2.Connection | pg.Client;

    /** --- 当前连接是否正在被独占使用 --- */
    private _using: boolean = false;

    /** --- 当发生断开，则需从连接池移除连接 --- */
    private _lost: boolean = false;

    /** --- 当前正在处理事务 --- */
    private _transaction: boolean = false;

    /** --- 当前的连接配置信息 --- */
    private readonly _etc: kebab.IConfigDb;

    public constructor(etc: kebab.IConfigDb, link: mysql2.Connection | pg.Client) {
        this._etc = etc;
        this._link = link;
        this.refreshLast();
    }

    /**
     * --- 获取连接 etc 信息 ---
     */
    public getEtc(): kebab.IConfigDb {
        return this._etc;
    }

    /** --- 获取数据库服务类型 --- */
    public getService(): lDb.ESERVICE {
        return this._link instanceof pg.Client ? lDb.ESERVICE.PGSQL : lDb.ESERVICE.MYSQL;
    }

    /**
     * --- 获取最后一次获取连接的时间 ---
     */
    public getLast(): number {
        return this._last;
    }

    /**
     * --- 获取最后两次执行的 sql 字符串 ---
     */
    public getLastSql(): Array<{
        'sql': string;
        'values'?: kebab.DbValue[];
    }> {
        return this._lastSql;
    }

    /**
     * --- 将本条连接设置为不可用 ---
     */
    public setLost(): void {
        this._lost = true;
    }

    /**
     * --- 是否已经丢失 ---
     */
    public isLost(): boolean {
        return this._lost;
    }

    /**
     * --- 是否是开启事务状态 ---
     */
    public isTransaction(): boolean {
        return this._transaction;
    }

    /**
     * --- 获取当前状态是否正在被使用中 ---
     */
    public isUsing(): boolean {
        return this._using;
    }

    /**
     * --- 判断是否可用（丢失的也算不可用），返回 true 代表获取成功 ---
     * @param opt 获取选项，连接巡检独占时不刷新最后使用时间
     */
    public using(opt: {
        'refreshLast'?: boolean;
    } = {}): boolean {
        if (this._lost || this._using) {
            return false;
        }
        else {
            if (opt.refreshLast !== false) {
                this.refreshLast();
            }
            this._using = true;
            return true;
        }
    }

    /**
     * --- 取消占用 ---
     */
    public used(): void {
        this._using = false;
    }

    /**
     * --- 设定最后使用时间 ---
     */
    public refreshLast(): void {
        this._last = lTime.stamp();
    }

    /**
     * --- 通过执行一条语句判断当前连接是否可用 ---
     * @param last 是否刷新最后使用时间（默认刷新）
     */
    public async isAvailable(last = true): Promise<boolean> {
        if (last) {
            this.refreshLast();
        }
        try {
            // --- 收窄 pg.Client 与 mysql2.Connection 的联合类型后再调用 query ---
            if (this._link instanceof pg.Client) {
                await this._link.query('SELECT 1');
            }
            else {
                await this._link.query('SELECT 1');
            }
            return true;
        }
        catch {
            return false;
        }
    }

    /**
     * --- 执行一条 SQL 并获得返回数据 ---
     * @param sql 执行的 SQL 字符串
     * @param values SQL 占位符绑定的值
     * @param opt 查询选项（单连接模式下忽略）
     * @returns 查询结果，result = -500 表示查询失败
     */
    public query(sql: string, values?: kebab.DbValue[], opt?: lDb.IQueryOptions): Promise<lDb.IData>;
    /**
     * --- 执行一条 SQL，按指定类型返回数据行 ---
     * @typeParam TRow SQL 返回的行结构，由调用方根据查询字段指定
     * @param sql 执行的 SQL 字符串
     * @param values SQL 占位符绑定的值
     * @param opt 查询选项（单连接模式下忽略）
     * @returns 查询结果，result = -500 表示查询失败
     */
    public query<TRow extends object>(
        sql: string,
        values?: kebab.DbValue[],
        opt?: lDb.IQueryOptions
    ): Promise<lDb.IData<TRow>>;
    public async query<TRow extends object>(
        sql: string,
        values?: kebab.DbValue[]
    ): Promise<lDb.IData<TRow>> {
        const rtn: lDb.IData<TRow> = {
            'rows': null,
            'fields': [],
            'error': null,
            'result': 1,
        };
        if (!sql?.trim()) {
            rtn.error = {
                'message': 'Empty SQL',
                'errno': 0,
            };
            rtn.result = -500;
            if (!this._transaction) {
                this._using = false;
            }
            return rtn;
        }
        try {
            values = lSqlValue.serializeList(values);
            this.refreshLast();
            if (this._lastSql.length === 2) {
                this._lastSql.splice(0, 1);
            }
            this._lastSql.push({
                'sql': sql,
                'values': values
            });
            const time = Date.now();
            if (this._link instanceof pg.Client) {
                const res = await this._link.query<TRow>(sql, values);
                rtn.rows = res.rows;
                rtn.fields = res.fields.map(item => ({
                    'name': item.name,
                    'length': item.dataTypeSize,
                }));
            }
            else {
                const res = await this._link.query(sql, values);
                rtn.rows = res[0] as TRow[];
                if (res[1]) {
                    rtn.fields = res[1].map(item => ({
                        'name': item.orgName || item.name,
                        'length': item.length ?? -1,
                    }));
                }
            }
            const slowSqlMs = lCore.globalConfig.slowSqlMs ?? 200;
            const elapsed = Date.now() - time;
            if (slowSqlMs > 0 && elapsed > slowSqlMs) {
                lCore.log({}, `[WARNING][DB][Connection][query] slow sql ${elapsed}ms: ` + sql, '-warning');
            }
        }
        catch (e: any) {
            rtn.error = {
                'message': e.message,
                'errno': e.errno ?? (e.code ? Number(e.code.replace(/[a-zA-Z]/g, '')) : 0),
            };
            rtn.result = -500;
        }
        if (!this._transaction) {
            this._using = false;
        }
        // --- 返回数据 ---
        return rtn;
    }

    /**
     * --- 执行一条 SQL 并获得影响行数对象 packet ---
     * @param sql 执行的 SQL 字符串
     * @param values 要替换的 data 数据
     */
    public async execute(sql: string, values?: kebab.DbValue[]): Promise<lDb.IPacket> {
        const rtn: lDb.IPacket = {
            'packet': null,
            'fields': [],
            'error': null,
            'result': 1,
        };
        if (!sql?.trim()) {
            rtn.error = {
                'message': 'Empty SQL',
                'errno': 0,
            };
            rtn.result = -500;
            if (!this._transaction) {
                this._using = false;
            }
            return rtn;
        }
        try {
            values = lSqlValue.serializeList(values);
            this.refreshLast();
            if (this._lastSql.length === 2) {
                this._lastSql.splice(0, 1);
            }
            this._lastSql.push({
                'sql': sql,
                'values': values,
            });
            const time = Date.now();
            if (this._link instanceof pg.Client) {
                if (sql.startsWith('INSERT ') && !sql.includes('RETURNING ')) {
                    if (sql.endsWith(';')) {
                        sql = sql.slice(0, -1);
                    }
                    sql += ' RETURNING "id"';
                }
                const res = await this._link.query(sql, values);
                rtn.packet = {
                    'affected': res.rowCount ?? 0,
                    'insert': res.rows[0]?.id ?? 0,
                };
                rtn.fields = res.fields.map(item => ({
                    'name': item.name,
                    'length': item.dataTypeSize,
                }));
            }
            else {
                const res = await this._link.query<mysql2.ResultSetHeader>(sql, values);
                rtn.packet = {
                    'affected': res[0].affectedRows,
                    'insert': res[0].insertId,
                };
                if (res[1]) {
                    rtn.fields = res[1].map(item => ({
                        'name': item.orgName,
                        'length': item.length ?? -1,
                    }));
                }
            }
            const slowSqlMs = lCore.globalConfig.slowSqlMs ?? 200;
            const elapsed = Date.now() - time;
            if (slowSqlMs > 0 && elapsed > slowSqlMs) {
                lCore.log({}, `[WARNING][DB][Connection][execute] slow sql ${elapsed}ms: ` + sql, '-warning');
            }
        }
        catch (e: any) {
            let errno = e.errno ?? (e.code ? Number(e.code.replace(/[a-zA-Z]/g, '')) : 0);
            if (errno === 23505) {
                errno = 1062;
            }
            // --- e.errno 可能为 1062 ---
            rtn.error = {
                'message': e.message,
                'errno': errno,
            };
            rtn.result = -500;
        }
        if (!this._transaction) {
            this._using = false;
        }
        // --- 返回数据 ---
        return rtn;
    }

    /**
     * --- 关闭连接，一般情况下不使用 ---
     */
    public async end(): Promise<boolean> {
        // --- 驱动的 end 事件可能在异步关闭完成后才触发，提前标记避免连接池在关闭期间重新取到本连接 ---
        this._lost = true;
        try {
            await this._link.end();
            return true;
        }
        catch {
            return false;
        }
    }

    /**
     * --- 开启事务，只能在独占连接中使用 ---
     * @param logError 失败时是否记录错误，连接池在非最后一次重试时传 false
     * @returns 是否开启成功
     */
    public async beginTransaction(logError = true): Promise<boolean> {
        if (this._using) {
            try {
                this._transaction = true;
                if (this._link instanceof pg.Client) {
                    await this._link.query('BEGIN');
                }
                else {
                    await this._link.beginTransaction();
                }
                return true;
            }
            catch (e: unknown) {
                this._transaction = false;
                this._using = false;
                this._lost = true;
                if (logError) {
                    lCore.log({}, '[DB][Connection][beginTransaction] ' + lText.stringifyError(e), '-error');
                }
                return false;
            }
        }
        else {
            if (logError) {
                lCore.log({}, '[DB][Connection][beginTransaction] connection is not in use', '-error');
            }
            return false;
        }
    }

    public async commit(): Promise<boolean> {
        try {
            if (this._link instanceof pg.Client) {
                await this._link.query('COMMIT');
            }
            else {
                await this._link.commit();
            }
            this.refreshLast();
            this._transaction = false;
            this._using = false;
            return true;
        }
        catch (e: unknown) {
            this._lost = true;
            lCore.log({}, '[DB][Connection][commit] ' + lText.stringifyError(e), '-error');
            return false;
        }
    }

    public async rollback(): Promise<boolean> {
        try {
            if (this._link instanceof pg.Client) {
                await this._link.query('ROLLBACK');
            }
            else {
                await this._link.rollback();
            }
            this.refreshLast();
            this._transaction = false;
            this._using = false;
            return true;
        }
        catch (e: unknown) {
            this._lost = true;
            lCore.log({}, '[DB][Connection][rollback] ' + lText.stringifyError(e), '-error');
            return false;
        }
    }
}
