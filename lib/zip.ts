import jszip from 'jszip';
import * as mime from '@litert/mime';
import * as lText from '#kebab/lib/text.js';

/**
 * --- 本库主要用于读取 zip，请尽量不要用来写入 zip，尤其是大文件 zip ---
 */

export class Zip {

    /** --- zip 对象 --- */
    private readonly _zip!: jszip;

    /** --- 当前路径，以 / 开头以 / 结尾 --- */
    private _path: string = '/';

    public constructor(zip: jszip) {
        this._zip = zip;
        this._refreshList();
    }

    public async getContent(path: string): Promise<string | null>;
    public async getContent<T extends TZipOutputType>(
        path: string,
        type: T): Promise<IZipOutputByType[T] | null>;
    /**
     * --- 读取完整文件 ---
     * @param path 文件路径
     * @param type 返回类型
     */
    public async getContent<T extends TZipOutputType>(path: string, type: T = 'string' as T): Promise<IZipOutputByType[T] | string | null> {
        path = lText.urlResolve(this._path, path);
        const f = this._entries.get(path) ?? this._zip.file(path.slice(1));
        if (!f || f.dir) {
            return null;
        }
        if (type === 'string') {
            return f.async('string');
        }
        else {
            return f.async(type);
        }
    }

    /**
     * --- 写入文件内容 ---
     * @param path 文件路径
     * @param data 要写入的内容
     * @param options 选项
     */
    public putContent<T extends TZipInputType>(path: string, data: IZipInputByType[T], options: { 'base64'?: boolean; 'binary'?: boolean; 'date'?: Date; } = {}): void {
        path = lText.urlResolve(this._path, path);
        this._zip.file(path.slice(1), data as jszip.InputType, {
            'base64': options.base64,
            'binary': options.binary,
            'date': options.date
        });
        this._refreshList();
    }

    /**
     * --- 删除一个文件/文件夹（深度删除） ---
     * @param path 要删除的文件路径
     */
    public unlink(path: string): void {
        path = lText.urlResolve(this._path, path);
        this._zip.remove(path.slice(1));
        this._refreshList();
    }

    /**
     * --- 获取对象是否存在，存在则返回 stats 对象，否则返回 null ---
     * @param path 对象路径
     */
    public stats(path: string): IZipStats | null {
        path = lText.urlResolve(this._path, path);
        let dirpath = path.endsWith('/') ? path : path + '/';
        if (!Object.hasOwn(this._list, dirpath)) {
            // --- 可能是文件 ---
            if (path.endsWith('/')) {
                // --- 不可能是文件 ---
                return null;
            }
            const lio = path.lastIndexOf('/') + 1;
            const dpath = path.slice(0, lio);
            const fname = path.slice(lio);
            if (!Object.hasOwn(this._list, dpath)) {
                // --- 上层目录不存在 ---
                return null;
            }
            const file = Object.hasOwn(this._list[dpath], fname) ? this._list[dpath][fname] : undefined;
            if (!file) {
                return null;
            }
            return {
                'compressedSize': file.compressedSize,
                'uncompressedSize': file.uncompressedSize,
                'date': file.date,
                'isFile': true,
                'isDirectory': false
            };
        }
        else {
            // --- 文件夹 ---
            if (dirpath === '/') {
                return {
                    'compressedSize': 0,
                    'uncompressedSize': 0,
                    'date': new Date(),
                    'isFile': false,
                    'isDirectory': true
                };
            }
            dirpath = dirpath.slice(0, -1);
            const lio = dirpath.lastIndexOf('/') + 1;
            const dpath = dirpath.slice(0, lio);
            const fname = dirpath.slice(lio);
            const pfolder = Object.hasOwn(this._list, dpath) ? this._list[dpath] : undefined;
            const folder = pfolder && Object.hasOwn(pfolder, fname) ? pfolder[fname] : undefined;
            return {
                'compressedSize': 0,
                'uncompressedSize': 0,
                'date': folder?.date ?? new Date(0),
                'isFile': false,
                'isDirectory': true
            };
        }
    }

