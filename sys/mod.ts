/**
 * Project: Kebab, User: JianSuoQiYue
 * Date: 2019-6-4 21:35
 * Last: 2020-4-14 13:33:51, 2022-07-23 16:01:34, 2022-09-06 22:59:26, 2023-5-24 19:11:37, 2023-6-13 21:47:58, 2023-7-10 18:54:03, 2023-8-23 17:03:16, 2023-12-11 15:21:22, 2023-12-20 23:12:03, 2024-3-8 16:05:29, 2024-3-20 19:58:15, 2024-8-11 21:14:54, 2024-10-5 14:00:22, 2024-12-14 19:58:34, 2025-9-23 11:01:36, 2025-11-5 16:34:31
 */
import * as lSql from '#kebab/lib/sql.js';
import * as lDb from '#kebab/lib/db.js';
import * as lSqlValue from '#kebab/lib/sql/value.js';
import * as lCore from '#kebab/lib/core.js';
import * as lText from '#kebab/lib/text.js';
import * as sCtr from '#kebab/sys/ctr.js';
import * as kebab from '#kebab/index.js';

/** --- Mod 基类内部实例属性缓存（首次构造时动态采集，避免手写清单遗漏） --- */
let modInternalKeys: ReadonlySet<string> | null = null;

/** --- 原型敏感键，禁止写入模型实例 --- */
const PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * --- 校验分表后缀仅含安全标识符字符，防止拼接表名导致 SQL 注入 ---
 * @param index 待校验的分表后缀
 * @returns 是否合法
 */
function isValidShardIndex(index: unknown): index is string {
    return typeof index === 'string' && /^[a-zA-Z0-9_]+$/.test(index);
}

/** --- 只获取变量 --- */
export type TOnlyProperties<T> = {
    [K in keyof T as T[K] extends (...args: any[]) => any ? never : K]: T[K]
};

/** --- 必包含记录补查配置（仅单表模式有效） --- */
export interface IModContain {
    /** --- 匹配字段名 --- */
    'key': string;
    /** --- 必须包含的字段值列表 --- */
    'list': string[];
    /** --- 可选，补查时的显式安全范围条件；省略时默认继承主查询全部 WHERE --- */
    'where'?: string | kebab.Json;
}

/** --- 由 SELECT 决定字段的原生查询行 --- */
export type TModRow = Record<string, kebab.Json>;

/** --- 按条件查询单条记录的选项 --- */
export interface IModOneOptions {
    /** --- 所属控制器，用于错误日志 --- */
    'ctr'?: sCtr.Ctr;
    /** --- 加锁时确保 WHERE 条件命中索引，以免锁定过多记录 --- */
    'lock'?: boolean;
    /** --- MySQL 表前缀或 PostgreSQL Schema 名 --- */
    'pre'?: string;
    /** --- 分表后缀 --- */
    'index'?: string | string[];
    /** --- 指定查询字段 --- */
    'select'?: string | string[];
    /** --- 排序字段与方向 --- */
    'by'?: [string | string[], 'DESC' | 'ASC'];
    /** --- SQL 优化提示 --- */
    'hint'?: string;
    /** --- 是否优先使用只读从库，默认 false（走主库）；加锁或事务内仍走主库 --- */
    'read'?: boolean;
}

/** --- 一批游标查询结果，hasMore 表示扫描方向上还有记录 --- */
export interface ICursorPage<T extends object = Record<string, unknown>> {
    'list': T[];
    'hasMore': boolean;
    'next': lSql.TCursorValue[] | null;
    'previous': lSql.TCursorValue[] | null;
}

/** --- 条数列表 --- */
export class Rows<T extends Mod> implements IRows<T> {

    private readonly _items: T[];

    public constructor(initialItems: T[] = []) {
        this._items = initialItems;
    }

    /** --- 总行数 --- */
    public get length(): number {
        return this._items.length;
    }

    /** --- 通过索引获取一个对象 --- */
    public item(index: number): T {
        return this._items[index];
    }

    /** --- 将模型转换为普通对象数组 --- */
    public toArray(): TModRow[];
    /** --- 将模型转换为指定行类型的普通对象数组 --- */
    public toArray<TRow extends object>(): TRow[];
    public toArray(): TModRow[] {
        return this._items.map(i => i.toArray());
    }

    /** --- 根据规则筛掉项，predicate 返回 true 代表保留 --- */
    public filter(predicate: (value: T, index: number) => boolean): Rows<T> {
        return new Rows<T>(this._items.filter(predicate));
    }

    /** --- 重塑对象内容为数组 --- */
    public map<TU>(callbackfn: (value: T, index: number) => TU): TU[] {
        const items: TU[] = [];
        for (let i = 0; i < this._items.length; ++i) {
            items.push(callbackfn(this._items[i], i));
        }
        return items;
    }

    /** --- for of --- */
    public [Symbol.iterator](): IterableIterator<T> {
        return this._items[Symbol.iterator]();
    }
}

/**
 * --- 开启软更需要在表添加字段：ALTER TABLE `table_name` ADD `time_remove` bigint NOT NULL DEFAULT '0' AFTER `xxx`; ---
 */
export default class Mod {

    /** --- 表名 --- */
    protected static _$table: string = '';

    /** --- 主键字段名 --- */
    protected static _$primary: string = 'id';

    /**
     * --- 表的分区字段名，如 ['time_push'] ---
     * 只填分区字段，不用额外填写主键；save、remove、refresh 默认会把主键一起加入 WHERE。
     * 读取记录后不要修改主键或分区字段；留空时只使用主键。
     */
    protected static _$partition: string[] = [];

    /** --- 设置后将由 _keyGenerator 函数生成唯一字段 --- */
    protected static _$key: string = '';

    /** --- 自动 key 冲突目标：MySQL 为索引名；PGSQL 为唯一字段或字段数组，PG 留空使用 _$key，不支持部分或表达式索引 --- */
    protected static _$index: string | string[] = '';

    /** --- 前缀，MySQL 时为表前缀（如 prefix_），PostgreSQL 时为 Schema 名。顺序：选项前缀 -> 本前缀 -> 配置文件前缀 --- */
    protected static _$pre?: string;

    /** --- 声明为 pgvector 向量列的字段名列表；写入时自动按 ::vector 序列化，读取时自动解析为 number[] --- */
    protected static _$vectors: string[] = [];

    /** --- 要 update 的内容 --- */
    protected _updates: Record<string, boolean> = {};

    /** --- 要在数据库边界序列化的 JSON 字段 --- */
    protected _jsonUpdates: Record<string, boolean> = {};

    /** --- 要在数据库边界序列化的向量字段 --- */
    protected _vectorUpdates: Record<string, boolean> = {};

    /** --- 模型获取的属性 --- */
    protected _data: Record<string, any> = {};

    /** --- 加载或落库时捕获的主键与分区字段快照，防止 set() 改写后定位到其他记录 --- */
    private _identity: Record<string, unknown> = {};

    /** --- 当前选择的分表 _ 后缀，多个代表联查 --- */
    protected _index: string[] | null = null;

    /** --- 分表后缀是否非法，非法时阻断所有 SQL 构建与执行 --- */
    private readonly _indexError: boolean = false;

    /** --- 必须追加的数据筛选 key 与 values，仅单表模式有效 --- */
    protected _contain: IModContain | null = null;

    /** --- 已算出的 total --- */
    protected _total: number[] = [];

    /** --- 数据库连接对象 --- */
    protected _db!: lDb.Pool | lDb.Transaction;

    /** --- Sql 对象 --- */
    protected _sql!: lSql.Sql;

    /** --- ctr 对象 --- */
    protected _ctr?: sCtr.Ctr = undefined;

    /** --- 主表筛选前缀，优先 alias，其次表名 --- */
    protected _fieldPrefix: string = '';

    /** --- 当前查询是否优先使用只读从库 --- */
    protected _read: boolean = false;

    /**
     * --- 构造函数 ---
     * @param opt 选项
     */
    public constructor(opt: {
        'db': lDb.Pool | lDb.Transaction;
        'ctr'?: sCtr.Ctr;
        /** --- 框架会自动去重 --- */
        'index'?: string | string[];
        'alias'?: string;
        'row'?: Record<string, any>;
        'select'?: string | Array<string | lSql.IRawValue>;
        'where'?: string | kebab.Json;
        'contain'?: IModContain;
        /** --- MySQL 优化器 Hint，如 `INDEX(\`t\` \`idx_xx\`)`，注入到 SELECT 后 --- */
        'hint'?: string;
        /** --- MySQL 表前缀或 PostgreSQL Schema 名，优先级：选项 > 类属性 > 配置 --- */
        'pre'?: string;
        /** --- 是否优先使用只读从库，默认 false（走主库） --- */
        'read'?: boolean;
    }) {
        /** --- 导入 ctr 对象 --- */
        this._ctr = opt.ctr;
        /** --- 导入数据库连接 --- */
        this._db = opt.db;
        this._read = Boolean(opt.read);
        /** --- 新建 sql 对象 --- */
        this._sql = lSql.get({
            'service': this._db.getService() ?? lDb.ESERVICE.PGSQL,
            'ctr': opt.ctr,
            'pre': opt.pre ?? (this.constructor as any)._$pre,
        });
        /** --- 设置优化器 Hint --- */
        if (opt.hint) {
            this._sql.hint(opt.hint);
        }
        if (opt.index) {
            const list = typeof opt.index === 'string' ? [opt.index] : [...new Set(opt.index)];
            if (list.length > 0 && list.every(isValidShardIndex)) {
                this._index = list;
            }
            else {
                this._indexError = true;
            }
        }
        if (opt.contain) {
            this._contain = opt.contain;
        }
        // --- 在合并业务行数据与子类字段初始化前采集 Mod 基类自有属性，防止 set() 覆写内部状态 ---
        modInternalKeys ??= new Set(Object.getOwnPropertyNames(this));
        // --- 第三个参数用于内部数据导入，将 data 数据合并到本实例化类 ---
        if (opt.row) {
            const cstr = this.constructor as typeof Mod;
            cstr._parseRowVectors(opt.row);
            for (const k in opt.row) {
                const v = opt.row[k];
                this._data[k] = v;
                (this as any)[k] = v;
            }
            this._captureIdentity();
        }
        /** --- 是否有 select --- */
        const select = opt.select ?? (opt.where ? '*' : '');
        const table =
            ((this.constructor as any)._$table as string) +
            (this._index !== null ? ('_' + this._index[0]) : '');
        this._fieldPrefix = opt.alias ?? table;
        this._sql.select(
            select,
            table +
            (opt.alias ? ' ' + opt.alias : '')
        );
        if (this._indexError) {
            this._sql.setError('Invalid SQL shard index');
        }
        if (opt.where !== undefined) {
            this._sql.where(opt.where);
        }
    }

    // --- 静态方法 ---

    /** --- 创建字段对象 --- */
    public static column(field: string): {
        'type': 'column';
        'token': string;
        'value': string;
    } {
        return lSql.column(field);
    }

    /** --- 创建字面量值对象，用于 where 条件中 v[0] 需要是值而非字段名的场景 --- */
    public static value(val: kebab.DbValue): {
        'type': 'value';
        'token': string;
        'value': kebab.DbValue;
    } {
        return lSql.value(val);
    }

    /** --- 标记 JSON 字段；模型内保持原始对象，写入数据库时再序列化 --- */
    public static json<T>(obj: T): T {
        return lSql.json(obj);
    }

    /** --- 标记 pgvector 向量字段；模型内保持 number[]，写入数据库时再序列化 --- */
    public static vector(vec: number[]): number[] {
        return lSql.vector(vec);
    }

    /** --- 将 pgvector 文本格式或数值数组解析为 number[] --- */
    public static parseVector(val: unknown): number[] | null {
        return lSql.parseVector(val);
    }

