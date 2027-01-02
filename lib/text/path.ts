/**
 * --- URL 路径规范化、边界判定与查询串解析 ---
 */

/**
 * --- 规范化 URL 或路径中的 . 与 .. 段，保留协议、域名、查询串和片段 ---
 * @param url 原始 URL 或路径
 * @returns 规范化后的 URL 或路径
 */
export function urlAtom(url: string): string {
    const suffixAt = url.search(/[?#]/);
    const suffix = suffixAt < 0 ? '' : url.slice(suffixAt);
    let path = suffixAt < 0 ? url : url.slice(0, suffixAt);
    const authority = /^(?:[a-z][a-z\d+.-]*:)?\/\/[^/]*/i.exec(path);
    const drive = /^[a-z]:/i.exec(path);
    const prefix = authority?.[0] ?? drive?.[0] ?? '';
    path = path.slice(prefix.length);
    const rooted = path.startsWith('/');
    const segments: string[] = [];
    const parts = path.split('/');
    for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (part === '.') {
            if (i === parts.length - 1) {
                segments.push('');
            }
            continue;
        }
        if (part === '..') {
            while (segments.length > (rooted ? 1 : 0) && segments[segments.length - 1] === '') {
                segments.pop();
            }
            if (segments.length && segments[segments.length - 1] !== '..' && segments[segments.length - 1] !== '') {
                segments.pop();
                if (i === parts.length - 1) {
                    segments.push('');
                }
            }
            else if (!rooted) {
                segments.push('..');
            }
            continue;
        }
        segments.push(part);
    }
    let result = segments.join('/');
    if (rooted && !result.startsWith('/')) {
        result = '/' + result;
    }
    return prefix + result + suffix;
}

/**
 * --- 判断目标 HTTP(S) URL 是否位于基准路径之内（同源且路径匹配） ---
 * @param base 基准 URL（路径通常以 / 结尾）
 * @param target 目标 URL
 * @returns 是否在基准范围内
 */
export function urlWithinHttpBase(base: string, target: string): boolean {
    try {
        const baseUrl = new URL(base);
        const targetUrl = new URL(target);
        if (baseUrl.protocol !== 'http:' && baseUrl.protocol !== 'https:') {
            return false;
        }
        const basePath = baseUrl.pathname.endsWith('/') ? baseUrl.pathname : `${baseUrl.pathname}/`;
        return baseUrl.origin === targetUrl.origin &&
            (targetUrl.pathname === basePath.slice(0, -1) || targetUrl.pathname.startsWith(basePath));
    }
    catch {
        return false;
    }
}

/**
 * --- 解析 URL 查询字符串，重复键合并为数组，避免原型污染 ---
 * @param query 不含前导 ? 的查询字符串
 * @returns 键值对象
 */
export function queryParse(query: string): Record<string, string | string[]> {
    const ret: Record<string, string | string[]> = {};
    const arrayKeys: Record<string, boolean> = {};
    const arr = query.split('&');
    for (const i of arr) {
        if (!i.length) {
            continue;
        }
        const pos = i.indexOf('=');

        let key: string;
        try {
            key = decodeURIComponent((pos === -1 ? i : i.slice(0, pos)).replace(/\+/g, ' '));
        }
        catch {
            key = (pos === -1 ? i : i.slice(0, pos)).replace(/\+/g, ' ');
        }
        let value = '';
        try {
            value = pos === -1 ? '' : decodeURIComponent(i.slice(pos + 1).replace(/\+/g, ' '));
        }
        catch {
            value = pos === -1 ? '' : i.slice(pos + 1).replace(/\+/g, ' ');
        }

        if (Object.hasOwn(arrayKeys, key)) {
            (ret[key] as string[]).push(value);
        }
        else if (!Object.hasOwn(ret, key)) {
            Object.defineProperty(ret, key, {
                'configurable': true,
                'enumerable': true,
                'value': value,
                'writable': true,
            });
        }
        else {
            ret[key] = [ret[key] as string, value];
            Object.defineProperty(arrayKeys, key, {
                'configurable': true,
                'enumerable': true,
                'value': true,
                'writable': true,
            });
        }
    }
    return ret;
}