    /**
     * --- 判断是否是目录或目录是否存在，是的话返回 stats ---
     * @param path 判断路径
     */
    public isDir(path: string): IZipStats | false {
        const pstats = this.stats(path);
        if (!pstats?.isDirectory) {
            return false;
        }
        return pstats;
    }

    /**
     * --- 判断是否是文件或文件是否存在，是的话返回 stats ---
     * @param path 判断路径
     */
    public isFile(path: string): IZipStats | false {
        const pstats = this.stats(path);
        if (!pstats?.isFile) {
            return false;
        }
        return pstats;
    }

    /** --- 读取目录，hasChildren: false, hasDir: true, pathAsKey: false --- */
    public readDir(path?: string, opt?: { 'hasChildren'?: boolean; 'hasDir'?: boolean; 'pathAsKey'?: false; }): IZipItem[];
    public readDir(path?: string, opt?: { 'hasChildren'?: boolean; 'hasDir'?: boolean; 'pathAsKey': true; }): Record<string, IZipItem>;
    /**
     * --- 获取文件夹下文件列表 ---
     * @param path 文件夹路径
     * @param opt 选项
     */
    public readDir(path?: string, opt: { 'hasChildren'?: boolean; 'hasDir'?: boolean; 'pathAsKey'?: boolean; } = {}): Record<string, IZipItem> | IZipItem[] {
        opt.hasChildren ??= false;
        opt.hasDir ??= true;
        opt.pathAsKey ??= false;

        if (!path) {
            path = this._path;
        }
        else {
            path = lText.urlResolve(this._path, path);
        }
        if (!path.endsWith('/')) {
            path += '/';
        }
        const folder = this._zip.folder(path.slice(1));
        if (!folder) {
            return opt.pathAsKey ? {} : [];
        }
        if (!Object.hasOwn(this._list, path)) {
            return opt.pathAsKey ? {} : [];
        }
        if (!opt.hasChildren) {
            if (opt.pathAsKey) {
                const res: Record<string, IZipItem> = {};
                for (const k in this._list[path]) {
                    const item = this._list[path][k];
                    if (item.isFile || opt.hasDir) {
                        res[k] = item;
                    }
                }
                return res;
            }
            const list: IZipItem[] = [];
            for (const k in this._list[path]) {
                const item = this._list[path][k];
                if (item.isFile || opt.hasDir) {
                    list.push(item);
                }
            }
            return list;
        }
        // --- 定义 list ---
        if (opt.pathAsKey) {
            const list: Record<string, IZipItem> = {};
            // --- 遍历子项 ---
            for (const k in this._list[path]) {
                const item = this._list[path][k];
                if (item.isFile || opt.hasDir) {
                    list[item.path + item.name] = item;
                }
                if (item.isDirectory) {
                    Object.assign(list, this._readDir(item, {
                        'hasDir': opt.hasDir,
                        'pathAsKey': opt.pathAsKey
                    }));
                }
            }
            return list;
        }
        else {
            let list: IZipItem[] = [];
            // --- 遍历子项 ---
            for (const k in this._list[path]) {
                const item = this._list[path][k];
                if (item.isFile || opt.hasDir) {
                    list.push(item);
                }
                if (item.isDirectory) {
                    list = list.concat(this._readDir(item, {
                        'hasDir': opt.hasDir,
                        'pathAsKey': opt.pathAsKey
                    }));
                }
            }
            return list;
        }
    }

