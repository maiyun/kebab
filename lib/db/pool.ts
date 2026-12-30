import type * as tls from 'node:tls';
import * as mysql2 from 'mysql2/promise';
import * as pg from 'pg';

import * as kebab from '#kebab/index.js';
import * as lCore from '#kebab/lib/core.js';
import * as lTime from '#kebab/lib/time.js';
import * as lSql from '#kebab/lib/sql.js';
import * as lText from '#kebab/lib/text.js';
import * as lDb from '#kebab/lib/db.js';
import * as sCtr from '#kebab/sys/ctr.js';

import { Connection } from './conn.js';
import { Transaction } from './tran.js';

/** --- 连接列表池 --- */
const connections: Connection[] = [];

/** --- 开启事务最大尝试次数：首次尝试加一次换连接重试 --- */
const BEGIN_TRANSACTION_MAX_ATTEMPTS = 2;

/** --- 瞬时拒绝连接的最大尝试次数：首次尝试加一次短重试 --- */
const CREATE_CONNECTION_MAX_ATTEMPTS = 2;

/** --- 默认数据库建连超时时间（毫秒） --- */
const DEFAULT_CONNECT_TIMEOUT_MS = 3_000;

/** --- 默认 PREFERRED 模式下记录服务端不支持 SSL 的缓存有效期（10 分钟） --- */
const PLAIN_FALLBACK_TTL_MS = 600_000;

/** --- 建连连续失败后的指数退避冷却阶梯（毫秒） --- */
const CONNECT_BACKOFF_MS = [2_000, 5_000, 15_000, 30_000];

/** --- 建连失败记录冷却结束后的清理宽限期（5 分钟） --- */
const CONNECT_FAILURE_EXPIRE_MS = 300_000;

/** --- 默认模式下已确认不支持 SSL 的目标缓存，键为 service|host|port，值为写入时间戳（ms） --- */
const plainFallbackTargets = new Map<string, number>();

/** --- 目标维度的建连失败退避状态，防止重启或握手异常时高频撞库触发主机封禁与日志刷屏 --- */
interface IConnectFailureState {
    /** --- 连续建连失败次数 --- */
    'failures': number;
    /** --- 冷却截止时间戳（ms） --- */
    'cooldownUntil': number;
    /** --- 冷却到期后是否已有单次探活建连正在进行 --- */
    'probing': boolean;
}

/** --- 按连接目标维度维护的建连退避表 --- */
const connectFailures = new Map<string, IConnectFailureState>();

/** --- 连接信息 --- */
export interface IConnectionInfo {
    'id': number;
    'service': lDb.ESERVICE;
    'last': number;
    'host': string;
    'port': number;
    'name'?: string;
    'user': string;

    'lost': boolean;
    'using': boolean;
    'transaction': boolean;
}

/**
 * --- 获取当前连接池中所有连接的信息 ---
 */
export function getConnectionList(): IConnectionInfo[] {
    const list = [];
    for (let i = 0; i < connections.length; ++i) {
        const connection = connections[i];
        const etc = connection.getEtc();
        list.push({
            'id': i,
            'service': connection.getService(),
            'last': connection.getLast(),
            'host': etc.host,
            'port': etc.port,
            'name': etc.name,
            'user': etc.user,

            'lost': connection.isLost(),
            'using': connection.isUsing(),
            'transaction': connection.isTransaction()
        });
    }
    return list;
}

/**
 * --- 计划任务 10 秒一次，关闭超过 30 秒不活动的连接，回滚独占时间过长的连接 ---
 */
