import * as nodePath from 'node:path';
import * as lFs from '#kebab/lib/fs.js';
import * as lText from '#kebab/lib/text.js';

// ================
// --- 公开类型 ---
// ================

/** --- 单个语种与基准语种之间的不一致明细 --- */
export interface ILocaleInconsistency {
    'file': string;
    'missingKeys': string[];
    'extraKeys': string[];
    'emptyKeys': string[];
    'placeholderMismatches': Array<{
        'key': string;
        'expected': number;
        'actual': number;
    }>;
}

/** --- Kebab 语言包完整检查报告 --- */
export interface ILocaleCheckReport {
    'ok': boolean;
    'localeDir': string;
    'baseLang': string;
    'scannedFiles': number;
    'usedKeys': string[];
    'baseKeys': string[];
    /** --- 语言包里有但代码未静态引用的 key --- */
    'more': string[];
    /** --- 代码里用了但基准语言包缺失的 key --- */
    'less': string[];
    /** --- 同目录多语种文件之间的一致性差异 --- */
    'inconsistent': ILocaleInconsistency[];
    /** --- JSON 解析失败的文件列表 --- */
    'invalidFiles': string[];
}

// ================
// --- 内部常量 ---
// ================

/** --- 默认跳过的目录名（不扫描依赖、测试与 ClickGo 独立前端） --- */
const SKIP_DIR_NAMES = new Set(['node_modules', '.git', 'abox', 'dist', '.next']);

/** --- 支持扫描的 Kebab 服务端与 React SSR 源码扩展名 --- */
const SOURCE_EXTS = ['.ts', '.tsx', '.jsx', '.ejs'];