    /**
     * --- 就地解析查询行中声明在 _$vectors 里的向量列 ---
     * @param row 数据库返回的单行记录
     */
    private static _parseRowVectors(row: Record<string, any>): void {
        if (!this._$vectors.length) {
            return;
        }
        for (const field of this._$vectors) {
            if (!Object.hasOwn(row, field)) {
                continue;
            }
            const raw = row[field];
            if (typeof raw !== 'string') {
                continue;
            }
            const parsed = lSqlValue.parseVector(raw);
            if (parsed !== null) {
                row[field] = parsed;
            }
        }
    }

    /**
     * --- 创建对象筛选条件的显式操作符值，如 { 'price': Mod.op('<', 0) } ---
     * @param operator SQL 或 JSON 查询操作符
     * @param value 比较右值，必须提供，可传 null
     * @returns 条件值。构建 SQL 时，操作符无效或缺少右值会记录构建错误
     */
    public static op(operator: lSql.TWhereOperator, value: unknown): lSql.IWhereValue {
        return lSql.op(operator, value);
    }

    /** --- 创建显式 SQL 表达式值，用于写入函数或 CASE 等原生表达式 --- */
    public static raw(sql: string, params: kebab.DbValue[] = []): lSql.IRawValue {
        return lSql.raw(sql, params);
    }

    /**
     * --- 添加一个序列（允许超过 65536 的占位符会被拆分多次执行） ---
     * @param db 数据库对象
     * @param cs 字段列表
     * @param vs 数据列表
     * @param opt 选项（opt.pre: MySQL 表前缀/PostgreSQL Schema 名）
     */
    public static async insert(
        db: lDb.Pool | lDb.Transaction,
        cs: string[] | Record<string, any>,
        vs?: any[] | any[][],
        opt: {
            'pre'?: string;
            'ctr'?: sCtr.Ctr;
            'index'?: string;
            'ignore'?: boolean;
        } = {}
    ): Promise<boolean | null | false> {
        if (opt.index && !isValidShardIndex(opt.index)) {
            return false;
        }
        const sq = lSql.get({
            'service': db.getService() ?? lDb.ESERVICE.PGSQL,
            'ctr': opt.ctr,
            'pre': opt.pre ?? this._$pre,
        });
        if (!vs) {
            // --- 单行 ---
            let row = cs;
            if (this._$vectors.length && row && typeof row === 'object' && !Array.isArray(row)) {
                let cloned: Record<string, any> | null = null;
                for (const field of this._$vectors) {
                    if (Object.hasOwn(row, field) && Array.isArray(row[field])) {
                        cloned ??= { ...row };
                        cloned[field] = lSql.vector(row[field]);
                    }
                }
                if (cloned) {
                    row = cloned;
                }
            }
            sq.insert(this._$table + (opt.index ? ('_' + opt.index) : ''), opt.ignore);
            sq.values(row);
            if (sq.getError()) {
                return false;
            }
            const r = await db.execute(sq.getSql(), sq.getData());
            if (r.packet === null) {
                lCore.log(opt.ctr ?? {}, '[MOD][insert] ' + (lText.stringifyJson(r.error?.message ?? '').slice(1, -1) + '-' + sq.format()).replaceAll('"', '""'), '-error');
                return false;
            }
            return r.packet.affected ? true : null;
        }
        // --- 可能是多行 ---
        if (!vs.length) {
            return true;
        }
        if (vs.some(item => !Array.isArray(item))) {
            vs = [vs];
        }
        if (this._$vectors.length && Array.isArray(cs)) {
            const vectorIdx: number[] = [];
            for (let i = 0; i < cs.length; ++i) {
                if (this._$vectors.includes(cs[i])) {
                    vectorIdx.push(i);
                }
            }
            if (vectorIdx.length) {
                vs = (vs as any[][]).map(row => {
                    let cloned: any[] | null = null;
                    for (const idx of vectorIdx) {
                        if (Array.isArray(row[idx])) {
                            cloned ??= [...row];
                            cloned[idx] = lSql.vector(row[idx]);
                        }
                    }
                    return cloned ?? row;
                });
            }
        }
        /** --- 每条数据的列数 --- */
        const len = vs[0].length;
        /** --- 每批次最多能容纳的行数 --- */
        const line = Math.floor(65535 / len);
        /** --- 总批次数量 --- */
        const batch = Math.ceil(vs.length / line);
        for (let i = 0; i < batch; ++i) {
            sq.insert(this._$table + (opt.index ? ('_' + opt.index) : ''), opt.ignore);
            sq.values(cs, vs.slice(i * line, (i + 1) * line));
            if (sq.getError()) {
                return false;
            }
            const r = await db.execute(sq.getSql(), sq.getData());
            if (r.packet === null) {
                lCore.log(opt.ctr ?? {}, '[MOD][insert] ' + (lText.stringifyJson(r.error?.message ?? '').slice(1, -1) + '-' + sq.format()).replaceAll('"', '""'), '-error');
                return false;
            }
            if (r.packet.affected) {
                continue;
            }
            return null;
        }
        return true;
    }

    /**
     * --- 获取添加一个序列的模拟 SQL ---
     * @param db 数据库对象
     * @param cs 字段列表
     * @param vs 数据列表
     * @param opt 选项（opt.pre: MySQL 表前缀/PostgreSQL Schema 名）
     */
    public static insertSql(
        db: lDb.Pool | lDb.Transaction,
        cs: string[] | Record<string, any>,
        vs?: any[] | any[][],
        opt: {
            'pre'?: string;
            'ctr'?: sCtr.Ctr;
            'index'?: string;
            'ignore'?: boolean;
        } = {}
    ): string {
        const sq = lSql.get({
            'service': db.getService() ?? lDb.ESERVICE.PGSQL,
            'ctr': opt.ctr,
            'pre': opt.pre ?? this._$pre,
        });
        if (opt.index && !isValidShardIndex(opt.index)) {
            sq.setError('Invalid SQL shard index');
            return '';
        }
        sq.insert(this._$table + (opt.index ? ('_' + opt.index) : ''), opt.ignore).values(cs, vs);
        return sq.format();
    }

    /**
     * --- 根据条件移除条目，禁止无 WHERE 条件的全表删除 ---
     * @param db 数据库对象
     * @param where 筛选条件
     * @param opt 选项（opt.pre: MySQL 表前缀/PostgreSQL Schema 名）
     * @returns 受影响行数，0 行返回 null，构建失败、缺少 WHERE 或执行错误返回 false
     */
    public static async removeByWhere(
        db: lDb.Pool | lDb.Transaction,
        where: string | kebab.Json,
        opt: {
            'pre'?: string;
            'ctr'?: sCtr.Ctr;
            'index'?: string | string[];
            'by'?: [string | string[], 'DESC' | 'ASC'];
            'limit'?: [number, number?];
        } = {}
    ): Promise<number | false | null> {
        const indexs = opt.index ? (typeof opt.index === 'string' ? [opt.index] : [...new Set(opt.index)]) : [''];
        if (opt.index && !indexs.every(isValidShardIndex)) {
            return false;
        }
        let ar = 0;
        for (const index of indexs) {
            const sq = lSql.get({
                'service': db.getService() ?? lDb.ESERVICE.PGSQL,
                'ctr': opt.ctr,
                'pre': opt.pre ?? this._$pre,
            });
            sq.delete(this._$table + (index ? ('_' + index) : '')).where(where);
            if (opt.by) {
                sq.by(opt.by[0], opt.by[1]);
            }
            if (opt.limit) {
                sq.limit(opt.limit[0], opt.limit[1]);
            }
            if (sq.getError()) {
                return false;
            }
            const r = await db.execute(sq.getSql(), sq.getData());
            if (r.packet === null) {
                lCore.log(opt.ctr ?? {}, '[MOD][removeByWhere] ' + (lText.stringifyJson(r.error?.message ?? '').slice(1, -1) + '-' + sq.format()).replaceAll('"', '""'), '-error');
                return false;
            }
            if (r.packet.affected) {
                ar += r.packet.affected;
            }
        }
        return ar ? ar : null;
    }

    /**
     * --- 根据条件移除条目（仅获取 SQL 对象） ---
     * @param db 数据库对象
     * @param where 筛选条件
     * @param opt 选项（opt.pre: MySQL 表前缀/PostgreSQL Schema 名）
     */
    public static removeByWhereSql(
        db: lDb.Pool | lDb.Transaction,
        where: string | kebab.Json,
        opt: {
            'pre'?: string;
            'ctr'?: sCtr.Ctr;
            'index'?: string;
            'by'?: [string | string[], 'DESC' | 'ASC'];
            'limit'?: [number, number?];
        } = {}
    ): lSql.Sql {
        const sq = lSql.get({
            'service': db.getService() ?? lDb.ESERVICE.PGSQL,
            'ctr': opt.ctr,
            'pre': opt.pre ?? this._$pre,
        });
        if (opt.index && !isValidShardIndex(opt.index)) {
            sq.setError('Invalid SQL shard index');
            return sq;
        }
        sq.delete(this._$table + (opt.index ? ('_' + opt.index) : '')).where(where);
        if (opt.by) {
            sq.by(opt.by[0], opt.by[1]);
        }
        if (opt.limit) {
            sq.limit(opt.limit[0], opt.limit[1]);
        }
        return sq;
    }

    /**
     * --- 根据条件更新数据，禁止无 WHERE 条件的全表更新 ---
     * @param db 数据库对象
     * @param data 要更新的数据
     * @param where 筛选条件
     * @param opt 选项（opt.pre: MySQL 表前缀/PostgreSQL Schema 名）
     * @returns 受影响行数，0 行返回 null，构建失败、缺少 WHERE 或执行错误返回 false
     */
    public static async updateByWhere(
        db: lDb.Pool | lDb.Transaction,
        data: kebab.Json,
        where: string | kebab.Json,
        opt: {
            'pre'?: string;
            'ctr'?: sCtr.Ctr;
            'index'?: string | string[];
            'by'?: [string | string[], 'DESC' | 'ASC'];
            'limit'?: [number, number?];
        } = {}
    ): Promise<number | false | null> {
        const indexs = opt.index ? (typeof opt.index === 'string' ? [opt.index] : [...new Set(opt.index)]) : [''];
        if (opt.index && !indexs.every(isValidShardIndex)) {
            return false;
        }
        let ar = 0;
        for (const index of indexs) {
            const sq = lSql.get({
                'service': db.getService() ?? lDb.ESERVICE.PGSQL,
                'ctr': opt.ctr,
                'pre': opt.pre ?? this._$pre,
            });
            sq.update(this._$table + (index ? ('_' + index) : ''), data).where(where);
            if (opt.by) {
                sq.by(opt.by[0], opt.by[1]);
            }
            if (opt.limit) {
                sq.limit(opt.limit[0], opt.limit[1]);
            }
            if (sq.getError()) {
                return false;
            }
            const r = await db.execute(sq.getSql(), sq.getData());
            if (r.packet === null) {
                lCore.log(opt.ctr ?? {}, '[MOD][updateByWhere] ' + (lText.stringifyJson(r.error?.message ?? '').slice(1, -1) + '-' + sq.format()).replaceAll('"', '""'), '-error');
                return false;
            }
            if (r.packet.affected) {
                ar += r.packet.affected;
            }
        }
        return ar ? ar : null;
    }