    private _readDir(item: IZipItem, opt: { 'hasDir'?: boolean; 'pathAsKey'?: false; }): IZipItem[];
    private _readDir(item: IZipItem, opt: { 'hasDir'?: boolean; 'pathAsKey': true; }): Record<string, IZipItem>;
    /**
     * --- 根据 item 文件夹读取子层及所有子层项 ---
     * @param item 文件夹
     */
    private _readDir(item: IZipItem, opt: { 'hasDir'?: boolean; 'pathAsKey'?: boolean; }): Record<string, IZipItem> | IZipItem[] {
        if (opt.pathAsKey) {
            const list: Record<string, IZipItem> = {};
            if (!this._list[item.path + item.name + '/']) {
                return {};
            }
            for (const k in this._list[item.path + item.name + '/']) {
                const it = this._list[item.path + item.name + '/'][k];
                if (it.isFile || opt.hasDir) {
                    list[it.path + it.name] = it;
                }
                if (it.isDirectory) {
                    Object.assign(list, this._readDir(it, {
                        'hasDir': opt.hasDir,
                        'pathAsKey': opt.pathAsKey
                    }));
                }
            }
            return list;
        }
        else {
            let list: IZipItem[] = [];
            if (!this._list[item.path + item.name + '/']) {
                return [];
            }
            for (const k in this._list[item.path + item.name + '/']) {
                const it = this._list[item.path + item.name + '/'][k];
                if (it.isFile || opt.hasDir) {
                    list.push(it);
                }
                if (it.isDirectory) {
                    list = list.concat(this._readDir(it, {
                        'hasDir': opt.hasDir,
                        'pathAsKey': opt.pathAsKey
                    }));
                }
            }
            return list;
        }
    }

    /** --- 目录列表缓存 --- */
    private _list: Record<string, Record<string, IZipItem>> = {};

    /** --- 规范化全路径到原始 JSZipObject 的映射 --- */
    private _entries: Map<string, jszip.JSZipObject> = new Map();

    /**
     * --- 重建目录列表缓存，统一反斜杠分隔符并剔除目录穿越或盘符条目 ---
     */
    private _refreshList(): void {
        const list: Record<string, Record<string, IZipItem>> = Object.create(null);
        const entries = new Map<string, jszip.JSZipObject>();
        // eslint-disable-next-line @litert/disable-for-each-method
        this._zip.forEach(function(relativePath: string, item: jszip.JSZipObject) {
            const normalizedSlashes = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
            const isDir = item.dir || normalizedSlashes.endsWith('/');
            const trimmed = isDir ? normalizedSlashes.replace(/\/+$/, '') : normalizedSlashes;
            if (!trimmed || trimmed.includes('\0') || /^[a-zA-Z]:/.test(trimmed)) {
                return;
            }
            const segments = trimmed.split('/');
            if (segments.some(part => !part || part === '.' || part === '..')) {
                return;
            }
            // --- 补齐中间父目录，兼容仅含反斜杠路径文件的压缩包 ---
            let ancestorPath = '/';
            for (let i = 0; i < segments.length - 1; ++i) {
                const dirName = segments[i];
                if (!Object.hasOwn(list, ancestorPath)) {
                    list[ancestorPath] = Object.create(null);
                }
                if (!Object.hasOwn(list[ancestorPath], dirName)) {
                    list[ancestorPath][dirName] = {
                        'name': dirName,
                        'compressedSize': 0,
                        'uncompressedSize': 0,
                        'date': item.date,
                        'isFile': false,
                        'isDirectory': true,
                        'path': ancestorPath,
                    };
                }
                ancestorPath += dirName + '/';
            }
            const name = segments[segments.length - 1];
            const parentPath = ancestorPath;
            if (!Object.hasOwn(list, parentPath)) {
                list[parentPath] = Object.create(null);
            }
            list[parentPath][name] = {
                'name': name,
                'compressedSize': (item as any)._data.compressedSize ?? 0,
                'uncompressedSize': (item as any)._data.uncompressedSize ?? 0,
                'date': item.date,
                'isFile': !isDir,
                'isDirectory': isDir,
                'path': parentPath
            };
            if (!isDir) {
                entries.set(parentPath + name, item);
            }
        });
        this._list = list;
        this._entries = entries;
    }

    /**
     * --- 获取当前目录，末尾不带 / ---
     * @return string
     */
    public pwd(): string {
        return this._path.slice(0, -1);
    }

    /**
     * --- 进入一个目录（不存在也能进入，需要自行判断） ---
     * --- 返回进入后的路径值 ---
     * @param dir 相对路径或绝对路径
     */
    public cd(dir: string): string {
        this._path = lText.urlResolve(this._path, dir);
        if (!this._path.endsWith('/')) {
            this._path += '/';
        }
        return this._path;
    }

