/**
 * Project: Kebab, User: JianSuoQiYue
 * Date: 2026-12-08
 * --- 日志聚合缓冲写入器，减少高频 mkdir 与文件开关开销 ---
 */

// --- 库和定义 ---
import * as lFs from '#kebab/lib/fs.js';

// ================
// --- 内部常量 ---
// ================

/** --- 定时刷盘间隔（ms） --- */
const FLUSH_INTERVAL_MS = 200;

/** --- 单文件达到该字节数时立即刷盘 --- */
const FLUSH_SIZE_BYTES = 64 * 1024;

/** --- 单文件累积该条数时立即刷盘 --- */
const FLUSH_CHUNK_COUNT = 200;

/** --- 已验证目录与 CSV 文件缓存上限，防止长期运行无限增长 --- */
const CACHE_LIMIT = 512;

/** --- CSV 日志表头 --- */
const CSV_HEADER = 'TIME,UNIX,URL,USER_AGENT,REALIP,CFIP,XIP,OS,PROCESS,MESSAGE\n';

/** --- 单个日志文件的待写缓冲 --- */
interface ILogBuffer {
    /** --- 日志所在目录（以 / 结尾） --- */
    'dir': string;
    /** --- 待追加的日志行 --- */
    'chunks': string[];
    /** --- 估算字节长度 --- */
    'bytes': number;
    /** --- 是否为 CSV 格式 --- */
    'isCsv': boolean;
}

// ================
// --- 内部状态 ---
// ================

/** --- 按文件绝对路径聚合的待写队列 --- */
const buffers = new Map<string, ILogBuffer>();

/** --- 已确认存在的日志目录缓存 --- */
const knownDirs = new Set<string>();

/** --- 已确认写入过表头的 CSV 文件缓存 --- */
const knownCsvFiles = new Set<string>();

/** --- 周期刷盘定时器 --- */
let flushTimer: NodeJS.Timeout | null = null;

/** --- 串行刷盘链，避免同一文件并发写入或重复写 CSV 表头 --- */
let flushChain: Promise<void> = Promise.resolve();

/** --- 写盘失败时的错误输出回调 --- */
let errorReporter: (msg: string, err: unknown) => void = () => {
    // --- 默认静默，由 core.ts 注入 display ---
};

// ================
// --- 公开 API ---
// ================

/**
 * --- 设置写盘失败时的错误上报函数 ---
 * @param reporter 上报函数
 */
export function setErrorReporter(reporter: (msg: string, err: unknown) => void): void {
    errorReporter = reporter;
}

/**
 * --- 将单条日志加入缓冲队列，满足阈值或超时后批量追加写盘 ---
 * @param dir 日志目录路径（以 / 结尾）
 * @param filePath 日志文件完整路径
 * @param line 已格式化的单行日志（含末尾换行符）
 * @param isCsv 是否为 CSV 格式
 */
export function enqueue(dir: string, filePath: string, line: string, isCsv: boolean): void {
    let item = buffers.get(filePath);
    if (!item) {
        item = {
            'dir': dir,
            'chunks': [],
            'bytes': 0,
            'isCsv': isCsv,
        };
        buffers.set(filePath, item);
    }
    item.chunks.push(line);
    item.bytes += line.length;
    if (item.bytes >= FLUSH_SIZE_BYTES || item.chunks.length >= FLUSH_CHUNK_COUNT) {
        triggerFlush();
        return;
    }
    if (!flushTimer) {
        flushTimer = setTimeout(() => {
            flushTimer = null;
            triggerFlush();
        }, FLUSH_INTERVAL_MS);
        flushTimer.unref();
    }
}

/**
 * --- 立即将当前所有缓冲日志刷入磁盘并等待落盘完成 ---
 * @returns 所有已入队日志写盘后完成
 */
export function flush(): Promise<void> {
    if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
    }
    triggerFlush();
    return flushChain;
}

/**
 * --- 清空目录与 CSV 表头缓存（主要用于测试或外部清理后重置状态） ---
 */
export function resetCache(): void {
    knownDirs.clear();
    knownCsvFiles.clear();
}

// ================
// --- 内部辅助 ---
// ================

/**
 * --- 记录已存在的缓存项，超限时淘汰最早记录 ---
 * @param cache 目标集合
 * @param value 路径
 */
function remember(cache: Set<string>, value: string): void {
    if (cache.has(value)) {
        return;
    }
    if (cache.size >= CACHE_LIMIT) {
        const oldest = cache.values().next().value;
        if (oldest !== undefined) {
            cache.delete(oldest);
        }
    }
    cache.add(value);
}

/**
 * --- 取走当前待写快照并追加到串行刷盘链 ---
 */
function triggerFlush(): void {
    if (!buffers.size) {
        return;
    }
    const batch = Array.from(buffers.entries());
    buffers.clear();
    flushChain = flushChain.then(async () => {
        for (const [filePath, item] of batch) {
            try {
                await writeBatch(filePath, item);
            }
            catch (e: unknown) {
                errorReporter('[CORE] [log]', e);
            }
        }
    });
}

/**
 * --- 将单个文件的聚合日志批量写入磁盘，目录失效时自动重建并重试一次 ---
 * @param filePath 日志文件完整路径
 * @param item 聚合缓冲项
 */
async function writeBatch(filePath: string, item: ILogBuffer): Promise<void> {
    const content = item.chunks.join('');
    if (await writeOnce(filePath, item.dir, content, item.isCsv)) {
        return;
    }
    // --- 目录或文件可能在运行期间被外部清理，失效缓存后重建目录重试一次 ---
    knownDirs.delete(item.dir);
    knownCsvFiles.delete(filePath);
    await writeOnce(filePath, item.dir, content, item.isCsv);
}

/**
 * --- 单次批量追加写入 ---
 * @param filePath 日志文件完整路径
 * @param dir 日志目录路径
 * @param content 合并后的日志内容
 * @param isCsv 是否为 CSV 格式
 * @returns 是否写入成功
 */
async function writeOnce(filePath: string, dir: string, content: string, isCsv: boolean): Promise<boolean> {
    if (!knownDirs.has(dir)) {
        const created = await lFs.mkdir(dir, 0o750);
        if (!created) {
            return false;
        }
        remember(knownDirs, dir);
    }
    let payload = content;
    if (isCsv && !knownCsvFiles.has(filePath)) {
        if (!await lFs.isFile(filePath)) {
            payload = CSV_HEADER + content;
        }
        remember(knownCsvFiles, filePath);
    }
    return lFs.putContent(filePath, payload, {
        'encoding': 'utf8',
        'mode': 0o640,
        'flag': 'a',
    });
}
