/**
 * --- 文本脱敏与 BigInt 安全的 JSON 解析/规范化 ---
 */
import type { IJsonObject, JsonValue } from '#kebab/lib/text.js';

/** --- Node 22+ 原生 JSON API（含 source 上下文与 rawJSON），用于 BigInt 无损读写 --- */
const nativeJson = JSON as unknown as {
    parse(text: string, reviver: (key: string, value: unknown, context: { 'source'?: string; }) => unknown): unknown;
    rawJSON(text: string): unknown;
};

// ================
// --- 公开 API ---
// ================

/**
 * --- 将文本中出现的敏感值替换为占位串，可选同时匹配 JSON 转义和 URI 编码形式 ---
 * @param value 待脱敏文本
 * @param secrets 敏感值列表
 * @param replacement 替换后的占位文本
 * @param encoded 是否同时匹配 JSON 转义与 URI 编码后的敏感值
 * @returns 脱敏后的文本
 */
export function redact(value: string, secrets: readonly string[], replacement: string, encoded: boolean): string {
    if (!value || !secrets.length) {
        return value;
    }
    const patterns = new Map<string, number>();
    const add = (text: string, uri: boolean = false): void => {
        if (text.length > value.length) {
            return;
        }
        let pattern = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (uri) {
            pattern = pattern.replace(/%[\dA-F]{2}/g, part => part.replace(/[A-F]/g, hex => `[${hex}${hex.toLowerCase()}]`));
        }
        patterns.set(pattern, text.length);
    };
    for (const secret of new Set(secrets)) {
        if (!secret || secret.length > value.length) {
            continue;
        }
        add(secret);
        if (!encoded) {
            continue;
        }
        const json = JSON.stringify(secret).slice(1, -1);
        if (json !== secret) {
            add(json);
        }
        try {
            const uri = encodeURIComponent(secret);
            if (uri !== secret) {
                add(uri, true);
            }
        }
        catch {
            // --- 孤立代理项无法 URI 编码，保留原文与 JSON 形式匹配 ---
        }
    }
    if (!patterns.size) {
        return value;
    }
    const pattern = [...patterns].sort((a, b) => b[1] - a[1]).map(([text]) => text).join('|');
    return value.replace(new RegExp(pattern, 'g'), () => replacement);
}

/**
 * --- 解析 JSON 字符串，超出安全整数范围的整数自动转为 BigInt ---
 * @param str JSON 字符串
 * @returns 解析结果；解析失败返回 false
 */
export function parseJson<T>(str: string): T | false {
    try {
        return nativeJson.parse(str, (_key, value, context) => {
            if (typeof value === 'number' && !Number.isSafeInteger(value) &&
                context.source !== undefined && /^-?\d+$/.test(context.source)) {
                return BigInt(context.source);
            }
            return value;
        }) as T;
    }
    catch {
        return false;
    }
}

/**
 * --- 序列化为 JSON 字符串，支持将 BigInt 输出为原始整数 ---
 * @param obj 待序列化对象
 * @param space 缩进空格数或字符串
 * @returns JSON 字符串
 */
export function stringifyJson(obj: unknown, space?: string | number): string {
    return JSON.stringify(obj, (_key, value: unknown) => {
        return typeof value === 'bigint' ? nativeJson.rawJSON(value.toString()) : value;
    }, space);
}

/**
 * --- 校验并深拷贝为键名有序的无原型纯 JSON 对象 ---
 * 拒绝非普通对象、循环引用、Symbol 键、访问器属性、非有限数值与数组稀疏属性。
 * @param value 待校验值
 * @returns 规范化后的无原型对象；不合法返回 false
 */
export function normalizeJsonObject(value: unknown): IJsonObject | false {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        return false;
    }
    const copied = copyJson(value, new Set());
    return copied === undefined ? false : copied as IJsonObject;
}

// ================
// --- 内部辅助 ---
// ================

/**
 * --- 递归校验并复制 JSON 值，不合法时返回 undefined ---
 * @param value 当前值
 * @param ancestors 祖先对象集合，用于检测循环引用
 * @returns 合法副本；不合法返回 undefined
 */
function copyJson(value: unknown, ancestors: Set<object>): JsonValue | undefined {
    if (value === null || typeof value === 'string' || typeof value === 'boolean' ||
        (typeof value === 'number' && Number.isFinite(value))) {
        return value;
    }
    if (typeof value !== 'object' || ancestors.has(value)) {
        return undefined;
    }

    const array = Array.isArray(value);
    if (!array) {
        const proto = Object.getPrototypeOf(value);
        if (proto !== null && proto !== Object.prototype) {
            return undefined;
        }
    }
    ancestors.add(value);
    const keys = Reflect.ownKeys(value);
    let result: JsonValue | undefined;
    if (array) {
        if (keys.length !== value.length + 1) {
            ancestors.delete(value);
            return undefined;
        }
        const items: JsonValue[] = [];
        for (let i = 0; i < value.length; ++i) {
            const item = copyProperty(value, i, ancestors);
            if (item === undefined) {
                ancestors.delete(value);
                return undefined;
            }
            items.push(item);
        }
        result = items;
    }
    else {
        const object: IJsonObject = Object.create(null);
        for (const key of keys.sort()) {
            if (typeof key !== 'string') {
                ancestors.delete(value);
                return undefined;
            }
            const item = copyProperty(value, key, ancestors);
            if (item === undefined) {
                ancestors.delete(value);
                return undefined;
            }
            object[key] = item;
        }
        result = object;
    }
    ancestors.delete(value);
    return result;
}

/**
 * --- 读取并复制对象上的可枚举数据属性，拒绝访问器或不可枚举属性 ---
 * @param object 目标对象
 * @param key 属性键
 * @param ancestors 祖先对象集合
 * @returns 属性值副本；不合法返回 undefined
 */
function copyProperty(object: object, key: PropertyKey, ancestors: Set<object>): JsonValue | undefined {
    const prop = Object.getOwnPropertyDescriptor(object, key);
    if (!prop?.enumerable || !Object.hasOwn(prop, 'value')) {
        return undefined;
    }
    return copyJson(prop.value, ancestors);
}
