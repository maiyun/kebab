/**
 * Project: Kebab, User: JianSuoQiYue
 * --- SQL 特殊参数的运行时包装与序列化 ---
 */
import * as kebab from '#kebab/index.js';
import * as lText from '#kebab/lib/text.js';

/** --- JSON 参数的内部标记，不污染原始对象，也不会参与 JSON 序列化 --- */
const jsonValueSymbol: unique symbol = Symbol('kebab.sql.json');

/** --- 向量参数的内部标记，不污染原始数组 --- */
const vectorValueSymbol: unique symbol = Symbol('kebab.sql.vector');

/** --- 延迟到数据库边界序列化的 JSON 参数 --- */
export interface IJsonValue<T> {
    readonly [jsonValueSymbol]: true;
    readonly 'value': T;
}

/** --- 延迟到数据库边界序列化的 pgvector 向量参数 --- */
export interface IVectorValue {
    readonly [vectorValueSymbol]: true;
    readonly 'value': number[];
}

/**
 * --- 创建延迟序列化的 JSON 参数 ---
 * @param value 原始 JSON 值
 * @returns JSON 包装值
 */
export function json<T>(value: T): IJsonValue<T> {
    return {
        [jsonValueSymbol]: true,
        'value': value,
    };
}

/**
 * --- 判断是否为 JSON 包装值 ---
 * @param value 待判断的值
 * @returns 是否为 JSON 包装值
 */
export function isJson(value: unknown): value is IJsonValue<unknown> {
    return value !== null && typeof value === 'object' &&
        !!(value as IJsonValue<unknown>)[jsonValueSymbol];
}

/**
 * --- 获取 JSON 包装值内的原始值；普通值保持不变 ---
 * @param value 待解包的值
 * @returns 原始值
 */
export function unwrapJson<T>(value: T): T {
    return (isJson(value) ? value.value : value) as T;
}

/**
 * --- 创建延迟序列化的 pgvector 向量参数 ---
 * @param value 数值向量数组
 * @returns 向量包装值
 */
export function vector(value: number[]): IVectorValue {
    return {
        [vectorValueSymbol]: true,
        'value': value,
    };
}

/**
 * --- 判断是否为向量包装值 ---
 * @param value 待判断的值
 * @returns 是否为向量包装值
 */
export function isVector(value: unknown): value is IVectorValue {
    return value !== null && typeof value === 'object' &&
        !!(value as IVectorValue)[vectorValueSymbol];
}

/**
 * --- 获取向量包装值内的原始数组；普通值保持不变 ---
 * @param value 待解包的值
 * @returns 原始值
 */
export function unwrapVector<T>(value: T): T {
    return (isVector(value) ? value.value : value) as T;
}

/**
 * --- 校验并序列化数值向量为 pgvector 文本格式，如 [0.1,0.2] ---
 * @param value 待序列化的向量数组
 * @returns 合法时返回 pgvector 文本字符串，否则返回 null
 */
export function serializeVector(value: unknown): string | null {
    if (!Array.isArray(value) || value.length === 0) {
        return null;
    }
    for (const item of value) {
        if (typeof item !== 'number' || !Number.isFinite(item)) {
            return null;
        }
    }
    return `[${value.join(',')}]`;
}

/**
 * --- 将 pgvector 文本格式或数值数组解析为 number[] ---
 * @param value 数据库返回的向量字符串或已有数值数组
 * @returns 合法向量数组，非合法向量或空值返回 null
 */
export function parseVector(value: unknown): number[] | null {
    if (Array.isArray(value)) {
        if (value.length === 0) {
            return null;
        }
        const list: number[] = new Array(value.length);
        for (let i = 0; i < value.length; ++i) {
            const item = value[i];
            if (typeof item !== 'number' || !Number.isFinite(item)) {
                return null;
            }
            list[i] = item;
        }
        return list;
    }
    if (typeof value !== 'string') {
        return null;
    }
    const text = value.trim();
    if (text.length < 3 || !text.startsWith('[') || !text.endsWith(']')) {
        return null;
    }
    const parts = text.slice(1, -1).split(',');
    const list: number[] = new Array(parts.length);
    for (let i = 0; i < parts.length; ++i) {
        const item = parts[i].trim();
        if (!item) {
            return null;
        }
        const num = Number(item);
        if (!Number.isFinite(num)) {
            return null;
        }
        list[i] = num;
    }
    return list;
}

/**
 * --- 将单个 SQL 参数转换为数据库驱动可识别的值 ---
 * @param value SQL 参数
 * @returns 序列化后的数据库参数
 */
export function serialize(value: kebab.Json): kebab.Json {
    if (isJson(value)) {
        return lText.stringifyJson(value.value);
    }
    if (isVector(value)) {
        return serializeVector(value.value);
    }
    return value;
}

/**
 * --- 在进入数据库驱动前序列化特殊参数，不修改调用方数组 ---
 * @param values SQL 参数列表
 * @returns 可直接交给数据库驱动的参数列表
 */
export function serializeList(values?: kebab.DbValue[]): kebab.DbValue[] | undefined {
    if (!values) {
        return undefined;
    }
    let serialized: kebab.DbValue[] | undefined;
    for (let i = 0; i < values.length; ++i) {
        const value = values[i];
        if (!isJson(value) && !isVector(value)) {
            continue;
        }
        serialized ??= [...values];
        serialized[i] = serialize(value);
    }
    return serialized ?? values;
}
