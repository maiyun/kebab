/**
 * --- 兼容旧版 net 模块，统一由 lib/undici 承接实现 ---
 */
// --- 库和定义 ---
import type * as kebab from '#kebab/index.js';
import * as lUndici from '#kebab/lib/undici.js';

// --- 类型 ---

/** --- 请求的传入参数选项 --- */
export type IRequestOptions = lUndici.IRequestOptions;

/** --- 正向代理请求的传入参数选项 --- */
export type IMproxyOptions = lUndici.IMproxyOptions;

/** --- 反向代理请求的传入参数选项 --- */
export type IRproxyOptions = lUndici.IRproxyOptions;

/** --- http headers（保留旧版可选 http-version 字段兼容类型检查） --- */
export type THttpHeaders = lUndici.THttpHeaders & {
    'http-version'?: '1.1' | '2.0';
};

// --- 公开 API ---

export {
    open,
    get,
    post,
    postJson,
    fetch,
    request,
    getFormData,
    mproxy,
    mproxyData,
    rproxy,
    filterProxyHeaders as filterHeaders,
} from '#kebab/lib/undici.js';

/**
 * --- 发起 JSON 请求并解析 JSON 响应 ---
 * @param u 网址
 * @param data 数据
 * @param opt 选项
 * @returns JSON 数据，请求失败或解析失败时返回 null
 */
export async function postJsonResponseJson(
    u: string,
    data: kebab.Json[] | Record<string, kebab.Json>,
    opt: IRequestOptions = {}
): Promise<kebab.Json | null> {
    const json = await lUndici.postJsonResponseJson(u, data, opt);
    if (!json) {
        return null;
    }
    return json;
}

/**
 * --- 发起 POST 请求并解析 JSON 响应 ---
 * @param u 网址
 * @param data 数据
 * @param opt 选项
 * @returns JSON 数据，请求失败或解析失败时返回 null
 */
export async function postResponseJson(
    u: string,
    data: Record<string, kebab.Json>,
    opt: IRequestOptions = {}
): Promise<kebab.Json | null> {
    const json = await lUndici.postResponseJson(u, data, opt);
    if (!json) {
        return null;
    }
    return json;
}

/**
 * --- 发起 GET 请求并解析 JSON 响应 ---
 * @param u 网址
 * @param opt 选项
 * @returns JSON 数据，请求失败或解析失败时返回 null
 */
export async function getResponseJson(
    u: string,
    opt: IRequestOptions = {}
): Promise<kebab.Json | null> {
    const json = await lUndici.getResponseJson(u, opt);
    if (!json) {
        return null;
    }
    return json;
}