async function checkConnection(): Promise<void> {
    const now: number = lTime.stamp();
    for (let i = 0; i < connections.length; ++i) {
        const connection = connections[i];
        if (connection.isLost()) {
            // --- 连接已经丢失，移除 ---
            await connection.end();
            connections.splice(i, 1);
            --i;
            continue;
        }
        if (connection.isUsing()) {
            // --- 连接正在被使用，看看是否超过 10 分钟，超过则不是正常状态 ---
            if (connection.getLast() <= now - 600) {
                // --- 10 分钟之前开始的 ---
                const ls = connection.getLastSql();
                const newarr = ls.map(item => {
                    if (!item.values) {
                        return item.sql;
                    }
                    return lSql.format(item.sql, item.values);
                });
                const msg = `[DB][checkConnection] There is a transactional connection[${i}] that is not closed, last sql: ${newarr.join(', ')}.`;
                lCore.debug(msg);
                lCore.log({}, msg, '-error');
                await connection.rollback();
            }
            continue;
        }
        // --- 巡检探活或关闭前先独占连接，避免业务在异步操作期间取到同一连接 ---
        if (!connection.using({ 'refreshLast': false })) {
            continue;
        }
        if (connection.getLast() <= now - 30) {
            // --- 超 30 秒未被使用，则关闭 ---
            await connection.end();
            connections.splice(i, 1);
            --i;
            continue;
        }
        // --- 30 秒内使用过，看看连接是否正常 ---
        if (await connection.isAvailable(false) && !connection.isLost()) {
            // --- 正常 ---
            connection.used();
            continue;
        }
        // --- 连接有问题，直接关闭 ---
        await connection.end();
        connections.splice(i, 1);
        --i;
    }
    const nowMs = Date.now();
    for (const [key, cachedAt] of plainFallbackTargets) {
        if (nowMs - cachedAt >= PLAIN_FALLBACK_TTL_MS) {
            plainFallbackTargets.delete(key);
        }
    }
    for (const [key, state] of connectFailures) {
        if (!state.probing && nowMs >= state.cooldownUntil + CONNECT_FAILURE_EXPIRE_MS) {
            connectFailures.delete(key);
        }
    }
    setTimeout(function() {
        checkConnection().catch(e => { lCore.display('[DB][checkConnection]', e); });
    }, 10_000).unref();
}
// --- 模块级巡检定时器，unref 防止在一次性 CLI 进程中阻止退出（服务进程内有其他句柄保持存活，行为不变） ---
setTimeout(function() {
    checkConnection().catch(e => { lCore.display('[DB][checkConnection]', e); });
}, 10_000).unref();

/** --- 数据库连接池对象 --- */
export class Pool {

    /** --- SQL 执行次数 --- */
    private _queries: number = 0;

    /** --- 当前服务商 --- */
    private readonly _service: lDb.ESERVICE;

    /** --- 当前 Pool 对象的主库连接信息 --- */
    private readonly _etc: kebab.IConfigDb;

    /** --- 当前 Pool 对象的只读从库连接列表 --- */
    private readonly _read: kebab.IConfigDb[];

    public constructor(etc: kebab.IConfigDb, opt: {
        /** --- 服务商 --- */
        'service': lDb.ESERVICE;
        /** --- 可选只读从库连接列表 --- */
        'read'?: kebab.IConfigDb[];
    }) {
        this._etc = etc;
        this._service = opt.service;
        this._read = (opt.read ?? []).filter(item => Boolean(item.host));
    }

    /** --- 获取当前连接的服务商 --- */
    public getService(): lDb.ESERVICE {
        return this._service;
    }

    /** --- 获取当前连接的数据库名称 --- */
    public getName(): string {
        return this._etc.name ?? '';
    }

    /**
     * --- 执行一条 SQL，无视顺序和相同连接，随用随取 ---
     * @param sql 执行的 SQL 字符串
     * @param values SQL 占位符绑定的值
     * @param opt 查询选项，read 为 true 且已配置从库时路由到只读从库
     * @returns 查询结果，result = -500 表示系统错误
     */
    public query(sql: string, values?: kebab.DbValue[], opt?: lDb.IQueryOptions): Promise<lDb.IData>;
    /**
     * --- 执行一条 SQL，按指定类型返回数据行 ---
     * @typeParam TRow SQL 返回的行结构，由调用方根据查询字段指定
     * @param sql 执行的 SQL 字符串
     * @param values SQL 占位符绑定的值
     * @param opt 查询选项，read 为 true 且已配置从库时路由到只读从库
     * @returns 查询结果，result = -500 表示系统错误
     */
    public query<TRow extends object>(
        sql: string,
        values?: kebab.DbValue[],
        opt?: lDb.IQueryOptions
    ): Promise<lDb.IData<TRow>>;
    public async query<TRow extends object>(
        sql: string,
        values?: kebab.DbValue[],
        opt: lDb.IQueryOptions = {}
    ): Promise<lDb.IData<TRow>> {
        ++this._queries;
        // --- 获取并自动 using ---
        const conn = await this._getConnection(this._pickEtc(opt.read));
        if (!conn) {
            return {
                'rows': null,
                'fields': [],
                'error': {
                    'message': 'false',
                    'errno': 0,
                },
                'result': -500,
            };
        }
        // --- 执行一次后自动解除 using ---
        return conn.query<TRow>(sql, values);
    }

