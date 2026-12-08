/**
 * Project: Kebab, User: JianSuoQiYue
 * Date: 2026-12-08
 * --- Master 定时日志清理：按类型分级按天清理普通日志，按天数与容量上限清理 monitor 诊断目录 ---
 */

// --- 系统 ---
import * as fs from 'fs/promises';
import * as path from 'path';
import type { Dirent } from 'fs';
// --- 库和定义 ---
import * as lTime from '#kebab/lib/time.js';
import type { ILogRetentionConfig } from '#kebab/lib/core.js';

// ================
// --- 公开类型 ---
// ================

/** --- 单次日志清理统计结果 --- */
export interface ILogCleanResult {
    /** --- 已删除的过期日期目录数（含普通日志与 monitor） --- */
    'removedDirs': number;
    /** --- 因超出容量上限而淘汰的 monitor 事件目录数 --- */
    'removedMonitorEvents': number;
    /** --- 淘汰 monitor 事件释放的字节数 --- */
    'freedMonitorBytes': number;
}

// ================
// --- 内部常量 ---
// ================

/** --- 默认保留策略 --- */
export const DEFAULT_RETENTION = {
    'visitDays': 14,
    'defaultDays': 30,
    'monitorDays': 14,
    'monitorMaxMb': 1024,
    'intervalHours': 12,
};

/** --- 绝对禁止清理的顶层保留目录 --- */
const PROTECTED_DIRS = new Set(['cron']);

/** --- 四位年份目录正则 --- */
const YEAR_PATTERN = /^\d{4}$/;

/** --- 两位月份/日期目录正则 --- */
const TWO_DIGIT_PATTERN = /^\d{2}$/;

/** --- 一天的毫秒数 --- */
const DAY_MS = 86_400_000;

// ================
// --- 公开 API ---
// ================

/**
 * --- 解析并归一化清理间隔（毫秒），至少 1 小时 ---
 * @param config 清理策略配置
 * @returns 清理间隔毫秒数；返回 0 表示已关闭清理
 */
export function getCleanIntervalMs(config?: ILogRetentionConfig | false): number {
    if (config === false) {
        return 0;
    }
    const raw = config?.intervalHours ?? DEFAULT_RETENTION.intervalHours;
    if (!Number.isFinite(raw) || raw <= 0) {
        return DEFAULT_RETENTION.intervalHours * 3_600_000;
    }
    return Math.max(1, raw) * 3_600_000;
}

/**
 * --- 扫描并清理指定 log 根目录下的过期日志与超限 monitor 诊断目录 ---
 * 跳过 cron 持久化状态目录、隐藏目录及所有符号链接；清理过期日期目录后顺手删除空的月/年父目录。
 * @param logRoot 日志根目录绝对路径（如 kebab.LOG_CWD）
 * @param config 保留策略，传入 false 时跳过清理
 * @param now 基准时间，默认当前时间
 * @returns 本次清理的目录数与释放字节数
 */
export async function cleanLogs(
    logRoot: string,
    config?: ILogRetentionConfig | false,
    now: Date = new Date()
): Promise<ILogCleanResult> {
    const result: ILogCleanResult = {
        'removedDirs': 0,
        'removedMonitorEvents': 0,
        'freedMonitorBytes': 0,
    };
    if (config === false) {
        return result;
    }

    // --- 校验日志根目录存在且不是符号链接 ---
    const rootPath = path.resolve(logRoot);
    try {
        const stat = await fs.lstat(rootPath);
        if (!stat.isDirectory() || stat.isSymbolicLink()) {
            return result;
        }
    }
    catch {
        return result;
    }

    const visitDays = normalizeNonNegativeInt(config?.visitDays, DEFAULT_RETENTION.visitDays);
    const defaultDays = normalizeNonNegativeInt(config?.defaultDays, DEFAULT_RETENTION.defaultDays);
    const monitorDays = normalizeNonNegativeInt(config?.monitorDays, DEFAULT_RETENTION.monitorDays);
    const monitorMaxMb = normalizeNonNegativeInt(config?.monitorMaxMb, DEFAULT_RETENTION.monitorMaxMb);

    let entries: Dirent[];
    try {
        entries = await fs.readdir(rootPath, { 'withFileTypes': true });
    }
    catch {
        return result;
    }

    for (const entry of entries) {
        if (!entry.isDirectory() || entry.isSymbolicLink()) {
            continue;
        }
        if (entry.name.startsWith('.') || PROTECTED_DIRS.has(entry.name)) {
            continue;
        }
        const subPath = path.join(rootPath, entry.name);
        if (entry.name === 'monitor') {
            await cleanMonitorDir(subPath, monitorDays, monitorMaxMb, now, result);
            continue;
        }
        const keepDays = entry.name.endsWith('-visit') ? visitDays : defaultDays;
        if (keepDays <= 0) {
            continue;
        }
        const cutoff = formatCutoffDate(now, keepDays);
        result.removedDirs += await cleanDateTree(subPath, cutoff);
    }

    return result;
}