/** --- 直接字面量调用：l('key') / _l('key') / this._l('key') / props._l('key') --- */
const DIRECT_CALL_RE = /(?:^|[^a-zA-Z0-9_$])(?:(?:this|props)\.)?_?l\s*\(\s*(['"])([^'"\r\n]+)\1/g;

/** --- 三元表达式调用：l(cond ? 'a' : 'b') / _l(cond ? 'a' : 'b') --- */
const TERNARY_CALL_RE = new RegExp(
    '(?:^|[^a-zA-Z0-9_$])(?:(?:this|props)\\.)?_?l\\s*\\([^()\\r\\n]*?\\?\\s*' +
    '([\'"`])([^\'"`\\r\\n]+)\\1\\s*:\\s*([\'"`])([^\'"`\\r\\n]+)\\3',
    'g'
);

// =================
// --- 公开 API ---
// =================

/**
 * --- 递归剥离注释并提取单文件中的全部 Kebab 语言键 ---
 * @param content 源码内容
 * @param ext 文件扩展名（.ts / .tsx / .jsx / .ejs）
 * @returns 提取到的去重 key 列表
 */
export function extractKebabLocaleKeys(content: string, ext: string): string[] {
    let source = content;
    if (ext === '.ejs') {
        const blocks = content.match(/<%[\s\S]*?%>/g);
        if (!blocks) {
            return [];
        }
        source = blocks.join('\n');
    }
    // --- 移除块注释与行注释（保留 URL 中的 ://） ---
    source = source.replace(/\/\*[\s\S]*?\*\//g, '');
    source = source.replace(/(^|[^:])\/\/.*/g, '$1');

    const keys = new Set<string>();
    for (const m of source.matchAll(DIRECT_CALL_RE)) {
        keys.add(m[2]);
    }
    for (const m of source.matchAll(TERNARY_CALL_RE)) {
        keys.add(m[2]);
        keys.add(m[4]);
    }
    return Array.from(keys);
}

/**
 * --- 检查 Kebab 项目的语言包完整性（少了、多了、多语种不一致） ---
 * 支持 `-l data/locale/sc`（指定基准语种前缀）或 `-l data/locale`（目录模式）。
 * @param localeArg 语言包目录或基准语种前缀路径
 * @param dirPath 待扫描的 Kebab 站点/代码目录
 * @returns 结构化检查报告
 */
export async function checkKebabLocale(
    localeArg: string,
    dirPath: string
): Promise<ILocaleCheckReport> {
    const resolvedArg = nodePath.resolve(localeArg);
    let localeDir = '';
    let baseLang = '';
    if (await lFs.isDir(resolvedArg)) {
        localeDir = resolvedArg;
    }
    else {
        localeDir = nodePath.dirname(resolvedArg);
        baseLang = nodePath.basename(resolvedArg).replace(/\.json$/i, '').split('.')[0] ?? '';
    }

    const invalidFiles: string[] = [];
    // --- 按命名空间分组（如 default / admin）：ns -> lang -> Map<key, string> ---
    const byNamespace = new Map<string, Map<string, Map<string, string>>>();
    const langSet = new Set<string>();

    if (await lFs.isDir(localeDir)) {
        const entries = await lFs.readDir(localeDir);
        for (const entry of entries) {
            if (!entry.isFile() || !entry.name.endsWith('.json')) {
                continue;
            }
            const parsedName = parseLocaleFileName(entry.name);
            if (!parsedName) {
                continue;
            }
            const fullPath = nodePath.join(localeDir, entry.name);
            const raw = await lFs.getContent(fullPath, 'utf8');
            if (!raw) {
                invalidFiles.push(entry.name);
                continue;
            }
            const obj = lText.parseJson<Record<string, unknown>>(raw);
            if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
                invalidFiles.push(entry.name);
                continue;
            }
            const flat = new Map<string, string>();
            flattenLocaleObject(obj, '', flat);
            langSet.add(parsedName.lang);
            let nsMap = byNamespace.get(parsedName.ns);
            if (!nsMap) {
                nsMap = new Map();
                byNamespace.set(parsedName.ns, nsMap);
            }
            nsMap.set(parsedName.lang, flat);
        }
    }

    const langs = Array.from(langSet).sort();
    if (!baseLang || !langSet.has(baseLang)) {
        baseLang = langSet.has('sc') ? 'sc' : (langSet.has('en') ? 'en' : (langs[0] ?? ''));
    }

    // --- 合并基准语种的全部命名空间键，用于与代码引用比对 ---
    const baseKeySet = new Set<string>();
    const inconsistent: ILocaleInconsistency[] = [];

    for (const [ns, langMap] of byNamespace.entries()) {
        const baseMap = langMap.get(baseLang) ?? new Map<string, string>();
        for (const k of baseMap.keys()) {
            baseKeySet.add(k);
        }
        for (const [lang, targetMap] of langMap.entries()) {
            const fileName = ns ? `${lang}.${ns}.json` : `${lang}.json`;
            const missingKeys: string[] = [];
            const extraKeys: string[] = [];
            const emptyKeys: string[] = [];
            const placeholderMismatches: Array<{ 'key': string; 'expected': number; 'actual': number; }> = [];

            for (const [k, val] of targetMap.entries()) {
                if (val.trim() === '') {
                    emptyKeys.push(k);
                }
                if (lang !== baseLang && !baseMap.has(k)) {
                    extraKeys.push(k);
                }
            }
            if (lang !== baseLang) {
                for (const [k, baseVal] of baseMap.entries()) {
                    if (!targetMap.has(k)) {
                        missingKeys.push(k);
                        continue;
                    }
                    const expected = countPlaceholders(baseVal);
                    const actual = countPlaceholders(targetMap.get(k) ?? '');
                    if (expected !== actual) {
                        placeholderMismatches.push({ 'key': k, 'expected': expected, 'actual': actual });
                    }
                }
            }
            if (missingKeys.length || extraKeys.length || emptyKeys.length || placeholderMismatches.length) {
                inconsistent.push({
                    'file': fileName,
                    'missingKeys': missingKeys.sort(),
                    'extraKeys': extraKeys.sort(),
                    'emptyKeys': emptyKeys.sort(),
                    'placeholderMismatches': placeholderMismatches,
                });
            }
        }
    }

    // --- 扫描目标目录下的 .ts / .tsx / .jsx / .ejs ---
    const usedKeySet = new Set<string>();
    let scannedFiles = 0;
    const absScanDir = nodePath.resolve(dirPath);

    const walk = async (curDir: string): Promise<void> => {
        const items = await lFs.readDir(curDir);
        for (const item of items) {
            if (item.name === '.' || item.name === '..') {
                continue;
            }
            const full = nodePath.join(curDir, item.name);
            if (item.isDirectory()) {
                if (SKIP_DIR_NAMES.has(item.name)) {
                    continue;
                }
                // --- 跳过 ClickGo 独立前端应用目录（含 config.json 的 stc/app） ---
                if (item.name === 'app' && nodePath.basename(curDir) === 'stc') {
                    if (await lFs.isFile(nodePath.join(full, 'config.json'))) {
                        continue;
                    }
                }
                await walk(full);
                continue;
            }
            if (item.name.endsWith('.d.ts') || item.name.endsWith('.bundle.js')) {
                continue;
            }
            const ext = SOURCE_EXTS.find(e => item.name.endsWith(e));
            if (!ext) {
                continue;
            }
            const content = await lFs.getContent(full, 'utf8');
            if (!content) {
                continue;
            }
            // --- 跳过 Purease 前端页面文件 ---
            if (ext === '.ts' && content.includes('AbstractPage')) {
                continue;
            }
            scannedFiles += 1;
            for (const key of extractKebabLocaleKeys(content, ext)) {
                usedKeySet.add(key);
            }
        }
    };

    if (await lFs.isDir(absScanDir)) {
        await walk(absScanDir);
    }

    const baseKeys = Array.from(baseKeySet).sort();
    const usedKeys = Array.from(usedKeySet).sort();
    const more = baseKeys.filter(k => !usedKeySet.has(k));
    const less = usedKeys.filter(k => !baseKeySet.has(k));
    const ok = invalidFiles.length === 0
        && baseKeys.length > 0
        && less.length === 0
        && inconsistent.length === 0;

    return {
        'ok': ok,
        'localeDir': localeDir,
        'baseLang': baseLang,
        'scannedFiles': scannedFiles,
        'usedKeys': usedKeys,
        'baseKeys': baseKeys,
        'more': more,
        'less': less,
        'inconsistent': inconsistent,
        'invalidFiles': invalidFiles,
    };
}

// ====================
// --- 内部辅助函数 ---
// ====================

/** --- 解析 `<lang>.<ns>.json` 或 `<lang>.json` 文件名 --- */
function parseLocaleFileName(fileName: string): { 'lang': string; 'ns': string; } | null {
    const stem = fileName.slice(0, -5);
    if (!stem) {
        return null;
    }
    const dot = stem.indexOf('.');
    if (dot === -1) {
        return { 'lang': stem, 'ns': '' };
    }
    return {
        'lang': stem.slice(0, dot),
        'ns': stem.slice(dot + 1),
    };
}

/** --- 扁平化嵌套语言包 JSON 为点号键映射 --- */
function flattenLocaleObject(
    obj: Record<string, unknown>,
    prefix: string,
    out: Map<string, string>
): void {
    for (const key of Object.keys(obj)) {
        const val = obj[key];
        const nextKey = prefix ? `${prefix}.${key}` : key;
        if (val && typeof val === 'object' && !Array.isArray(val)) {
            flattenLocaleObject(val as Record<string, unknown>, nextKey, out);
        }
        else {
            const text = typeof val === 'string'
                ? val
                : (typeof val === 'number' || typeof val === 'boolean' ? String(val) : '');
            out.set(nextKey, text);
        }
    }
}

/** --- 统计 Kebab 语言包中的 `?` 占位符个数（排除紧跟英文字母或右引号/括号的英文问句标点） --- */
function countPlaceholders(text: string): number {
    const cleaned = text.replace(/(?<=[a-zA-Z)\]"'])\?(?=\s|$)/g, '');
    return (cleaned.match(/\?/g) ?? []).length;
}