    /**
     * --- 根据条件更新数据（仅获取 SQL 对象） ---
     * @param db 数据库对象
     * @param data 要更新的数据
     * @param where 筛选条件
     * @param opt 选项（opt.pre: MySQL 表前缀/PostgreSQL Schema 名）
     */
    public static updateByWhereSql(
        db: lDb.Pool | lDb.Transaction,
        data: kebab.Json,
        where: string | kebab.Json,
        opt: {
            'pre'?: string;
            'ctr'?: sCtr.Ctr;
            'index'?: string;
            'by'?: [string | string[], 'DESC' | 'ASC'];
            'limit'?: [number, number?];
        } = {}
    ): lSql.Sql {
        const sq = lSql.get({
            'service': db.getService() ?? lDb.ESERVICE.PGSQL,
            'ctr': opt.ctr,
            'pre': opt.pre ?? this._$pre,
        });
        if (opt.index && !isValidShardIndex(opt.index)) {
            sq.setError('Invalid SQL shard index');
            return sq;
        }
        sq.update(this._$table + (opt.index ? ('_' + opt.index) : ''), data).where(where);
        if (opt.by) {
            sq.by(opt.by[0], opt.by[1]);
        }
        if (opt.limit) {
            sq.limit(opt.limit[0], opt.limit[1]);
        }
        return sq;
    }

    /**
     * --- 批量更新数据 ---
     * @param db 数据库对象；多批次需要整体原子性时应传入 Transaction
     * @param data 数据列表，每个元素必须包含 key 字段，其余字段为要更新的列；
     *             支持稀疏数据（不同元素可以拥有不同的列集合），内部会自动按列集合分组批量执行；
     *             相同 key 会按输入顺序合并，后出现的同名字段覆盖先出现的值
     * @param key 用于定位待更新记录的字段名，通常为主键或唯一键，至少必须建立索引；
     *            该参数是字段名而不是索引名，仅参与 ON / WHERE 条件匹配，不会被更新；
     *            data 中每个元素都必须包含此字段，否则该元素会被跳过
     * @param opt 选项（opt.pre: MySQL 表前缀/PostgreSQL Schema 名；opt.batchSize: 每批更新条数）
     */
    public static async updateList(
        db: lDb.Pool | lDb.Transaction,
        data: Array<Record<string, any>>,
        key: string,
        opt: {
            'ctr'?: sCtr.Ctr;
            'pre'?: string;
            'index'?: string;
            'batchSize'?: number;
        } = {}
    ): Promise<boolean | null> {
        if (!data.length) {
            return true;
        }

        // --- 先按 key 合并，避免 UPDATE JOIN / UPDATE FROM 一对多匹配时结果不确定 ---
        const items = new Map<unknown, Record<string, any>>();
        for (const item of data) {
            if (!Object.hasOwn(item, key) || item[key] === undefined || item[key] === null) {
                continue;
            }
            const current = items.get(item[key]);
            if (current) {
                Object.assign(current, item);
            }
            else {
                items.set(item[key], { ...item });
            }
        }

        // --- 按列集合分组（处理稀疏数据，保证每组内所有行的列完全一致）---
        const groups = new Map<string, Array<Record<string, any>>>();
        for (const item of items.values()) {
            const itemCols = Object.keys(item).filter(k => k !== key).sort();
            if (itemCols.length === 0) {
                continue;
            }
            const groupKey = itemCols.join('\0');
            if (!groups.has(groupKey)) {
                groups.set(groupKey, []);
            }
            groups.get(groupKey)!.push(item);
        }
        if (groups.size === 0) {
            return true;
        }

        // --- 按组计算分批大小并逐批执行 UPDATE ---
        if (opt.index && !isValidShardIndex(opt.index)) {
            return false;
        }
        const tableName = this._$table + (opt.index ? ('_' + opt.index) : '');
        for (const [, groupItems] of groups) {
            const cols = Object.keys(groupItems[0]).filter(k => k !== key).sort();
            const allCols = [key, ...cols];
            const service = db.getService() ?? lDb.ESERVICE.PGSQL;
            /** --- 每行占位符数量 = key + 所有列，分批避免超出数据库参数上限 --- */
            const maxBatchSize = Math.floor(65000 / allCols.length);
            // --- 控制单条 SQL 的解析、临时数据和持锁规模；PostgreSQL 不应默认吃满协议参数上限 ---
            const defaultBatchSize = service === lDb.ESERVICE.MYSQL ? 200 : 1_000;
            const customBatch = opt.batchSize;
            const wantedBatch = (customBatch !== undefined && Number.isSafeInteger(customBatch) && customBatch > 0)
                ? customBatch
                : defaultBatchSize;
            const batchSize = Math.max(1, Math.min(wantedBatch, maxBatchSize));
            for (let i = 0; i < groupItems.length; i += batchSize) {
                const batch = groupItems.slice(i, i + batchSize);
                const sq = lSql.get({
                    'service': service,
                    'ctr': opt.ctr,
                    'pre': opt.pre ?? this._$pre,
                });
                const rows: any[][] = batch.map(item => allCols.map(c => item[c] ?? null));
                sq.updateByValues(tableName, key, cols, rows);
                if (sq.getError()) {
                    return false;
                }
                const r = await db.execute(sq.getSql(), sq.getData());
                if (r.packet === null) {
                    lCore.log(opt.ctr ?? {}, '[MOD][updateList] ' + (lText.stringifyJson(r.error?.message ?? '').slice(1, -1) + ' - ' + sq.format()).replaceAll('"', '""'), '-error');
                    return false;
                }
            }
        }

        return true;
    }

    /**
     * --- select 自定字段 ---
     * @param db 数据库对象
     * @param c 字段字符串或字段数组
     * @param opt 选项（opt.pre: MySQL 表前缀/PostgreSQL Schema 名）
     */
    public static select<T extends Mod>(
        db: lDb.Pool | lDb.Transaction,
        c: string | Array<string | lSql.IRawValue>,
        opt: {
            'ctr'?: sCtr.Ctr;
            'pre'?: string;
            'index'?: string | string[]; 'alias'?: string;
            'contain'?: IModContain;
            'hint'?: string;
            'read'?: boolean;
        } = {}
    ): T {
        return new this({
            'db': db,
            'ctr': opt.ctr,
            'pre': opt.pre,
            'select': c,
            'index': opt.index,
            'alias': opt.alias,
            'contain': opt.contain,
            'hint': opt.hint,
            'read': opt.read,
        }) as T;
    }

    /**
     * --- 通过 where 条件获取模型 ---
     * @param db 数据库对象
     * @param s 筛选条件数组或字符串
     * @param opt 选项（opt.pre: MySQL 表前缀/PostgreSQL Schema 名）
     */
    public static where<T extends Mod>(
        db: lDb.Pool | lDb.Transaction,
        s: string | kebab.Json = '',
        opt: {
            'ctr'?: sCtr.Ctr;
            'pre'?: string; 'index'?: string | string[];
            'alias'?: string;
            'contain'?: IModContain;
            'hint'?: string;
            'read'?: boolean;
        } = {}
    ): T {
        return new this({
            'db': db,
            'ctr': opt.ctr,
            'pre': opt.pre,
            'where': s,
            'index': opt.index,
            'contain': opt.contain,
            'alias': opt.alias,
            'hint': opt.hint,
            'read': opt.read,
        }) as T;
    }

    /**
     * --- 获取创建对象，通常用于新建数据库条目 ---
     * @param db 数据库对象
     * @param opt 选项（opt.pre: MySQL 表前缀/PostgreSQL Schema 名）
     */
    public static getCreate<T extends Mod>(
        db: lDb.Pool | lDb.Transaction,
        opt: { 'ctr'?: sCtr.Ctr; 'pre'?: string; 'index'?: string; } = {}
    ): T {
        return new this({
            'db': db,
            'ctr': opt.ctr,
            'pre': opt.pre,
            'index': opt.index
        }) as T;
    }

    /**
     * --- 根据主键（或 key 字段）获取对象 ---
     * @param db 数据库对象
     * @param val 主键值
     * @param opt 选项（opt.pre: MySQL 表前缀/PostgreSQL Schema 名）
     */
    public static async find<T extends Mod>(
        db: lDb.Pool | lDb.Transaction,
        val: string | number | null,
        opt: {
            'ctr'?: sCtr.Ctr;
            'lock'?: boolean;
            'pre'?: string;
            'index'?: string | string[];
            /** --- 通过 key 字段获取，默认为 false，即从主键获取 --- */
            'key'?: boolean;
            'hint'?: string;
            /** --- 是否优先使用只读从库，默认 false（走主库）；加锁或事务内仍走主库 --- */
            'read'?: boolean;
        } = {}
    ): Promise<false | null | (T & Record<string, any>)> {
        if (opt.key && !this._$key) {
            lCore.debug('[MOD][find] key not found');
            return false;
        }
        return (new this({
            'db': db,
            'ctr': opt.ctr,
            'pre': opt.pre,
            'where': [{
                [opt.key ? this._$key : this._$primary]: val,
            }],
            'index': opt.index,
            'hint': opt.hint,
            'read': opt.read,
        }) as T & Record<string, any>).first(opt.lock);
    }

    /** --- 按条件读取一条原生记录，查询失败返回 false，未找到返回 null --- */
    public static async one(
        db: lDb.Pool | lDb.Transaction,
        s: string | kebab.Json,
        opt: IModOneOptions & { 'array': true; }
    ): Promise<false | null | TModRow>;
    /** --- 按条件读取一个模型实例，查询失败返回 false，未找到返回 null --- */
    public static async one<T extends Mod>(
        db: lDb.Pool | lDb.Transaction,
        s: string | kebab.Json,
        opt?: IModOneOptions & { 'array'?: false; }
    ): Promise<false | null | (T & TModRow)>;
    /** --- 按条件读取一条指定类型的原生记录，查询失败返回 false，未找到返回 null --- */
    public static async one<TRow extends object>(
        db: lDb.Pool | lDb.Transaction,
        s: string | kebab.Json,
        opt: IModOneOptions & { 'array': true; }
    ): Promise<false | null | TRow>;
    public static async one(
        db: lDb.Pool | lDb.Transaction,
        s: string | kebab.Json,
        opt: IModOneOptions & { 'array'?: boolean; } = {}
    ): Promise<false | null | Mod | TModRow> {
        if (!opt.index) {
            // --- 无 index ---
            const o = new this({
                'select': opt.select,
                'db': db,
                'ctr': opt.ctr,
                'pre': opt.pre,
                'where': s,
                'hint': opt.hint,
                'read': opt.read,
            });
            if (opt.by) {
                o.by(opt.by[0], opt.by[1]);
            }
            return opt.array ? o.firstArray(opt.lock) : o.first(opt.lock);
        }
        const indexs = (typeof opt.index === 'string') ? [opt.index] : [...new Set(opt.index)];
        for (const item of indexs) {
            const row = new this({
                'select': opt.select,
                'db': db,
                'ctr': opt.ctr,
                'pre': opt.pre,
                'where': s,
                'index': item,
                'hint': opt.hint,
                'read': opt.read,
            });
            if (opt.by) {
                row.by(opt.by[0], opt.by[1]);
            }
            const rowr = await (opt.array ? row.firstArray(opt.lock) : row.first(opt.lock));
            if (rowr) {
                return rowr;
            }
            if (rowr === false) {
                return false;
            }
            // --- 如果是 null 再去下个 index 找一下 ---
        }
        return null;
    }

    /**
     * --- 通过 where 条件筛选单条数据返回原生对象 ---
     * @param db 数据库对象
     * @param s 筛选条件数组或字符串
     * @param opt 查询和加锁选项
     * @returns 原生对象，查询失败返回 false，未找到返回 null
     */
    public static async oneArray(
        db: lDb.Pool | lDb.Transaction,
        s: string | kebab.Json,
        opt?: Omit<IModOneOptions, 'by'>
    ): Promise<false | null | TModRow>;
    /** --- 按条件读取一条指定类型的原生记录，查询失败返回 false，未找到返回 null --- */
    public static async oneArray<TRow extends object>(
        db: lDb.Pool | lDb.Transaction,
        s: string | kebab.Json,
        opt?: Omit<IModOneOptions, 'by'>
    ): Promise<false | null | TRow>;
    public static async oneArray(
        db: lDb.Pool | lDb.Transaction,
        s: string | kebab.Json,
        opt: Omit<IModOneOptions, 'by'> = {}
    ): Promise<false | null | TModRow> {
        return this.one(db, s, { ...opt, 'array': true } as IModOneOptions);
    }