    /**
     * --- 执行一条 SQL 并获得影响行数对象 packet，连接失败抛出错误 ---
     * @param sql 执行的 SQL 字符串
     * @param values 要替换的 data 数据
     */
    public async execute(sql: string, values?: kebab.DbValue[]): Promise<lDb.IPacket> {
        ++this._queries;
        const conn = await this._getConnection();
        if (!conn) {
            return {
                'packet': null,
                'fields': [],
                'error': {
                    'message': 'null',
                    'errno': 0,
                },
                'result': -500,
            };
        }
        return conn.execute(sql, values);
    }

    /**
     * --- 开启事务，返回事务对象并锁定连接，别人任何人不可用，有 ctr 的话必传 this，独立执行时可传 null ---
     */
    public async beginTransaction(ctr: sCtr.Ctr | null): Promise<Transaction | null> {
        for (let i = 0; i < BEGIN_TRANSACTION_MAX_ATTEMPTS; ++i) {
            const conn = await this._getConnection();
            if (!conn) {
                lCore.log(ctr ?? {}, `[DB][Pool][beginTransaction] failed to get connection, service: ${lDb.ESERVICE[this._service]}, database: ${this._etc.name ?? ''}`, '-error');
                return null;
            }
            /** --- 只有最后一次尝试仍失败时才记录原始错误，避免已恢复的重试被误判为业务失败 --- */
            const logError = i === BEGIN_TRANSACTION_MAX_ATTEMPTS - 1;
            if (!await conn.beginTransaction(logError)) {
                continue;
            }
            return new Transaction(ctr, conn);
        }
        lCore.log(ctr ?? {}, `[DB][Pool][beginTransaction] failed after retry, service: ${lDb.ESERVICE[this._service]}, database: ${this._etc.name ?? ''}`, '-error');
        return null;
    }

    /**
     * --- 按读写标志选择本次目标连接配置；未开启 read 或未配置从库时返回主库 ---
     * @param read 是否优先使用只读从库
     * @returns 目标数据库连接配置
     */
    private _pickEtc(read?: boolean): kebab.IConfigDb {
        if (!read || this._read.length === 0) {
            return this._etc;
        }
        if (this._read.length === 1) {
            return this._read[0];
        }
        return this._read[Math.floor(Math.random() * this._read.length)];
    }

