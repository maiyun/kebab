/**
 * Project: Kebab, User: JianSuoQiYue
 * Date: 2019-3-30 12:46:41
 * --- 本文件用来定义每个目录实体地址的常量 ---
 */

import type * as tls from 'node:tls';

/** --- 当前系统版本号 --- */
export const VER = '11.14.5';

// --- 服务端用的路径 ---

const imu = decodeURIComponent(import.meta.url).replace('file://', '').replace(/^\/(\w:)/, '$1');
/** --- /xxx/xxx --- */
const dirname = imu.slice(0, imu.lastIndexOf('/'));

/** --- 框架根目录，以 / 结尾  --- */
export const ROOT_PATH = dirname + '/';
/** --- 框架的 LIB，以 / 结尾 --- */
export const LIB_PATH = ROOT_PATH + 'lib/';
export const SYS_PATH = ROOT_PATH + 'sys/';

let cwd = process.cwd().replace(/\\/g, '/');
if (cwd.endsWith('source')) {
    // --- 开发环境下，cwd 在 source 的上级目录 ---
    cwd = cwd.slice(0, -7);
}

/** --- 执行根目录，以 / 结尾 --- */
export const ROOT_CWD = cwd + '/';
export const CONF_CWD = ROOT_CWD + 'conf/';
export const CERT_CWD = CONF_CWD + 'cert/';
export const VHOST_CWD = CONF_CWD + 'vhost/';
/** --- 用户的根 LIB，以 / 结尾 --- */
export const LIB_CWD = ROOT_CWD + 'lib/';
export const LOG_CWD = ROOT_CWD + 'log/';
export const WWW_CWD = ROOT_CWD + 'www/';
export const IND_CWD = ROOT_CWD + 'ind/';
export const FTMP_CWD = ROOT_CWD + 'ftmp/';
export const MOD_CWD = ROOT_CWD + 'mod/';

// --- 类型 ---

/** --- 除非确定是不可知的 Json，否则不能使用 --- */
export type Json = any;

/** --- 数据库值的类型 --- */
export type DbValue = string | number | null | Record<string, Json> | number[];

/** --- 目录配置文件 --- */
export interface IConfig {
    'set': {
        'timezone': number;
        'mustHttps': boolean;
        'cacheTtl': number;

        'staticVer': string;
        'staticPath': string;
        'staticPathFull': string;

        [key: string]: Json;
    };
    'const': IConfigConst;
    'db': Record<string, {
        'default': IConfigDb;
        /** --- 可选只读从库配置，支持单节点或节点数组；省略的字段自动继承 default --- */
        'read'?: Partial<IConfigDb> | Array<Partial<IConfigDb>>;
    }> & {
        'default': 'MYSQL' | 'PGSQL';
    };
    'kv': IConfigKv;
    'route': Record<string, string>;
    'session': {
        'name': string;
        'ttl': number;
        'ssl': boolean;
    };
    'sql': IConfigSql;
    'dns': Record<string, IConfigDns>;
    'lang': IConfigLang;
    's3': Record<string, IConfigS3>;
    'turnstile': IConfigTurnstile;
    'ai': Record<string, IConfigAi>;
    'vector': IConfigVector;

    [key: string]: Record<string, Json>;
}

export interface IUrlParse {
    'protocol': string | null;
    'auth': string | null;
    'user': string | null;
    'pass': string | null;
    'host': string | null;
    'hostname': string | null;
    'port': string | null;
    'pathname': string;
    'path': string | null;
    'query': string | null;
    'hash': string | null;
}

/** --- 语言 --- */
export interface IConfigLang {
    'list': string[];
    'direct': string[];
}

/** --- 对象存储 --- */
export interface IConfigS3 {
    /** --- cf r2 要用 --- */
    'account'?: string;
    'sid': string;
    'skey': string;
    'region': string;
    'bucket': string;
}

/** --- AI --- */
export interface IConfigAi {
    /** --- Azure 填 API Base URL。百炼只填控制台的 API Host（域名） --- */
    'endpoint'?: string;
    'skey': string;
}

/** --- 向量数据库 --- */
export interface IConfigVector {
    'host': string;
    'port': number;
    'name': string;
    'user': string;
    'pwd': string;
}