    /**
     * --- 根据 where 条件获取主键值列表 ---
     * @param db 数据库对象
     * @param where where 条件
     * @param opt 选项（opt.pre: MySQL 表前缀/PostgreSQL Schema 名）
     */
    public static async primarys(
        db: lDb.Pool | lDb.Transaction,
        where: string | kebab.Json = '',
        opt: { 'ctr'?: sCtr.Ctr; 'pre'?: string; 'index'?: string; 'read'?: boolean; } = {}
    ): Promise<any[] | false> {
        if (opt.index && !isValidShardIndex(opt.index)) {
            return false;
        }
        const sq = lSql.get({
            'service': db.getService() ?? lDb.ESERVICE.PGSQL,
            'ctr': opt.ctr,
            'pre': opt.pre ?? this._$pre,
        });
        sq.select(this._$primary, this._$table + (opt.index ? ('_' + opt.index) : '')).where(where);
        if (sq.getError()) {
            return false;
        }
        const r = await db.query(sq.getSql(), sq.getData(), { 'read': opt.read });
        if (r.rows === null) {
            lCore.log(opt.ctr ?? {}, '[MOD][PRIMARYS] ' + (lText.stringifyJson(r.error?.message ?? '').slice(1, -1) + ' - ' + sq.format()).replaceAll('"', '""'), '-error');
            return false;
        }
        const primarys: any[] = [];
        for (const row of r.rows) {
            primarys.push(row[this._$primary]);
        }
        return primarys;
    }

    /**
     * --- 将模型字典转换为普通对象字典，沿用原有键 ---
     * @param obj 要转换的模型字典
     * @returns 转换后的普通对象字典
     */
    public static toArrayByRecord<T extends Mod>(
        obj: Record<string, T>
    ): Record<string, TModRow>;
    /** --- 将模型字典转换为指定行类型的普通对象字典 --- */
    public static toArrayByRecord<TRow extends object>(
        obj: Record<string, Mod>
    ): Record<string, TRow>;
    public static toArrayByRecord(obj: Record<string, Mod>): Record<string, TModRow> {
        const rtn: Record<string, TModRow> = {};
        for (const key in obj) {
            rtn[key] = obj[key].toArray();
        }
        return rtn;
    }

    // --- 动态方法 ---

    /**
     * --- 捕获当前实体已加载或已落库的主键和分区字段快照 ---
     * @returns void
     */
    private _captureIdentity(): void {
        const cstr = this.constructor as typeof Mod;
        const fields = new Set([cstr._$primary, ...cstr._$partition]);
        for (const field of fields) {
            if (Object.hasOwn(this._data, field)) {
                this._identity[field] = this._data[field];
            }
        }
    }

    /**
     * --- 构造包含主键和分区字段的 WHERE 条件，仅使用已加载或已落库时捕获的原始快照 ---
     * @returns 主键及分区字段条件，未加载身份或缺少字段时返回 false
     */
    private _getIdentityWhere(): Record<string, unknown> | false {
        const cstr = this.constructor as typeof Mod;
        if (!cstr._$partition.length) {
            const val = Object.hasOwn(this._identity, cstr._$primary)
                ? this._identity[cstr._$primary]
                : undefined;
            return val ? { [cstr._$primary]: val } : false;
        }
        const where: Record<string, unknown> = {};
        for (const field of new Set([cstr._$primary, ...cstr._$partition])) {
            if (!Object.hasOwn(this._identity, field)) {
                return false;
            }
            const value = this._identity[field];
            if (value === undefined || (field === cstr._$primary && value === null)) {
                return false;
            }
            where[field] = value;
        }
        return where;
    }

    /**
     * --- 设置单个模型属性，并记录是否需要在数据库边界序列化 ---
     * @param key 字段名
     * @param value 字段值
     */
    private _setProperty(key: string, value: any): void {
        // --- 禁止写入 Mod 内部状态、原型键或基类成员，防止绕过行身份锁定与原型污染 ---
        if (modInternalKeys?.has(key) || PROTOTYPE_KEYS.has(key) || (key in Mod.prototype)) {
            return;
        }
        const cstr = this.constructor as typeof Mod;
        const isJson = lSqlValue.isJson(value);
        const isVector = lSqlValue.isVector(value) ||
            (Array.isArray(value) && cstr._$vectors.includes(key));
        const rawValue = isJson ? lSqlValue.unwrapJson(value) :
            (lSqlValue.isVector(value) ? lSqlValue.unwrapVector(value) : value);
        this._updates[key] = true;
        if (isJson) {
            this._jsonUpdates[key] = true;
        }
        else {
            delete this._jsonUpdates[key];
        }
        if (isVector) {
            this._vectorUpdates[key] = true;
        }
        else {
            delete this._vectorUpdates[key];
        }
        this._data[key] = rawValue;
        (this as kebab.Json)[key] = rawValue;
    }

    public set<T extends this, TK extends keyof T>(n: Record<TK, T[TK] | lSql.IRawValue | undefined>): void;
    public set<T extends this, TK extends keyof T>(n: TK, v: T[TK] | lSql.IRawValue): void;
    /**
     * --- 设置一个/多个属性，值为 undefined 则不会被更新 ---
     * @param n 字符串或键/值
     * @param v 可能是数字
     */
    public set<T extends this, TK extends keyof T>(
        n: TK | Record<TK, T[TK] | lSql.IRawValue | undefined>,
        v?: T[TK] | lSql.IRawValue
    ): void {
        if (typeof n === 'object') {
            // --- { x: y } ---
            for (const [k, v] of Object.entries(n)) {
                if (v === undefined) {
                    continue;
                }
                // --- 强制更新，因为有的可能就是要强制更新既然设置了 ---
                this._setProperty(k, v);
            }
        }
        else {
            // --- x, y ---
            if (v === undefined) {
                return;
            }
            if (typeof n !== 'string') {
                return;
            }
            this._setProperty(n, v);
        }
    }

    /**
     * --- 获取一个已加载的字段值 ---
     * @param n 字段名
     * @returns 字段值，未加载时返回 undefined
     */
    public get(n: string): kebab.Json;
    /** --- 按指定类型获取一个已加载的字段值，未加载时返回 undefined --- */
    public get<T>(n: string): T | undefined;
    public get(n: string): kebab.Json {
        return this._data[n];
    }

    /**
     * --- 收集待写字段，保留模型内的原始 JSON 值 ---
     * @returns 独立的 SQL 数据对象
     */
    private _getUpdates(): Record<string, kebab.DbValue> {
        const updates: Record<string, kebab.DbValue> = {};
        for (const field in this._updates) {
            if (this._jsonUpdates[field]) {
                updates[field] = lSql.json(this._data[field]);
            }
            else if (this._vectorUpdates[field]) {
                updates[field] = lSql.vector(this._data[field]);
            }
            else {
                updates[field] = this._data[field];
            }
        }
        return updates;
    }

    /**
     * --- 创建数据，自动 key 最多尝试 3 次；PGSQL 仅忽略指定字段的唯一冲突 ---
     * @return true-成功,false-错误或重试耗尽,null-其他唯一冲突；PGSQL 的 SQL 错误需要回滚事务
     */
    public async create(): Promise<boolean | null> {
        if (this._indexError) {
            return false;
        }
        const cstr = this.constructor as any;
        const updates = this._getUpdates();

        const service = this._db.getService();
        const keyIndex = cstr._$index as string | string[];
        let r: lDb.IPacket | null = null;
        if ((cstr._$key !== '') && (updates[cstr._$key] === undefined)) {
            const keyFields = Array.isArray(keyIndex) ? keyIndex : [keyIndex || cstr._$key as string];
            if (service === lDb.ESERVICE.PGSQL && !keyFields.includes(cstr._$key as string)) {
                lCore.log(this._ctr ?? {}, `[MOD][create0][${cstr._$table}] PGSQL _$index must include _$key (${cstr._$key as string})`, '-error');
                return false;
            }
            if (service === lDb.ESERVICE.MYSQL && Array.isArray(keyIndex)) {
                lCore.log(this._ctr ?? {}, `[MOD][create0][${cstr._$table}] MySQL _$index does not support array`, '-error');
                return false;
            }
            let count: number = 0;
            while (true) {
                if (count === 3) {
                    lCore.log(this._ctr ?? {}, `[MOD][create0][${cstr._$table}] auto key retry exhausted (${count}) - ${this._sql.format()}`, '-error');
                    return false;
                }
                updates[cstr._$key] = this._keyGenerator();
                this._data[cstr._$key] = updates[cstr._$key];
                (this as kebab.Json)[cstr._$key] = updates[cstr._$key];
                this._sql.insert((cstr._$table as string) + (this._index ? ('_' + this._index[0]) : ''));
                this._sql.values(updates);
                if (service === lDb.ESERVICE.PGSQL) {
                    this._sql.append(' ON CONFLICT (' + keyFields.map(field => this._sql.field(field)).join(', ') + ') DO NOTHING');
                }
                if (this._sql.getError()) {
                    return false;
                }
                r = await this._db.execute(this._sql.getSql(), this._sql.getData());
                ++count;
                if (!r.error) {
                    // --- PG 的自动 key 冲突不报错，未插入时换一个候选值 ---
                    if (service === lDb.ESERVICE.PGSQL && r.packet?.affected === 0) {
                        continue;
                    }
                    break;
                }
                if (r.error.errno === 1062) {
                    if (service === lDb.ESERVICE.MYSQL) {
                        if (!keyIndex) {
                            continue;
                        }
                        const match = /for key '([\w.]+)'/.exec(r.error.message);
                        if (typeof keyIndex === 'string' && match?.[1].includes(keyIndex)) {
                            continue;
                        }
                    }
                    // --- PG 的目标冲突已经被 SQL 处理，剩下的是其他唯一约束冲突 ---
                    return null;
                }
                // --- 未处理的错误 ---
                lCore.log(this._ctr ?? {}, '[MOD][create0][' + cstr._$table + '] ' + (lText.stringifyJson(r.error?.message ?? '').slice(1, -1) + ' - ' + this._sql.format()).replaceAll('"', '""'), '-error');
                if (lCore.globalConfig.debug) {
                    lCore.debug('[MOD][create0][' + cstr._$table + ']', service !== null ? lDb.ESERVICE[service] : 'NONE', r);
                    lCore.debug(this._sql.format());
                }
                return false;
            }
        }
        else {
            this._sql.insert((cstr._$table as string) + (this._index ? ('_' + this._index[0]) : ''));
            this._sql.values(updates);
            if (this._sql.getError()) {
                return false;
            }
            r = await this._db.execute(this._sql.getSql(), this._sql.getData());
            if (r.error) {
                if (r.error.errno !== 1062) {
                    lCore.log(this._ctr ?? {}, '[MOD][create1][' + cstr._$table + '] ' + (lText.stringifyJson(r.error?.message ?? '').slice(1, -1) + ' - ' + this._sql.format()).replaceAll('"', '""'), '-error');
                    if (lCore.globalConfig.debug) {
                        lCore.debug('[MOD][create1][' + cstr._$table + ']', r);
                        lCore.debug(this._sql.format());
                    }
                    return false;
                }
                return null;
            }
        }
        if (r.packet?.affected) {
            this._updates = {};
            this._jsonUpdates = {};
            this._vectorUpdates = {};
            // --- 非自增主键（如 UUID）时 insertId 为 0，保留调用方已设置的主键值 ---
            if (r.packet.insert || this._data[cstr._$primary] === undefined || this._data[cstr._$primary] === null) {
                this._data[cstr._$primary] = r.packet.insert;
            }
            (this as kebab.Json)[cstr._$primary] = this._data[cstr._$primary];
            this._captureIdentity();
            return true;
        }
        else {
            lCore.log(this._ctr ?? {}, `[MOD][create][${cstr._$table}] no rows affected (packet: ${lText.stringifyJson(r.packet)}) - ${this._sql.format()}`, '-error');
            return false;
        }
    }