    /**
     * --- 获取一个连接，自动变为 using 状态；连接失败或在建连退避冷却期内返回 null ---
     * @param targetEtc 目标连接配置，默认使用主库
     */
    private async _getConnection(targetEtc: kebab.IConfigDb = this._etc): Promise<Connection | null> {
        const targetTlsKey = getTlsKey(targetEtc.tls);
        for (const connection of connections) {
            const etc = connection.getEtc();
            const service = connection.getService();
            if (
                (etc.host !== targetEtc.host) ||
                (etc.port !== targetEtc.port) ||
                (etc.name !== targetEtc.name) ||
                (etc.user !== targetEtc.user) ||
                (getTlsKey(etc.tls) !== targetTlsKey) ||
                (service !== this._service)
            ) {
                // --- 配置项连接项不匹配 ---
                continue;
            }
            if (!connection.using()) {
                // --- 正在被使用，或者已经 lost ---
                continue;
            }
            // --- 匹配且可用 ---
            return connection;
        }

        // --- 建连退避门控：冷却期内直接拒绝，冷却到期后仅放行单次探活防止并发惊群 ---
        const now = Date.now();
        const targetKey = `${this._service}|${targetEtc.host}|${targetEtc.port}|${targetEtc.name ?? ''}|${targetEtc.user}|${targetTlsKey}`;
        const failState = connectFailures.get(targetKey);
        let probing = false;
        if (failState) {
            if (now < failState.cooldownUntil || failState.probing) {
                return null;
            }
            failState.probing = true;
            probing = true;
        }

        // --- 默认 PREFERRED 模式检查端点是否仍在明文回退有效期内 ---
        const endpointKey = `${this._service}|${targetEtc.host}|${targetEtc.port}`;
        const isPreferredTls = targetEtc.tls === undefined;
        let preferPlain = false;
        if (isPreferredTls) {
            const cachedAt = plainFallbackTargets.get(endpointKey);
            if (cachedAt !== undefined) {
                if (now - cachedAt < PLAIN_FALLBACK_TTL_MS) {
                    preferPlain = true;
                }
                else {
                    plainFallbackTargets.delete(endpointKey);
                }
            }
        }

        let sslSwitched = false;
        const maxAttempts = probing ? 1 : CREATE_CONNECTION_MAX_ATTEMPTS;

        for (let attempt = 0; attempt < maxAttempts;) {
            let sslOpt: tls.ConnectionOptions | false;
            if (targetEtc.tls === false) {
                sslOpt = false;
            }
            else if (targetEtc.tls === true) {
                sslOpt = { 'rejectUnauthorized': true };
            }
            else if (typeof targetEtc.tls === 'object' && targetEtc.tls !== null) {
                // --- 浅拷贝配置对象，避免 mysql2/pg 原地修改调用方配置 ---
                sslOpt = { ...targetEtc.tls };
            }
            else {
                sslOpt = preferPlain ? false : { 'rejectUnauthorized': false };
            }

            try {
                const conn = await createDriverConnection(this._service, targetEtc, sslOpt);
                connectFailures.delete(targetKey);
                connections.push(conn);
                return conn;
            }
            catch (err: unknown) {
                const code = typeof err === 'object' && err !== null && 'code' in err ? String(err.code) : '';
                const errno = typeof err === 'object' && err !== null && 'errno' in err ? Number(err.errno) : 0;
                const message = err instanceof Error ? err.message : String(err);

                // --- 默认 PREFERRED 模式：服务端明确不支持 SSL 时无感回退明文，不计入失败冷却 ---
                const noSslSupport = this._service === lDb.ESERVICE.MYSQL
                    ? (code === 'HANDSHAKE_NO_SSL_SUPPORT' || message.includes('Server does not support secure connection'))
                    : message.includes('The server does not support SSL connections');
                if (isPreferredTls && !preferPlain && !sslSwitched && noSslSupport) {
                    plainFallbackTargets.set(endpointKey, Date.now());
                    preferPlain = true;
                    sslSwitched = true;
                    continue;
                }

                // --- 默认 PREFERRED 模式：服务端后续开启强制加密时清除旧明文缓存并切回 TLS 重试 ---
                const requireSsl = this._service === lDb.ESERVICE.MYSQL
                    ? (errno === 3159 || code === 'ER_SECURE_TRANSPORT_REQUIRED' || message.includes('caching_sha2_password'))
                    : (message.includes('no encryption') || message.includes('requires SSL'));
                if (isPreferredTls && preferPlain && !sslSwitched && requireSsl) {
                    plainFallbackTargets.delete(endpointKey);
                    preferPlain = false;
                    sslSwitched = true;
                    continue;
                }

                ++attempt;
                const transient = ['ECONNREFUSED', 'EHOSTUNREACH'].some(item => code === item || message.includes(item));
                if (transient && attempt < maxAttempts) {
                    await lCore.sleep(300);
                    continue;
                }

                const msg = `[DB][_getConnection][${lDb.ESERVICE[this._service]}] ${message}(${targetEtc.host}:${targetEtc.port})`;
                lCore.debug(msg);
                lCore.log({}, msg, '-error');

                // --- 记录建连失败并按指数阶梯推进冷却；并发首次建连同时失败时不重复抬升阶梯 ---
                const failedAt = Date.now();
                const prev = connectFailures.get(targetKey);
                if (!prev || failedAt >= prev.cooldownUntil || probing) {
                    const failures = (prev?.failures ?? 0) + 1;
                    const backoffIndex = Math.min(failures - 1, CONNECT_BACKOFF_MS.length - 1);
                    connectFailures.set(targetKey, {
                        'failures': failures,
                        'cooldownUntil': failedAt + CONNECT_BACKOFF_MS[backoffIndex],
                        'probing': false,
                    });
                }
                break;
            }
        }
        return null;
    }