// ================
// --- 内部辅助 ---
// ================

/**
 * --- 将配置项转为非负整数，非法值回退默认值 ---
 * @param value 配置值
 * @param fallback 默认值
 * @returns 非负整数
 */
function normalizeNonNegativeInt(value: unknown, fallback: number): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        return fallback;
    }
    return Math.trunc(value);
}

/**
 * --- 计算截止日期字符串（YYYY-MM-DD），严格早于该日期的目录会被清理 ---
 * @param now 基准时间
 * @param keepDays 保留天数
 * @returns YYYY-MM-DD 格式字符串
 */
function formatCutoffDate(now: Date, keepDays: number): string {
    const cutoffDate = new Date(now.getTime() - keepDays * DAY_MS);
    return lTime.format(null, 'Y-m-d', cutoffDate);
}

/**
 * --- 清理 YYYY/MM/DD 分层目录中早于截止日期的日期目录，并移除空的月/年目录 ---
 * @param baseDir 分类日志目录（如 log/example.com-visit）
 * @param cutoffDate 截止日期（YYYY-MM-DD）
 * @returns 删除的日期目录数
 */
async function cleanDateTree(baseDir: string, cutoffDate: string): Promise<number> {
    let removed = 0;
    const years = await readSafeDirs(baseDir, YEAR_PATTERN);
    for (const year of years) {
        const yearPath = path.join(baseDir, year);
        const months = await readSafeDirs(yearPath, TWO_DIGIT_PATTERN);
        for (const month of months) {
            const monthPath = path.join(yearPath, month);
            const days = await readSafeDirs(monthPath, TWO_DIGIT_PATTERN);
            for (const day of days) {
                const dateStr = `${year}-${month}-${day}`;
                if (dateStr >= cutoffDate) {
                    continue;
                }
                const dayPath = path.join(monthPath, day);
                if (await removeSafeDir(dayPath)) {
                    ++removed;
                }
            }
            await tryRemoveEmptyDir(monthPath);
        }
        await tryRemoveEmptyDir(yearPath);
    }
    return removed;
}

/**
 * --- 清理 log/monitor：先按天删除过期日期目录，再按总容量上限从旧到新淘汰事件目录 ---
 * @param monitorDir log/monitor 绝对路径
 * @param keepDays 保留天数，0 表示不按天清理
 * @param maxMb 容量上限（MB），0 表示不按容量清理
 * @param now 基准时间
 * @param result 汇总结果对象
 */
