/**
 * --- 示例页 updateCode 临时测试目录准备与清理 ---
 */
import * as fs from 'fs/promises';
import * as path from 'path';

/** --- 临时测试目录名前缀 --- */
const PREFIX = 'core-updatecode-';

/** --- 临时测试目录名匹配规则 --- */
const DIRECTORY_PATTERN = /^core-updatecode-[a-zA-Z0-9]{6}$/;

/**
 * --- 在站点 ftmp 目录下创建隔离的 updateCode 测试目录 ---
 * @param root 站点根目录
 * @returns 相对 root 的目录路径（以 / 结尾）；创建失败返回 false
 */
export async function prepare(root: string): Promise<string | false> {
    let directory: string | undefined;
    try {
        const temporary = path.join(root, 'ftmp');
        await fs.mkdir(temporary, { 'recursive': true });
        directory = await fs.mkdtemp(path.join(temporary, PREFIX));
        await fs.mkdir(path.join(directory, 'www'));
        await fs.writeFile(path.join(directory, 'www/lock.txt'), 'Before updateCode test\n', { 'flag': 'wx' });
        return path.relative(root, directory).split(path.sep).join('/') + '/';
    }
    catch {
        if (directory) {
            await fs.rm(directory, { 'recursive': true, 'force': true }).catch(() => {});
        }
        return false;
    }
}

/**
 * --- 清理站点 ftmp 目录下所有 core-updatecode-* 测试目录 ---
 * @param root 站点根目录
 * @returns 清理是否成功
 */
export async function clear(root: string): Promise<boolean> {
    try {
        const temporary = path.join(root, 'ftmp');
        let entries;
        try {
            entries = await fs.readdir(temporary, { 'withFileTypes': true });
        }
        catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
                return true;
            }
            return false;
        }
        for (const entry of entries) {
            if (!entry.isDirectory() || !DIRECTORY_PATTERN.test(entry.name)) {
                continue;
            }
            await fs.rm(path.join(temporary, entry.name), { 'recursive': true, 'force': true });
        }
        return true;
    }
    catch {
        return false;
    }
}
