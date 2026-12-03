/**
 * --- 内置示例目录路径防护（按真实目标路径检查软链） ---
 */
import * as fsPromises from 'fs/promises';
import * as path from 'path';

/**
 * --- 创建路径守卫：判断给定路径（含符号链接）是否落入指定根目录 ---
 * @param exampleRoot 需保护的根目录
 * @returns 异步校验函数；落入根目录或无法解析真实路径时返回 true
 */
export function createPathGuard(exampleRoot: string): (candidate: string) => Promise<boolean> {
    const normalizedRoot = path.resolve(exampleRoot);
    let root: Promise<string> | undefined;
    return async (candidate: string): Promise<boolean> => {
        root ??= fsPromises.realpath(normalizedRoot).catch(() => normalizedRoot);
        try {
            const relative = path.relative(await root, await fsPromises.realpath(candidate));
            return relative === '' || (relative !== '..' &&
                !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
        }
        catch {
            return true;
        }
    };
}