/** --- 人机码信息 --- */
export interface IConfigTurnstile {
    'CF': {
        'sid': string;
        'skey': string;
    };
    'TENCENT': {
        'sid': string;
        'skey': string;
        'aid': string;
        'akey': string;
    };
}

/** --- 数据库 --- */
export interface IConfigDb {
    'host': string;
    'port': number;
    'charset'?: string;
    'name'?: string;

    'user': string;
    'pwd': string;
    /** --- TLS 连接模式：省略时 MySQL 与 PGSQL 均优先尝试加密（跳过自签证书校验），服务端不支持 TLS 时自动回退明文；true 强制启用并严格校验证书；对象透传 tls.ConnectionOptions（如 ca、servername、rejectUnauthorized）；false 显式关闭 TLS --- */
    'tls'?: boolean | tls.ConnectionOptions;
    /** --- 建连超时毫秒数，默认 3000 --- */
    'connectTimeout'?: number;
}

/** --- DNS --- */
export interface IConfigDns {
    'sid': string;
    'skey': string;
}

/** --- kv --- */
export interface IConfigKv {
    /** --- 服务端地址（IP 或域名） --- */
    'host': string;
    /** --- 服务端端口 --- */
    'port': number;
    /** --- 数据库编号（0 起） --- */
    'index': number;
    /** --- 业务键名前缀 --- */
    'pre': string;

    /** --- ACL 用户名（留空则走传统单密码认证） --- */
    'user': string;
    /** --- 认证密码或 Kvrocks namespace token --- */
    'pwd': string;
    /** --- 为 true 时将非 0 的 index 折算为键名前缀（如 db1:），不再向服务端发 SELECT --- */
    'dbPre'?: boolean;
    /** --- 是否启用 TLS 连接；传入对象时自动启用 TLS 并透传证书/SNI 等参数（如 servername、ca） --- */
    'tls'?: boolean | tls.ConnectionOptions;
}

/** --- sql --- */
export interface IConfigSql {
    'pre': string;
}

/** --- 常量 --- */
export interface IConfigConst {
    /** --- 不以 / 开头，不含 qs --- */
    'path': string;
    /** --- 不含 ? 开头 --- */
    'qs': string;
    /** --- 含 ? 开头 --- */
    'qss': string;
    'startTime': bigint;
    'startMemory': number;

    // --- 环境判断 ---

    'mobile': boolean;
    'wechat': boolean;
    'miniprogram': '' | 'wechat';
    /** --- 请求到达 Kebab 时是否使用 HTTPS；通过 HTTP 回源时为 false --- */
    'https': boolean;
    /** --- 请求头中的主机地址，如 example.com、example.com:8443 或 [::1]:8080；不额外补端口 --- */
    'host': string;
    /** --- 主机名，如 example.com 或 ::1，不含端口或 IPv6 方括号 --- */
    'hostname': string;
    /** --- 请求地址中的端口，如 8443；未指定时 HTTPS 为 443、HTTP 为 80，不取本机监听端口 --- */
    'hostport': number;
    /** --- 用于生成网址的主机地址，仅省略 HTTPS 的 443 和 HTTP 的 80 端口，如 example.com:443 → example.com；保留其他端口和 IPv6 方括号 --- */
    'hostCanonical': string;
    /**
     * --- 网址的协议与 hostCanonical，如 https://example.com:8443 ---
     * 协议可取自 X-Forwarded-Proto，无有效值时使用实际连接协议；不能用它判断实际 TLS 状态。
     */
    'urlOrigin': string;
    'uri': IUrlParse;

    // --- 服务端用的路径 ---

    'rootPath': string;
    'modPath': string;
    'ctrPath': string;
    'viewPath': string;
    'dataPath': string;
    'wsPath': string;

    // --- 前端用的路径 ---

    'urlBase': string;
    'urlStc': string;
    'urlFull': string;
    'urlStcFull': string;
}

/** --- 虚拟机配置对象 --- */
export interface IVhost {
    readonly 'name'?: string;
    readonly 'domains': string[];
    readonly 'root': string;
    readonly 'remark'?: string;
}

/** --- 上传的文件信息对象 --- */
export interface IPostFile {
    readonly 'name': string;
    readonly 'origin': string;
    readonly 'size': number;
    readonly 'path': string;
}