    /**
     * --- 插入数据，如果业务唯一键已存在则更新，保留已有主键和自动 key ---
     * --- PGSQL 为原子 UPSERT，自动 key 只生成一次，SQL 错误需回滚事务 ---
     * --- MySQL 分步执行；自动 key 有多个唯一索引时须配置 _$index，整笔原子性由调用方事务保证 ---
     * @param conflict 已通过 set 赋非 NULL 值的业务唯一字段，不得包含 _$key 或 _$primary；PGSQL 不支持部分或表达式索引
     * @returns 是否成功；至少需要一个可更新字段，失败保留待写数据
     */
    public async upsert(conflict: string | string[]): Promise<boolean> {
        // --- 校验冲突键并分离 WHERE 条件与待更新字段 ---
        const cstr = this.constructor as typeof Mod;
        const conflicts = typeof conflict === 'string' ? [conflict] : conflict;
        const inserts = this._getUpdates();
        const updates = { ...inserts };
        const where: Record<string, kebab.DbValue> = {};
        if (!conflicts.length) {
            lCore.log(this._ctr ?? {}, `[MOD][upsert][${cstr._$table}] invalid conflict fields`, '-error');
            return false;
        }
        for (const field of conflicts) {
            if (!field || field === cstr._$key || field === cstr._$primary ||
                !this._updates[field] || inserts[field] === null) {
                lCore.log(this._ctr ?? {}, `[MOD][upsert][${cstr._$table}] invalid conflict field: ${field}`, '-error');
                return false;
            }
            where[field] = inserts[field];
            delete updates[field];
        }
        delete updates[cstr._$primary];
        delete updates[cstr._$key];
        if (!Object.keys(updates).length) {
            lCore.log(this._ctr ?? {}, `[MOD][upsert][${cstr._$table}] no updatable fields`, '-error');
            return false;
        }

        // --- 按数据库类型执行插入/锁定（MySQL 分步，PGSQL 原子 UPSERT） ---
        const mysql = this._db.getService() === lDb.ESERVICE.MYSQL;
        const table = cstr._$table + (this._index ? `_${this._index[0]}` : '');
        const identity = [...new Set([cstr._$primary, cstr._$key, ...cstr._$partition].filter(field => field))];
        if (mysql) {
            const created = await this.create();
            if (created !== null) {
                return created;
            }
            // --- 按业务键读取最新目标，事务内锁住该行直到更新完成 ---
            this._sql.select(identity, table).where(where).limit(1).lock();
        }
        else {
            if (cstr._$key && inserts[cstr._$key] === undefined) {
                inserts[cstr._$key] = this._keyGenerator();
            }
            this._sql.insert(table).values(inserts).upsert(updates, conflicts);
            this._sql.append(` RETURNING ${identity.map(field => this._sql.field(field)).join(', ')}`);
        }

        // --- 读取目标身份并在 MySQL 下补做更新 ---
        if (this._sql.getError()) {
            return false;
        }
        const result = await this._db.query(this._sql.getSql(), this._sql.getData());
        if (result.error) {
            lCore.log(this._ctr ?? {}, `[MOD][upsert][${cstr._$table}] database error (${result.error.errno}): ${result.error.message}`, '-error');
            return false;
        }
        const row = result.rows?.[0];
        if (!row) {
            lCore.log(this._ctr ?? {}, `[MOD][upsert][${cstr._$table}] no row returned`, '-error');
            return false;
        }
        if (mysql) {
            // --- 同时匹配身份字段和业务键，目标变化时不回填旧身份 ---
            this._sql.update(table, updates).where({ ...where, ...row });
            if (this._sql.getError()) {
                return false;
            }
            const saved = await this._db.execute(this._sql.getSql(), this._sql.getData());
            if (saved.error) {
                lCore.log(this._ctr ?? {}, `[MOD][upsert][${cstr._$table}] database error (${saved.error.errno}): ${saved.error.message}`, '-error');
                return false;
            }
            if (!saved.packet?.affected) {
                lCore.log(this._ctr ?? {}, `[MOD][upsert][${cstr._$table}] no rows affected`, '-error');
                return false;
            }
        }

        // --- 回填主键/自动键并清空待写脏字段 ---
        for (const field of identity) {
            this._setProperty(field, row[field]);
        }
        this._updates = {};
        this._jsonUpdates = {};
        this._vectorUpdates = {};
        this._captureIdentity();
        return true;
    }