    /**
     * --- 获取 SQL 执行次数 ---
     */
    public getQueries(): number {
        return this._queries;
    }

}

/**
 * --- 生成 TLS 配置的缓存区分键，区分默认 PREFERRED、显式关闭、严格校验与自定义选项 ---
 * @param tlsOpt TLS 配置项
 * @returns 用于连接池复用与退避表的规范化键
 */
function getTlsKey(tlsOpt?: boolean | tls.ConnectionOptions): string {
    if (tlsOpt === undefined) {
        return 'auto';
    }
    if (tlsOpt === false) {
        return '0';
    }
    if (tlsOpt === true) {
        return '1';
    }
    const keys = Object.keys(tlsOpt).sort();
    const normalized: Record<string, unknown> = {};
    for (const key of keys) {
        const val = (tlsOpt as Record<string, unknown>)[key];
        normalized[key] = Buffer.isBuffer(val) ? val.toString('base64') : val;
    }
    return lText.stringifyJson(normalized);
}

/**
 * --- 按服务商创建底层驱动连接并包装为 Connection（默认标记为 using 状态） ---
 * @param service 数据库服务商
 * @param targetEtc 目标连接配置
 * @param sslOpt 已解析的 TLS 选项，false 表示明文连接
 * @returns 已就绪的 Connection 实例
 */
async function createDriverConnection(
    service: lDb.ESERVICE,
    targetEtc: kebab.IConfigDb,
    sslOpt: tls.ConnectionOptions | false
): Promise<Connection> {
    const connectTimeout = (
        typeof targetEtc.connectTimeout === 'number' &&
        Number.isFinite(targetEtc.connectTimeout) &&
        targetEtc.connectTimeout > 0
    ) ? Math.floor(targetEtc.connectTimeout) : DEFAULT_CONNECT_TIMEOUT_MS;

    if (service === lDb.ESERVICE.MYSQL) {
        const mysqlOpt: mysql2.ConnectionOptions = {
            'host': targetEtc.host,
            'port': targetEtc.port,
            'charset': targetEtc.charset,
            'database': targetEtc.name,
            'user': targetEtc.user,
            'password': targetEtc.pwd,
            'connectTimeout': connectTimeout,
            typeCast: (field, next) => {
                if (field.type !== 'GEOMETRY') {
                    return next();
                }
                const geo = field.geometry();
                if (!geo) {
                    return null;
                }
                if (!Array.isArray(geo)) {
                    return geo;
                }
                if (geo[0].x && geo[0].y) {
                    return geo;
                }
                return geo[0];
            },
        };
        if (sslOpt !== false) {
            mysqlOpt.ssl = sslOpt as mysql2.SslOptions;
        }
        const link = await mysql2.createConnection(mysqlOpt);
        const conn = new Connection(targetEtc, link);
        conn.using();
        link.on('error', function(err: mysql2.QueryError): void {
            conn.setLost();
            if (err.code !== 'PROTOCOL_CONNECTION_LOST' && err.code !== 'ECONNRESET') {
                lCore.debug('[DB][_getConnection][MYSQL][error]', err);
                lCore.log({}, '[DB][_getConnection][MYSQL][error] ' + err.message, '-error');
            }
        }).on('end', () => {
            conn.setLost();
        }).on('close', () => {
            conn.setLost();
        });
        return conn;
    }

    const pgOpt: pg.ClientConfig = {
        'host': targetEtc.host,
        'port': targetEtc.port,
        'database': targetEtc.name,
        'user': targetEtc.user,
        'password': targetEtc.pwd,
        'connectionTimeoutMillis': connectTimeout,
        'ssl': sslOpt,
    };
    const link = new pg.Client(pgOpt);
    await link.connect();
    const conn = new Connection(targetEtc, link);
    conn.using();
    link.on('error', err => {
        conn.setLost();
        lCore.debug('[DB][_getConnection][PGSQL][error]', err);
        lCore.log({}, '[DB][_getConnection][PGSQL][error] ' + err.message, '-error');
    }).on('end', () => {
        conn.setLost();
    });
    return conn;
}