    /**
     * --- 打包 zip ---
     * @param options 选项
     */
    public generate<T extends TZipOutputType>(options: { 'type'?: T; 'level'?: number; 'onUpdate'?: (percent: number, currentFile: string | null) => void; } = {}): Promise<IZipOutputByType[T]> {
        const opt: any = {};
        if (options.type === undefined) {
            opt.type = 'nodebuffer' as T;
        }
        else {
            opt.type = options.type;
        }
        if (options.level === undefined) {
            options.level = 9;
        }
        else if (options.level > 9) {
            options.level = 9;
        }
        if (options.level > 0) {
            opt.compression = 'DEFLATE';
        }
        return this._zip.generateAsync(opt, function(meta: IZipMetadata): void {
            options.onUpdate?.(meta.percent, meta.currentFile);
        });
    }

    /**
     * --- 获取 path 和 string/Buffer 对应的文件列表 ---
     */
    public getList(): Promise<Record<string, Buffer | string>> {
        return new Promise((resolve) => {
            const files: Record<string, Buffer | string> = {};
            const list = this.readDir('/', {
                'hasChildren': true,
                'hasDir': false
            });
            if (list.length === 0) {
                resolve(files);
                return;
            }
            let loaded = 0;
            for (const file of list) {
                const fullPath = file.path + file.name;
                const mim = mime.getData(file.name);
                const isText = ['txt', 'json', 'js', 'css', 'xml', 'html'].includes(mim.extension);
                const zipObj = this._entries.get(fullPath)
                    ?? this._zip.file(fullPath.slice(1))
                    ?? this._zip.file(fullPath);
                const task = zipObj
                    ? zipObj.async(isText ? 'string' : 'nodebuffer')
                    : this.getContent(fullPath, isText ? 'string' : 'nodebuffer');
                task.then(function(fb) {
                    if (fb !== null) {
                        files[fullPath] = fb;
                    }
                    ++loaded;
                    if (loaded === list.length) {
                        resolve(files);
                    }
                }).catch(function() {
                    ++loaded;
                    if (loaded === list.length) {
                        resolve(files);
                    }
                });
            }
        });
    }

}

/**
 * --- 获取 zip 对象 ---
 * @param data 对象数据
 */
export async function get(data?: TZipInputFileFormat): Promise<Zip | null> {
    const z = jszip();
    try {
        if (data) {
            await z.loadAsync(data);
        }
        return new Zip(z);
    }
    catch {
        return null;
    }
}

// --- 类型 ---

export interface IZipItem {
    /** --- 文件/目录名（不含路径，不含前后斜杠） --- */
    'name': string;
    'compressedSize': number;
    'uncompressedSize': number;
    'date': Date;
    'isFile': boolean;
    'isDirectory': boolean;
    /** --- 父目录路径（以 / 开头和结尾，如 /stc/ 或根目录 /），完整路径 = path + name --- */
    'path': string;
}

export interface IZipStats {
    'compressedSize': number;
    'uncompressedSize': number;
    'date': Date;
    'isFile': boolean;
    'isDirectory': boolean;
}

export interface IZipOutputByType {
    'base64': string;
    'string': string;
    'text': string;
    'binarystring': string;
    'array': number[];
    'uint8array': Uint8Array;
    'arraybuffer': ArrayBuffer;
    'blob': Blob;
    'nodebuffer': Buffer;
}

export type TZipOutputType = keyof IZipOutputByType;

export interface IZipInputByType {
    'base64': string;
    'string': string;
    'text': string;
    'binarystring': string;
    'array': number[];
    'uint8array': Uint8Array;
    'arraybuffer': ArrayBuffer;
    'blob': Blob;
    'nodebuffer': Buffer;
}

export type TZipInputType = keyof IZipInputByType;

export type TZipInputFileFormat = IZipInputByType[keyof IZipInputByType];

export interface IZipMetadata {
    'percent': number;
    'currentFile': string | null;
}