    /**
     * --- 刷新当前模型获取最新数据 ---
     * @param lock 是否加锁
     * @returns true 成功，null 记录不存在，false 缺少定位字段或查询失败
     */
    public async refresh(lock: boolean = false): Promise<boolean | null> {
        if (this._indexError) {
            return false;
        }
        const cstr = this.constructor as typeof Mod;
        const where = this._getIdentityWhere();
        if (where === false) {
            lCore.log(this._ctr ?? {}, '[MOD][refresh] primary or partition field not loaded', '-error');
            return false;
        }
        this._sql.select('*', cstr._$table + (this._index ? ('_' + this._index[0]) : '')).where(where);
        if (lock) {
            this._sql.lock();
        }
        const r = await this._db.query(this._sql.getSql(), this._sql.getData());
        if (r.rows === null) {
            lCore.log(this._ctr ?? {}, '[MOD][refresh] ' + (lText.stringifyJson(r.error?.message ?? '').slice(1, -1) + ' - ' + this._sql.format()).replace(/"/g, '""'), '-error');
            return false;
        }
        if (r.rows.length === 0) {
            return null;
        }
        cstr._parseRowVectors(r.rows[0]);
        for (const k in r.rows[0]) {
            const v = r.rows[0][k];
            this._data[k] = v;
            (this as kebab.Json)[k] = v;
        }
        this._captureIdentity();
        return true;
    }

    /**
     * --- 更新 set 的数据到数据库，有未保存数据时才保存 ---
     * @param where 显式非空筛选条件；省略时使用主键和分区字段值
     * @returns 是否成功，缺少默认定位字段或写入失败返回 false 并保留待写数据
     */
    public async save(where?: any): Promise<boolean> {
        if (this._indexError) {
            return false;
        }
        if (Object.keys(this._updates).length === 0) {
            return true;
        }
        const cstr = this.constructor as typeof Mod;
        const filter = where ?? this._getIdentityWhere();
        if (filter === false) {
            lCore.log(this._ctr ?? {}, '[MOD][save] primary or partition field not loaded', '-error');
            return false;
        }
        const updates = this._getUpdates();
        this._sql.update(cstr._$table + (this._index ? ('_' + this._index[0]) : ''), [updates]);
        const updateSql = this._sql.getSql();
        this._sql.where(filter);
        if (this._sql.getError()) {
            return false;
        }
        if (this._sql.getSql() === updateSql) {
            lCore.log(this._ctr ?? {}, `[MOD][save][${cstr._$table}] empty where condition`, '-error');
            return false;
        }
        const r = await this._db.execute(this._sql.getSql(), this._sql.getData());
        if (r.packet === null) {
            lCore.log(this._ctr ?? {}, '[MOD][save] ' + (lText.stringifyJson(r.error?.message ?? '').slice(1, -1) + ' - ' + this._sql.format()).replaceAll('"', '""'), '-error');
            return false;
        }
        if (r.packet.affected) {
            this._updates = {};
            this._jsonUpdates = {};
            this._vectorUpdates = {};
            this._captureIdentity();
            return true;
        }
        else {
            return false;
        }
    }

    /**
     * --- 按主键和分区字段删除当前记录 ---
     * @returns 是否成功，缺少定位字段、记录不存在或删除失败返回 false
     */
    public async remove(): Promise<boolean> {
        if (this._indexError) {
            return false;
        }
        const cstr = this.constructor as typeof Mod;
        const where = this._getIdentityWhere();
        if (where === false) {
            lCore.log(this._ctr ?? {}, '[MOD][remove] primary or partition field not loaded', '-error');
            return false;
        }
        this._sql.delete(cstr._$table + (this._index ? ('_' + this._index[0]) : '')).where(where);
        const r = await this._db.execute(this._sql.getSql(), this._sql.getData());
        if (r.packet === null) {
            lCore.log(this._ctr ?? {}, '[MOD][remove] ' + (lText.stringifyJson(r.error?.message ?? '').slice(1, -1) + ' - ' + this._sql.format()).replaceAll('"', '""'), '-error');
            return false;
        }
        if (r.packet.affected) {
            return true;
        }
        else {
            return false;
        }
    }

    /**
     * --- 设置当前查询是否优先使用只读从库（加锁查询或事务内仍走主库） ---
     * @param enable 是否使用只读从库，默认 true
     */
    public read(enable: boolean = true): this {
        this._read = enable;
        return this;
    }

    /** --- 获取第一条原生记录，查询失败返回 false，未找到返回 null --- */
    public async first(
        lock: boolean,
        array: true
    ): Promise<false | null | TModRow>;
    /** --- 获取第一个模型实例，查询失败返回 false，未找到返回 null --- */
    public async first(
        lock?: boolean,
        array?: false
    ): Promise<false | null | (this & TModRow)>;
    /**
     * --- 获取指定类型的第一条原生记录 ---
     * @param lock 是否加锁
     * @param array 传入 true 返回原生记录
     * @returns 原生记录，查询失败返回 false，未找到返回 null
     */
    public async first<TRow extends object>(lock: boolean, array: true): Promise<false | null | TRow>;
    /**
     * --- 获取第一个模型实例，并为查询附加的字段指定类型 ---
     * @param lock 是否加锁
     * @param array 省略或传入 false 返回模型实例
     * @returns 模型实例，查询失败返回 false，未找到返回 null
     */
    public async first<TExtra extends object>(lock?: boolean, array?: false): Promise<false | null | (this & TExtra)>;
    public async first(
        lock: boolean = false,
        array: boolean = false
    ): Promise<false | null | this | TModRow> {
        if (this._sql.getError()) {
            return false;
        }
        this._sql.limit(1);
        if (lock) {
            this._sql.lock();
        }
        const r = await this._db.query(this._sql.getSql(), this._sql.getData(), { 'read': !lock && this._read });
        if (r.rows === null) {
            lCore.log(this._ctr ?? {}, '[MOD][first] ' + (lText.stringifyJson(r.error?.message ?? '').slice(1, -1) + ' - ' + this._sql.format()).replaceAll('"', '""'), '-error');
            return false;
        }
        if (r.rows.length === 0) {
            return null;
        }
        const cstr = this.constructor as typeof Mod;
        cstr._parseRowVectors(r.rows[0]);
        if (array) {
            return r.rows[0];
        }
        for (const k in r.rows[0]) {
            const v = r.rows[0][k];
            this._data[k] = v;
            (this as unknown as Record<string, any>)[k] = v;
        }
        this._captureIdentity();
        // --- 返回实体后清除只读查询标记，避免后续实例操作沿用 ---
        this._read = false;
        return this;
    }

    /**
     * --- 获取数据库第一个原生对象 ---
     * @param lock 是否加锁
     * @returns 原生对象，查询失败返回 false，未找到返回 null
     */
    public async firstArray(lock?: boolean): Promise<false | null | TModRow>;
    /** --- 获取指定类型的第一条原生记录，查询失败返回 false，未找到返回 null --- */
    public async firstArray<TRow extends object>(lock?: boolean): Promise<false | null | TRow>;
    public async firstArray(lock: boolean = false): Promise<false | null | TModRow> {
        return this.first(lock, true);
    }

    /**
     * --- 联合查询表数据 ---
     * @param f 要联合查询的表列表、单个表、sql 对象
     * @param type 类型
     */
    public union(f: lSql.Sql | string | IModUnionItem | string[] | IModUnionItem[], type: string = ''): this {
        if (f instanceof lSql.Sql) {
            this._sql.union(f, type);
            return this;
        }
        if (typeof f === 'string') {
            f = {
                'field': f
            };
        }
        if (!Array.isArray(f)) {
            f = [f];
        }
        for (let item of f) {
            if (typeof item === 'string') {
                item = {
                    'field': item
                };
            }
            this._sql.union(this._sql.copy(item.field, {
                'where': item.where
            }), type);
        }
        return this;
    }

    /**
     * --- 所有联合查询表数据 ---
     * @param f 要联合查询的表列表、单个表、sql 对象
     */
    public unionAll(f: lSql.Sql | string | IModUnionItem | string[] | IModUnionItem[]): this {
        if (f instanceof lSql.Sql) {
            this._sql.unionAll(f);
            return this;
        }
        if (typeof f === 'string') {
            f = {
                'field': f
            };
        }
        if (!Array.isArray(f)) {
            f = [f];
        }
        for (let item of f) {
            if (typeof item === 'string') {
                item = {
                    'field': item
                };
            }
            this._sql.unionAll(this._sql.copy(item.field, {
                'where': item.where
            }));
        }
        return this;
    }

    /** --- 查询模型列表，查询失败返回 false --- */
    public async all(): Promise<false | Rows<this & TModRow>>;
    /**
     * --- 查询模型字典，查询失败返回 false ---
     * @param key 用作字典键的结果字段
     */
    public async all(key: string): Promise<false | Record<string, this & TModRow>>;
    /** --- 查询模型列表，并为查询附加的字段指定类型，查询失败返回 false --- */
    public async all<TExtra extends object>(): Promise<false | Rows<this & TExtra>>;
    /**
     * --- 查询模型字典，并为查询附加的字段指定类型，查询失败返回 false ---
     * @param key 用作字典键的结果字段
     */
    public async all<TExtra extends object>(key: string): Promise<false | Record<string, this & TExtra>>;
    public async all(key?: string): Promise<false | Rows<this> | Record<string, this>> {
        this._total.length = 0;
        if (this._sql.getError()) {
            return false;
        }
        if (this._index && this._index.length > 1) {
            // --- 多表 ---
            let sql = this._sql.getSql();
            /** --- 返回的最终 list --- */
            const list: Record<string, this> | this[] = key ? {} : [];
            /** --- 用户传输的起始值 --- */
            const limit = [this._limit[0] ?? 0, this._limit[1] ?? 200];
            /** --- 已过的 offset，-1 代表不再计算 offset 了 --- */
            let offset = 0;
            /** --- 剩余条数 --- */
            let remain = limit[1];
            for (let i = 0; i < this._index.length; ++i) {
                // --- 先计算 total ---
                if (i > 0) {
                    const shard = this._index[i];
                    if (!isValidShardIndex(shard)) {
                        return false;
                    }
                    sql = sql.replace(/(FROM [a-zA-Z0-9`"_.]+?_)[\w]+/, (_match, prefix: string) => prefix + shard);
                }
                const tsql = this._formatTotal(sql);
                const tr = await this._db.query(tsql, this._sql.getData(), { 'read': this._read });
                if (tr.rows === null) {
                    return false;
                }
                let count = 0;
                for (const item of tr.rows) {
                    count += Number(item.count);
                }
                this._total.push(count);
                if (remain === 0) {
                    // --- 下一个表需要接着执行 total 计算，所以不能 break ---
                    continue;
                }
                // --- 开始查数据 ---
                /** --- 差值 --- */
                let cz = 0;
                if (offset > -1) {
                    cz = limit[0] - offset;
                    if (cz >= count) {
                        offset += count;
                        continue;
                    }
                    offset = -1;
                }
                const lsql = sql.replace(/ LIMIT [0-9 ,]+(OFFSET [0-9]+)?/g, ` LIMIT ${remain} OFFSET ${cz}`);
                const r = await this._db.query(lsql, this._sql.getData(), { 'read': this._read });
                if (r.rows === null) {
                    lCore.log(this._ctr ?? {}, '[MOD][all] ' + (lText.stringifyJson(r.error?.message ?? '').slice(1, -1) + ' - ' + this._sql.format()).replaceAll('"', '""'), '-error');
                    return false;
                }
                if (key) {
                    for (const row of r.rows) {
                        const obj = new (this.constructor as new (
                            o: Record<string, kebab.Json>
                        ) => this)({
                            'db': this._db,
                            'ctr': this._ctr,
                            'pre': this._sql.getPre(),
                            'row': row,
                            'index': this._index[i],
                        });
                        (list as Record<string, this>)[row[key]] = obj;
                        --remain;
                    }
                    continue;
                }
                for (const row of r.rows) {
                    const obj = new (this.constructor as new (
                        o: Record<string, kebab.Json>
                    ) => this)({
                        'db': this._db,
                        'ctr': this._ctr,
                        'pre': this._sql.getPre(),
                        'row': row,
                        'index': this._index[i],
                    });
                    (list as this[]).push(obj);
                    --remain;
                }
                continue;
            }
            return Array.isArray(list) ? new Rows<this>(list) : list;
        }
        // --- 单表 ---
        /** --- 要追加的 values --- */
        const contain = this._contain ? lCore.clone(this._contain.list) : null;
        const r = await this._db.query(this._sql.getSql(), this._sql.getData(), { 'read': this._read });
        if (r.rows === null) {
            lCore.log(this._ctr ?? {}, '[MOD][all] ' + (lText.stringifyJson(r.error?.message ?? '').slice(1, -1) + ' - ' + this._sql.format()).replaceAll('"', '""'), '-error');
            return false;
        }
        const cstr = this.constructor as typeof Mod;
        // --- 检查没被查到的必包含项 ---
        const containKeyStr = this._contain ? (this._contain.key.includes('.') ? this._contain.key.split('.').pop()! : this._contain.key) : '';
        for (const row of r.rows) {
            cstr._parseRowVectors(row);
            if (this._contain && contain) {
                const io = contain.indexOf(row[containKeyStr]);
                if (io !== -1) {
                    contain.splice(io, 1);
                }
            }
        }
        let cr: lDb.IData | null = null;
        if (this._contain && contain?.length) {
            cr = await this._queryContain(contain);
        }
        if (key) {
            const list: Record<string, this> = {};
            for (const row of r.rows) {
                const obj = new (this.constructor as new (
                    o: Record<string, kebab.Json>
                ) => this)({
                    'db': this._db,
                    'ctr': this._ctr,
                    'pre': this._sql.getPre(),
                    'row': row,
                    'index': this._index,
                });
                list[row[key]] = obj;
            }
            // --- 有没有必须包含的项 ---
            if (cr?.rows) {
                for (const crow of cr.rows) {
                    const obj = new (this.constructor as new (
                        o: Record<string, kebab.Json>
                    ) => this)({
                        'db': this._db,
                        'ctr': this._ctr,
                        'pre': this._sql.getPre(),
                        'row': crow,
                        'index': this._index,
                    });
                    list[crow[key]] = obj;
                }
            }
            return list;
        }
        const list: this[] = [];
        for (const row of r.rows) {
            const obj = new (this.constructor as new (
                o: Record<string, kebab.Json>
            ) => this)({
                'db': this._db,
                'ctr': this._ctr,
                'pre': this._sql.getPre(),
                'row': row,
                'index': this._index
            });
            list.push(obj);
        }
        // --- 有没有必须包含的项 ---
        if (cr?.rows) {
            for (const crow of cr.rows) {
                const obj = new (this.constructor as new (
                    o: Record<string, kebab.Json>
                ) => this)({
                    'db': this._db,
                    'ctr': this._ctr,
                    'pre': this._sql.getPre(),
                    'row': crow,
                    'index': this._index
                });
                list.push(obj);
            }
        }
        return new Rows<this>(list);
    }

    /** --- 查询原生行列表，查询失败返回 false --- */
    public async allArray(): Promise<false | TModRow[]>;
    /**
     * --- 查询原生行字典，查询失败返回 false ---
     * @param key 用作字典键的结果字段
     */
    public async allArray(key: string): Promise<false | Record<string, TModRow>>;
    /** --- 查询指定行类型的原生行列表，查询失败返回 false --- */
    public async allArray<TRow extends object>(): Promise<false | TRow[]>;
    /**
     * --- 查询指定行类型的原生行字典，查询失败返回 false ---
     * @param key 用作字典键的结果字段
     */
    public async allArray<TRow extends object>(key: string): Promise<false | Record<string, TRow>>;
    public async allArray(key?: string): Promise<
        false |
        TModRow[] |
        Record<string, TModRow>
    > {
        this._total.length = 0;
        if (this._sql.getError()) {
            return false;
        }
        if (this._index && this._index.length > 1) {
            // --- 多表 ---
            let sql = this._sql.getSql();
            /** --- 返回的最终 list --- */
            const list: Record<string, Record<string, any>> | any[] = key ? {} : [];
            /** --- 用户传输的起始值 --- */
            const limit = [this._limit[0] ?? 0, this._limit[1] ?? 200];
            /** --- 已过的 offset，-1 代表不再计算 offset 了 --- */
            let offset = 0;
            /** --- 剩余条数 --- */
            let remain = limit[1];
            for (let i = 0; i < this._index.length; ++i) {
                // --- 先计算 total ---
                if (i > 0) {
                    const shard = this._index[i];
                    if (!isValidShardIndex(shard)) {
                        return false;
                    }
                    sql = sql.replace(/(FROM [a-zA-Z0-9`"_.]+?_)[\w]+/, (_match, prefix: string) => prefix + shard);
                }
                const tsql = this._formatTotal(sql);
                const tr = await this._db.query(tsql, this._sql.getData(), { 'read': this._read });
                if (tr.rows === null) {
                    return false;
                }
                let count = 0;
                for (const item of tr.rows) {
                    count += Number(item.count);
                }
                this._total.push(count);
                if (remain === 0) {
                    // --- 下一个表需要接着执行 total 计算，所以不能 break ---
                    continue;
                }
                // --- 开始查数据 ---
                /** --- 差值 --- */
                let cz = 0;
                if (offset > -1) {
                    cz = limit[0] - offset;
                    if (cz >= count) {
                        offset += count;
                        continue;
                    }
                    // --- 在本表开始找之后，后面表无需再跳过 ---
                    offset = -1;
                }
                const lsql = sql.replace(/ LIMIT [0-9 ,]+(OFFSET [0-9]+)?/g, ` LIMIT ${remain} OFFSET ${cz}`);
                const r = await this._db.query(lsql, this._sql.getData(), { 'read': this._read });
                if (r.rows === null) {
                    lCore.log(this._ctr ?? {}, '[MOD][allArray] ' + (lText.stringifyJson(r.error?.message ?? '').slice(1, -1) + ' - ' + this._sql.format()).replaceAll('"', '""'), '-error');
                    return false;
                }
                const cstr = this.constructor as typeof Mod;
                if (key) {
                    for (const row of r.rows) {
                        cstr._parseRowVectors(row);
                        (list as Record<string, Record<string, any>>)[row[key]] = row;
                        --remain;
                    }
                    continue;
                }
                for (const row of r.rows) {
                    cstr._parseRowVectors(row);
                    (list as any[]).push(row);
                    --remain;
                }
                continue;
            }
            return list;
        }
        // --- 单表 ---
        const contain = this._contain ? lCore.clone(this._contain.list) : null;
        const r = await this._db.query(this._sql.getSql(), this._sql.getData(), { 'read': this._read });
        if (r.rows === null) {
            lCore.log(this._ctr ?? {}, '[MOD][allArray] ' + (lText.stringifyJson(r.error?.message ?? '').slice(1, -1) + ' - ' + this._sql.format()).replaceAll('"', '""'), '-error');
            return false;
        }
        const cstr = this.constructor as typeof Mod;
        // --- 检查没被查到的必包含项 ---
        const containKeyStr = this._contain ? (this._contain.key.includes('.') ? this._contain.key.split('.').pop()! : this._contain.key) : '';
        for (const row of r.rows) {
            cstr._parseRowVectors(row);
            if (this._contain && contain) {
                const io = contain.indexOf(row[containKeyStr]);
                if (io !== -1) {
                    contain.splice(io, 1);
                }
            }
        }
        let cr: lDb.IData | null = null;
        if (this._contain && contain?.length) {
            cr = await this._queryContain(contain);
        }
        if (key) {
            const list: Record<string, Record<string, any>> = {};
            for (const row of r.rows) {
                list[row[key]] = row;
            }
            // --- 有没有必须包含的项 ---
            if (cr?.rows) {
                for (const crow of cr.rows) {
                    cstr._parseRowVectors(crow);
                    list[crow[key]] = crow;
                }
            }
            return list;
        }
        // --- 有没有必须包含的项 ---
        if (cr?.rows) {
            for (const crow of cr.rows) {
                cstr._parseRowVectors(crow);
                r.rows.push(crow);
            }
        }
        return r.rows;
    }

    public async explain(all?: false): Promise<false | string>;
    public async explain(all: true): Promise<false | Record<string, any>>;
    /**
     * --- 获取数查询（SELECT）扫描情况，获取字符串或对象 ---
     * @param all 是否获取完全的情况，默认不获取，只返回扫描情况
     */
    public async explain(all: boolean = false): Promise<false | string | Record<string, any>> {
        if (this._sql.getError()) {
            return false;
        }
        const r = await this._db.query('EXPLAIN ' + this._sql.getSql(), this._sql.getData(), { 'read': this._read });
        if (r.rows === null) {
            lCore.log(this._ctr ?? {}, '[MOD][explain] ' + (lText.stringifyJson(r.error?.message ?? '').slice(1, -1) + ' - ' + this._sql.format()).replaceAll('"', '""'), '-error');
            return false;
        }
        if (!r.rows[0]) {
            return false;
        }
        if (!all) {
            return this._db.getService() === lDb.ESERVICE.MYSQL ?
                r.rows[0].type :
                r.rows[0]['QUERY PLAN'];
        }
        return this._db.getService() === lDb.ESERVICE.MYSQL ?
            r.rows[0] :
            {
                'scan': r.rows[0]['QUERY PLAN'],
                'filter': r.rows[1]['QUERY PLAN'],
            };
    }

    /**
     * --- 执行 contain 补查：默认继承主查询全部 WHERE 并去掉分页，传 contain.where 时按显式安全范围查询 ---
     * @param contain 主查询未命中的必包含值列表
     * @returns 查询结果；条件非法或无补查需求时返回 null
     */
    private async _queryContain(contain: string[]): Promise<lDb.IData | null> {
        if (!this._contain || !contain.length) {
            return null;
        }
        const key = this._getContainWhereKey();
        let csql: lSql.Sql;
        if (this._contain.where !== undefined) {
            const customWhere = this._contain.where;
            const hasWhere = typeof customWhere === 'string'
                ? customWhere.trim().length > 0
                : (Array.isArray(customWhere)
                    ? customWhere.length > 0
                    : Boolean(customWhere && typeof customWhere === 'object' && Object.keys(customWhere).length > 0));
            if (!hasWhere) {
                lCore.log(this._ctr ?? {}, '[MOD][contain] Empty contain.where is not allowed', '-error');
                return null;
            }
            csql = this._sql.copy(undefined, {
                'where': customWhere,
                'andWhere': { [key]: contain },
                'limit': false,
            });
        }
        else {
            csql = this._sql.copy(undefined, {
                'andWhere': { [key]: contain },
                'limit': false,
            });
        }
        if (csql.getError()) {
            lCore.log(this._ctr ?? {}, '[MOD][contain] ' + csql.getError(), '-error');
            return null;
        }
        const cr = await this._db.query(csql.getSql(), csql.getData(), { 'read': this._read });
        if (cr.rows === null) {
            const msg = (lText.stringifyJson(cr.error?.message ?? '').slice(1, -1) + ' - ' + csql.format())
                .replaceAll('"', '""');
            lCore.log(this._ctr ?? {}, `[MOD][contain] ${msg}`, '-error');
        }
        return cr;
    }

    /** --- 获取 contain 补查时使用的 where key（联表且无前缀时自动补主表前缀） --- */
    private _getContainWhereKey(): string {
        if (!this._contain) {
            return '';
        }
        if (this._contain.key.includes('.')) {
            return this._contain.key;
        }
        // --- 有 join 时统一补前缀，兼容 pgsql 并保持 mysql 行为一致 ---
        if (!/\sJOIN\s/i.test(this._sql.getSql())) {
            return this._contain.key;
        }
        return `${this._fieldPrefix}.${this._contain.key}`;
    }

    private _formatTotal(sql: string, f: string = '*'): string {
        const q = this._db.getService() === lDb.ESERVICE.MYSQL ? '`' : '"';
        sql = sql
            .replace(/ LIMIT [0-9 ,]+(OFFSET [0-9]+)?/ig, '')
            .replace(/ ORDER BY [\w`",. ]+(DESC|ASC)?/ig, '');
        if (sql.includes(' GROUP BY ') || /\bUNION\b/i.test(sql)) {
            return `SELECT COUNT(0) AS ${q}count${q} FROM(` + sql + `) AS ${q}f${q}`;
        }
        return sql
            .replace(/SELECT .+? FROM/is, `SELECT COUNT(${this._sql.field(f)}) AS ${q}count${q} FROM`);
    }

    /**
     * --- 获取总条数，自动抛弃 LIMIT，仅用于获取数据的情况（select） ---
     */
    public async total(f: string = '*'): Promise<number> {
        if (this._sql.getError()) {
            return 0;
        }
        if (this._total.length) {
            let count = 0;
            for (const item of this._total) {
                count += item;
            }
            return count;
        }
        const sql: string = this._formatTotal(this._sql.getSql(), f);
        const r = await this._db.query(sql, this._sql.getData(), { 'read': this._read });
        if (r.rows === null) {
            lCore.log(this._ctr ?? {}, '[MOD][total] ' + (lText.stringifyJson(r.error?.message ?? '').slice(1, -1) + ' - ' + this._sql.format()).replaceAll('"', '""'), '-error');
            return 0;
        }
        let count = 0;
        for (const item of r.rows) {
            count += Number(item.count);
        }
        return count;
    }

    /**
     * --- 从 PostgreSQL 执行计划估算查询总行数，移除外层排序和分页，不执行数据扫描 ---
     * --- 请在应用游标条件前调用；非 PostgreSQL、框架分表联查或查询失败返回 false，绝不回退到 COUNT ---
     * @returns 近似行数或 false；估算可能偏差很大，不能用于判断有无下一批
     */
    public async totalEstimate(): Promise<number | false> {
        if (this._db.getService() !== lDb.ESERVICE.PGSQL || this._index !== null || this._contain) {
            return false;
        }
        const sql = this._sql.copy(undefined, { 'order': false, 'limit': false });
        const result = await this._db.query('EXPLAIN (FORMAT JSON) ' + sql.getSql(), sql.getData(), { 'read': this._read });
        if (result.rows === null) {
            lCore.log(this._ctr ?? {}, '[MOD][totalEstimate] Query failed', '-error');
            return false;
        }
        const plan: unknown = result.rows[0]?.['QUERY PLAN'];
        const parsed: unknown = typeof plan === 'string' ? lText.parseJson(plan) : plan;
        if (!Array.isArray(parsed)) {
            return false;
        }
        const root: unknown = parsed[0];
        if (!root || typeof root !== 'object') {
            return false;
        }
        const node: unknown = (root as Record<string, unknown>)['Plan'];
        if (!node || typeof node !== 'object') {
            return false;
        }
        const rows: unknown = (node as Record<string, unknown>)['Plan Rows'];
        return typeof rows === 'number' && Number.isFinite(rows) && rows >= 0 ? Math.round(rows) : false;
    }

    /**
     * --- 读取一批游标数据，多取一条判断后续记录，不使用 OFFSET，不修改原查询 ---
     * --- 排序字段必须全部非空、同向，且组合唯一；SELECT 中须包含对应字段（同名或指定 keys） ---
     * @param count 本批数量
     * @param opt 排序、边界和方向；before 为 true 时读取前一批并恢复展示顺序
     * @param opt.by 排序字段，支持表别名
     * @param opt.keys SELECT 结果中对应的字段名，默认去掉 by 的表别名
     * @param opt.order 展示顺序，默认 DESC
     * @param opt.cursor 边界行的字段值，首批省略
     * @param opt.before 是否读取边界前一批，须提供 cursor
     * @returns 列表、首末行游标和扫描方向上的 hasMore，数据库错误返回 false
     */
    public async allCursor<T extends object = Record<string, unknown>>(count: number, opt: {
        'by': string | string[];
        'keys'?: string[];
        'order'?: 'DESC' | 'ASC';
        'cursor'?: lSql.TCursorValue[];
        'before'?: boolean;
    }): Promise<ICursorPage<T> | false> {
        if (this._sql.getError()) {
            return false;
        }
        // --- 校验分页与游标参数 ---
        if (!Number.isSafeInteger(count) || count < 1 || count >= Number.MAX_SAFE_INTEGER ||
            this._index !== null || this._contain || (opt.before && !opt.cursor) ||
            (opt.order !== undefined && !['ASC', 'DESC'].includes(opt.order))) {
            lCore.log(this._ctr ?? {}, '[MOD][allCursor] Invalid cursor page options; framework sharding and contain are unsupported', '-error');
            return false;
        }
        const fields = typeof opt.by === 'string' ? [opt.by] : opt.by;
        const keys = opt.keys ?? fields.map(field => field.split('.').pop()!);
        if (keys.length !== fields.length || new Set(keys).size !== keys.length) {
            lCore.log(this._ctr ?? {}, '[MOD][allCursor] Cursor result keys must match ordering fields', '-error');
            return false;
        }

        // --- 构造游标查询（多取 1 条判断 hasMore） ---
        const order = opt.order ?? 'DESC';
        const direction = opt.before ? (order === 'DESC' ? 'ASC' : 'DESC') : order;
        const sql = this._sql.copy(undefined, { 'order': false, 'limit': false });
        sql.seek(fields, opt.cursor, direction).limit(count + 1);
        if (sql.getError()) {
            return false;
        }
        const result = await this._db.query(sql.getSql(), sql.getData(), { 'read': this._read });
        if (result.rows === null) {
            lCore.log(this._ctr ?? {}, '[MOD][allCursor] Query failed', '-error');
            return false;
        }

        // --- 裁剪结果并提取首末行游标 ---
        const hasMore = result.rows.length > count;
        const list = result.rows.slice(0, count);
        if (opt.before) {
            list.reverse();
        }
        const readBoundary = (row: Record<string, unknown>): lSql.TCursorValue[] | null => {
            const values: lSql.TCursorValue[] = [];
            for (const key of keys) {
                const val = row[key];
                if ((typeof val !== 'string' && typeof val !== 'number') ||
                    (typeof val === 'number' && (!Number.isFinite(val) || (Number.isInteger(val) && !Number.isSafeInteger(val))))) {
                    return null;
                }
                values.push(val);
            }
            return values;
        };
        if (!list.length) {
            return {
                'list': [],
                'hasMore': false,
                'next': null,
                'previous': null,
            };
        }
        const next = readBoundary(list[list.length - 1]);
        const previous = readBoundary(list[0]);
        if (next === null || previous === null) {
            lCore.log(this._ctr ?? {}, '[MOD][allCursor] Cursor columns must be non-null strings or safe numbers', '-error');
            return false;
        }
        return {
            'list': list as T[],
            'hasMore': hasMore,
            'next': next,
            'previous': previous,
        };
    }

    /**
     * --- 根据当前条件，筛选出当前条目该有的数据条数 ---
     */
    public async count(): Promise<number> {
        if (this._sql.getError()) {
            return 0;
        }
        const sql: string = this._sql.getSql()
            .replace(/SELECT .+? FROM/is, this._db.getService() === lDb.ESERVICE.MYSQL ?
                'SELECT COUNT(0) AS `count` FROM' :
                'SELECT COUNT(0) AS "count" FROM'
            );
        const r = await this._db.query(sql, this._sql.getData(), { 'read': this._read });
        if (r.rows === null) {
            lCore.log(this._ctr ?? {}, '[MOD][count] ' + (lText.stringifyJson(r.error?.message ?? '').slice(1, -1) + ' - ' + this._sql.format()).replaceAll('"', '""'), '-error');
            return 0;
        }
        let count = 0;
        for (const item of r.rows) {
            count += Number(item.count);
        }
        return count;
    }

    /**
     * --- 获取当前条件下的 count 的 SQL 语句 ---
     */
    public countSql(): string {
        const sql: string = this._sql.getSql()
            .replace(/SELECT .+? FROM/is, this._db.getService() === lDb.ESERVICE.MYSQL ?
                'SELECT COUNT(0) AS `count` FROM' : 'SELECT COUNT(0) AS "count" FROM'
            );
        return this._sql.format(sql, this._sql.getData());
    }

    /**
     * @param f 表名
     * @param s ON 信息
     * @param type 类型
     * @param index 给本表增加 index 分表项
     * @param pre 前缀，仅与主表的 pre 不同时传入
     */
    public join(f: string, s: kebab.Json = [], type: string = 'INNER', index: string = '', pre: string = ''): this {
        this._sql.join(f, s, type, index ? '_' + index : '', pre);
        return this;
    }

    /**
     * --- left join 方法 ---
     * @param f 表名
     * @param s ON 信息
     * @param index 给本表增加 index 分表项
     * @param pre 前缀，仅与主表的 pre 不同时传入
     */
    public leftJoin(f: string, s: kebab.Json, index: string = '', pre: string = ''): this {
        this._sql.leftJoin(f, s, index ? '_' + index : '', pre);
        return this;
    }

    /**
     * --- right join 方法 ---
     * @param f 表名
     * @param s ON 信息
     * @param index 给本表增加 index 分表项
     * @param pre 前缀，仅与主表的 pre 不同时传入
     */
    public rightJoin(f: string, s: kebab.Json, index: string = '', pre: string = ''): this {
        this._sql.rightJoin(f, s, index ? '_' + index : '', pre);
        return this;
    }

    /**
     * --- inner join 方法 ---
     * @param f 表名
     * @param s ON 信息
     * @param index 给本表增加 index 分表项
     * @param pre 前缀，仅与主表的 pre 不同时传入
     */
    public innerJoin(f: string, s: kebab.Json, index: string = '', pre: string = ''): this {
        this._sql.innerJoin(f, s, index ? '_' + index : '', pre);
        return this;
    }

    /**
     * --- full join 方法 ---
     * @param f 表名
     * @param s ON 信息
     * @param index 给本表增加 index 分表项
     * @param pre 前缀，仅与主表的 pre 不同时传入
     */
    public fullJoin(f: string, s: kebab.Json, index: string = '', pre: string = ''): this {
        this._sql.fullJoin(f, s, index ? '_' + index : '', pre);
        return this;
    }

    /**
     * --- cross join 方法 ---
     * @param f 表名
     * @param s ON 信息
     * @param index 给本表增加 index 分表项
     * @param pre 前缀，仅与主表的 pre 不同时传入
     */
    public crossJoin(f: string, s: kebab.Json, index: string = '', pre: string = ''): this {
        this._sql.crossJoin(f, s, index ? '_' + index : '', pre);
        return this;
    }

    /**
     * --- 设置 MySQL 优化器 Hint ---
     * --- 内容会以 Optimizer Hint 注释语法注入到 SELECT 关键字后 ---
     * --- 必须在查询入口调用之后、执行方法之前链式调用 ---
     * @param h Hint 内容
     * @example
     * // 强制走指定索引（最常用）
     * .hint("INDEX(`supply_date_0_0` `idx_supply_date_query`)")
     *
     * // 指定某表不用某索引
     * .hint("NO_INDEX(`supply_date_0_0` `idx_old`)")
     *
     * // 指定 JOIN 顺序和索引
     * .hint("JOIN_ORDER(`a` `b`) INDEX(`a` `idx_a`) INDEX(`b` `idx_b`)")
     *
     * // 指定 JOIN 中某表使用的索引
     * .hint("JOIN_INDEX(`supply_date_0_0` `idx_supply_date_query`)")
     *
     * // 多表多索引组合
     * .hint("INDEX(`t1` `idx_a`) JOIN_INDEX(`t2` `idx_b`)")
     *
     * // 官方文档: https://dev.mysql.com/doc/refman/8.0/en/optimizer-hints.html
     */
    public hint(h: string): this {
        this._sql.hint(h);
        return this;
    }

    /**
     * --- 筛选器 ---
     * @param s 筛选条件数组或字符串
     */
    public having(s: kebab.Json): this {
        this._sql.having(s);
        return this;
    }

    /**
     * --- 筛选器 ---
     * @param s 筛选条件数组或字符串
     */
    public filter(
        s: kebab.Json,
    ): this {
        this._sql.where(s);
        return this;
    }

    /**
     * --- 是 filter 的别名 ---
     * @param s 筛选条件数组或字符串
     */
    public where(
        s: kebab.Json,
    ): this {
        return this.filter(s);
    }

    /**
     * --- ORDER BY ---
     * @param c 字段字符串、raw() 表达式或排序项数组
     * @param d 排序规则
     */
    public by(
        c: string | lSql.IRawValue | Array<string | lSql.IRawValue | Array<string | lSql.IRawValue>>,
        d: 'DESC' | 'ASC' = 'DESC'
    ): this {
        this._sql.by(c, d);
        return this;
    }

    /**
     * --- 结构化 pgvector 向量相似度检索（显式指定向量列） ---
     * @param field 向量列名（支持表别名，如 c.embedding）
     * @param vec 查询向量
     * @param opt 检索选项（metric 默认 COSINE，as 默认 'distance'，order 默认 true）
     */
    public near(field: string, vec: number[], opt?: lSql.IVectorNearOptions): this;
    /**
     * --- 结构化 pgvector 向量相似度检索（自动使用模型唯一声明的 _$vectors[0]） ---
     * @param vec 查询向量
     * @param opt 检索选项（metric 默认 COSINE，as 默认 'distance'，order 默认 true）
     */
    public near(vec: number[], opt?: lSql.IVectorNearOptions): this;
    public near(
        fieldOrVec: string | number[],
        vecOrOpt?: number[] | lSql.IVectorNearOptions,
        opt?: lSql.IVectorNearOptions
    ): this {
        if (typeof fieldOrVec === 'string') {
            this._sql.near(fieldOrVec, vecOrOpt as number[], opt);
            return this;
        }
        const cstr = this.constructor as typeof Mod;
        const field = cstr._$vectors.length === 1 ? cstr._$vectors[0] : '';
        this._sql.near(field, fieldOrVec, vecOrOpt as lSql.IVectorNearOptions | undefined);
        return this;
    }

    /**
     * --- GROUP BY ---
     * @param c 字段字符串或数组
     */
    public group(c: string | string[]): this {
        this._sql.group(c);
        return this;
    }

    /** --- 设置的 limit --- */
    private _limit: number[] = [0, 0];

    /**
     * --- LIMIT ---
     * @param a 起始（offset）或仅传单参时的长度（limit）
     * @param b 长度（limit）
     */
    public limit(a: number, b: number = 0): this {
        const first = lText.parseSafeInt(a, { 'min': 0 });
        const second = lText.parseSafeInt(b, { 'min': 0 });
        if (first === null || second === null) {
            this._sql.limit(Number.NaN);
            this._limit = [0, 0];
            return this;
        }
        this._sql.limit(first, second);
        this._limit = [first, second];
        return this;
    }

    /**
     * --- 分页 ---
     * @param count 每页条数
     * @param page 当前页数（从 1 开始）
     */
    public page(count: number, page: number = 1): this {
        const size = lText.parseSafeInt(count, { 'min': 0 });
        const cur = lText.parseSafeInt(page, { 'min': 1 });
        if (size === null || cur === null) {
            this._sql.limit(Number.NaN);
            this._limit = [0, 0];
            return this;
        }
        const offset = size * (cur - 1);
        if (!Number.isSafeInteger(offset)) {
            this._sql.limit(Number.NaN);
            this._limit = [0, 0];
            return this;
        }
        this._sql.limit(offset, size);
        this._limit = [offset, size];
        return this;
    }

    /** --- 获取当前 SQL 构建错误，正常时为空字符串 --- */
    public getError(): string {
        if (this._indexError) {
            return 'Invalid SQL shard index';
        }
        return this._sql.getError();
    }

    /**
     * --- 在 sql 最后追加字符串 ---
     * @param sql
     */
    public append(sql: string): this {
        this._sql.append(sql);
        return this;
    }

    /**
     * --- 设置必包含数据 ---
     * @param contain 设置项
     */
    public contain(contain: IModContain): this {
        this._contain = contain;
        return this;
    }

    /**
     * --- 获取 sql 语句 ---
     */
    public getSql(): string {
        return this._sql.getSql();
    }

    /**
     * --- 获取全部 data ---
     */
    public getData(): any[] {
        return this._sql.getData();
    }

    /**
     * --- 获取带 data 的 sql 语句 ---
     * @param sql sql 语句
     * @param data 数据
     */
    public format(sql?: string, data?: any[]): string {
        return this._sql.format(sql, data);
    }

    /** --- 将已加载和已设置的字段复制为一个普通对象 --- */
    public toArray(): TModRow;
    /** --- 将字段复制为普通对象，按指定构造器的实例属性提供类型 --- */
    public toArray<TC extends abstract new (...args: never[]) => object>(): TOnlyProperties<InstanceType<TC>> & TModRow;
    /** --- 将字段复制为指定类型的普通对象 --- */
    public toArray<TRow extends object>(): TRow;
    public toArray(): TModRow {
        return { ...this._data };
    }

    /**
     * --- 获取当前设置要提交的数据 ---
     */
    public updates(): Record<string, any> {
        const updates: Record<string, any> = {};
        for (const k in this._updates) {
            updates[k] = this._data[k];
        }
        return updates;
    }

    /**
     * --- 当前是否设置了未保存 ---
     */
    public unsaved(): boolean {
        return Object.keys(this._updates).length ? true : false;
    }

    /**
     * --- 获取字段的可用语种文本 ---
     * @param col 字段名
     * @param lang 当前请求语种，如 sc
     */
    public langText(col: string, lang: string): string {
        const key = `${col}_${lang}`;
        if (this._data[key]) {
            return this._data[key];
        }
        if (lang !== 'en' && this._data[`${col}_en`]) {
            return this._data[`${col}_en`];
        }
        for (const k in this._data) {
            if (k.startsWith(`${col}_`) && this._data[k]) {
                // --- 符合要求的字段并且字段有值（不为空） ---
                return this._data[k];
            }
        }
        return '';
    }

    /**
     * --- 当 _key 不为空时，则依据继承此方法的方法自动生成填充 key ---
     */
    protected _keyGenerator(): string {
        return '';
    }

}

// --- 类型 ---

/** --- 模型记录集合接口 --- */
export interface IRows<T> extends Iterable<T> {
    readonly 'length': number;
    item(index: number): T;
    toArray(): Array<Record<string, any>>;
}

export interface IModUnionItem {
    'field': string;
    'where'?: any;
}
