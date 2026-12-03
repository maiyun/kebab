/**
 * --- Master 虚拟主机配置校验与原子替换 ---
 */
import * as fs from 'fs/promises';
import type { Stats } from 'fs';
import * as path from 'path';
import * as lText from '#kebab/lib/text.js';

/** --- 串行化替换队列，避免并发写入互相覆盖 --- */
let pending: Promise<string> = Promise.resolve('Done');

// ================
// --- 公开 API ---
// ================

/**
 * --- 校验非空 vhost 文件集合：仅直接 .json 文件名，不允许路径或大小写重名 ---
 * 每份 JSON 为 IVhost 或其数组：domains 为字符串数组，root 为字符串，name/remark 可选字符串。
 * @param files POST 中的文件集合
 * @returns true 表示所有文件可写入；false 表示整批拒绝，不修改旧配置
 */
export function isFiles(files: unknown): files is Record<string, string> {
    if (!files || typeof files !== 'object' || Array.isArray(files)) {
        return false;
    }
    const entries = Object.entries(files);
    if (!entries.length) {
        return false;
    }
    const names = new Set<string>();
    for (const [name, content] of entries) {
        if (!name.endsWith('.json') || /[/\\\0:]/.test(name) || names.has(name.toLowerCase()) || typeof content !== 'string') {
            return false;
        }
        names.add(name.toLowerCase());
        const config = lText.parseJson<unknown>(content);
        const list = Array.isArray(config) ? config : [config];
        for (const item of list) {
            if (!item || typeof item !== 'object' || Array.isArray(item)) {
                return false;
            }
            const vhost = item as Record<string, unknown>;
            if (
                !Array.isArray(vhost['domains']) || vhost['domains'].some(domain => typeof domain !== 'string') ||
                typeof vhost['root'] !== 'string' ||
                (vhost['name'] !== undefined && typeof vhost['name'] !== 'string') ||
                (vhost['remark'] !== undefined && typeof vhost['remark'] !== 'string')
            ) {
                return false;
            }
        }
    }
    return true;
}

/**
 * --- 串行替换 vhost 目录；先写临时目录，切换失败时恢复旧目录 ---
 * @param directory 固定的 vhost 目录
 * @param files 已通过校验的文件名与 JSON 原文
 * @param report 记录替换、恢复或临时目录清理失败
 * @returns 成功返回 Done；失败返回错误信息，恢复失败时包含备份目录
 */
export function replace(
    directory: string, files: Record<string, string>, report: (message: string, error: unknown) => void
): Promise<string> {
    pending = pending.catch(() => '').then(() => replaceOnce(path.resolve(directory), files, report));
    return pending;
}

// ================
// --- 内部辅助 ---
// ================

/**
 * --- 执行单次 vhost 目录替换，失败时回滚旧目录并清理临时目录 ---
 * @param directory 解析后的绝对 vhost 目录路径
 * @param files 已通过校验的文件名与 JSON 原文
 * @param report 异常日志回调
 * @returns 执行结果消息
 */
async function replaceOnce(
    directory: string, files: Record<string, string>, report: (message: string, error: unknown) => void
): Promise<string> {
    let temporary = '';
    let moved = false;
    let committed = false;
    let preserveBackup = false;
    try {
        let current: Stats | undefined;
        try {
            current = await fs.lstat(directory);
        }
        catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
                report('Directory replacement failed.', error);
                return 'Failed to replace vhost directory';
            }
        }
        if (current && !current.isDirectory()) {
            return 'Invalid vhost directory';
        }
        temporary = await fs.mkdtemp(path.join(path.dirname(directory), '.vhost-'));
        const staged = path.join(temporary, 'new');
        const backup = path.join(temporary, 'old');
        await fs.mkdir(staged, { 'mode': current ? current.mode & 0o777 : 0o755 });
        for (const [name, content] of Object.entries(files)) {
            await fs.writeFile(path.join(staged, name), content, { 'encoding': 'utf8', 'flag': 'wx' });
        }
        if (current) {
            await fs.rename(directory, backup);
            moved = true;
        }
        await fs.rename(staged, directory);
        committed = true;
        return 'Done';
    }
    catch (error) {
        report('Directory replacement failed.', error);
        if (moved && !committed) {
            try {
                await fs.rename(path.join(temporary, 'old'), directory);
            }
            catch (restoreError) {
                preserveBackup = true;
                report('Directory restore failed.', restoreError);
                return `Failed to restore vhost directory; backup: ${path.join(temporary, 'old')}`;
            }
        }
        return 'Failed to replace vhost directory';
    }
    finally {
        if (temporary && !preserveBackup) {
            try {
                await fs.rm(temporary, { 'recursive': true, 'force': true });
            }
            catch (error) {
                report(`Temporary directory cleanup failed: ${temporary}`, error);
            }
        }
    }
}