async function cleanMonitorDir(
    monitorDir: string,
    keepDays: number,
    maxMb: number,
    now: Date,
    result: ILogCleanResult
): Promise<void> {
    if (keepDays > 0) {
        const cutoff = formatCutoffDate(now, keepDays);
        result.removedDirs += await cleanDateTree(monitorDir, cutoff);
    }
    if (maxMb <= 0) {
        return;
    }

    const maxBytes = maxMb * 1024 * 1024;
    const events: Array<{
        'sortKey': string;
        'eventPath': string;
        'dayPath': string;
        'monthPath': string;
        'yearPath': string;
        'bytes': number;
    }> = [];
    let totalBytes = 0;

    const years = await readSafeDirs(monitorDir, YEAR_PATTERN);
    for (const year of years) {
        const yearPath = path.join(monitorDir, year);
        const months = await readSafeDirs(yearPath, TWO_DIGIT_PATTERN);
        for (const month of months) {
            const monthPath = path.join(yearPath, month);
            const days = await readSafeDirs(monthPath, TWO_DIGIT_PATTERN);
            for (const day of days) {
                const dayPath = path.join(monthPath, day);
                const eventNames = await readSafeDirs(dayPath);
                for (const eventName of eventNames) {
                    const eventPath = path.join(dayPath, eventName);
                    const bytes = await calcDirSize(eventPath);
                    totalBytes += bytes;
                    events.push({
                        'sortKey': `${year}/${month}/${day}/${eventName}`,
                        'eventPath': eventPath,
                        'dayPath': dayPath,
                        'monthPath': monthPath,
                        'yearPath': yearPath,
                        'bytes': bytes,
                    });
                }
            }
        }
    }

    if (totalBytes <= maxBytes) {
        return;
    }

    events.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
    for (const item of events) {
        if (totalBytes <= maxBytes) {
            break;
        }
        if (await removeSafeDir(item.eventPath)) {
            totalBytes -= item.bytes;
            ++result.removedMonitorEvents;
            result.freedMonitorBytes += item.bytes;
            await tryRemoveEmptyDir(item.dayPath);
            await tryRemoveEmptyDir(item.monthPath);
            await tryRemoveEmptyDir(item.yearPath);
        }
    }
}

/**
 * --- 列出指定目录下符合命名规则的非符号链接子目录名 ---
 * @param dir 目标目录
 * @param pattern 可选名称正则
 * @returns 子目录名列表
 */
async function readSafeDirs(dir: string, pattern?: RegExp): Promise<string[]> {
    let entries: Dirent[];
    try {
        entries = await fs.readdir(dir, { 'withFileTypes': true });
    }
    catch {
        return [];
    }
    const names: string[] = [];
    for (const entry of entries) {
        if (!entry.isDirectory() || entry.isSymbolicLink()) {
            continue;
        }
        if (pattern && !pattern.test(entry.name)) {
            continue;
        }
        names.push(entry.name);
    }
    return names;
}

/**
 * --- 统计目录内所有普通文件的总字节数（不跟随符号链接） ---
 * @param dir 目标目录
 * @returns 总字节数
 */
async function calcDirSize(dir: string): Promise<number> {
    let total = 0;
    let entries: Dirent[];
    try {
        entries = await fs.readdir(dir, { 'withFileTypes': true });
    }
    catch {
        return 0;
    }
    for (const entry of entries) {
        if (entry.isSymbolicLink()) {
            continue;
        }
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            total += await calcDirSize(full);
            continue;
        }
        if (!entry.isFile()) {
            continue;
        }
        try {
            const stat = await fs.lstat(full);
            if (stat.isFile() && !stat.isSymbolicLink()) {
                total += stat.size;
            }
        }
        catch {
            // --- 文件可能已被并发移除 ---
        }
    }
    return total;
}

/**
 * --- 确认目标为真实目录（非符号链接）后递归删除 ---
 * @param target 目标目录
 * @returns 是否成功删除
 */
async function removeSafeDir(target: string): Promise<boolean> {
    try {
        const stat = await fs.lstat(target);
        if (!stat.isDirectory() || stat.isSymbolicLink()) {
            return false;
        }
        await fs.rm(target, { 'recursive': true, 'force': true });
        return true;
    }
    catch {
        return false;
    }
}

/**
 * --- 仅当目录为空时移除，非空或不存在时静默跳过 ---
 * @param dir 目标目录
 */
async function tryRemoveEmptyDir(dir: string): Promise<void> {
    try {
        await fs.rmdir(dir);
    }
    catch {
        // --- 非空或已不存在，无需处理 ---
    }
}
