/**
 * Project: Kebab, User: JianSuoQiYue
 * Date: 2019-5-2 21:03:42
 * Last: 2020-3-7 10:33:17, 2022-07-22 13:40:10, 2022-09-06 22:40:58, 2024-2-7 01:44:59, 2024-7-2 15:17:09, 2025-6-13 13:06:43, 2025-12-5 13:15:03, 2026-3-22 00:00:00, 2026-4-30 13:49:44
 */
// --- 系统 ---
import cluster from 'cluster';
import * as os from 'os';
import * as fs from 'fs';
import * as http from 'http';
import * as path from 'path';
import * as stream from 'stream/promises';
// --- 库和定义 ---
import * as kebab from '#kebab/index.js';
import * as sMonitorFiles from '#kebab/sys/monitor/files.js';
import * as lCore from '#kebab/lib/core.js';
import * as lFs from '#kebab/lib/fs.js';
import * as lText from '#kebab/lib/text.js';
import * as rpc from '#kebab/lib/core/rpc.js';
import * as lTime from '#kebab/lib/time.js';
import * as lZip from '#kebab/lib/zip.js';
import * as masterVhost from '#kebab/sys/master/vhost.js';
import * as masterLogClean from '#kebab/sys/master/log-clean.js';
import * as masterInd from '#kebab/sys/master/ind.js';

const replaceVhost = masterVhost.replace;
const isVhostFiles = masterVhost.isFiles;

/** --- ZIP 写入规则：过滤开发与非发布目录、开发文件及项目白名单外目录 --- */
const CODE_UPLOAD_RULES = {
    'excluded': new Set([
        '.git',
        '.svn',
        '.hg',
        '.vscode',
        '.idea',
        '.history',
        'node_modules',
        'bower_components',
        '.cache',
        '.parcel-cache',
        '.turbo',
        '.next',
        '.nuxt',
        '.vite',
        'coverage',
        '.nyc_output',
        'tmp',
        'temp',
        'abox',
    ]),
    'project': new Set(['ctr', 'data', 'stc', 'view', 'lib', 'ws', 'mod']),
    'files': new Set(['agents.md']),
    'suffixes': ['.js.map', '.ts', '.tsx', '.scss', '.gitignore', '.ds_store'],
    'paths': new Set(['conf/config.json']),
};

/** --- 全量清理保护规则：只保留节点依赖、本地配置与运行根系统目录 --- */
const CODE_CLEANUP_RULES = {
    'excluded': new Set(['node_modules']),
    'files': new Set(['config.json', 'kebab.json']),
    'roots': new Set(['conf', 'log', 'ftmp']),
};

/** --- 同一节点顺序执行代码部署，避免清理差异时删掉另一批刚写入的文件 --- */
let pendingCodeDeploy = Promise.resolve();

/** --- 当前运行中的子进程列表 --- */
const workerList: Record<string, {
    /** --- worker 对象 --- */
    'worker': cluster.Worker;
    /** --- worker 对应的 CPU 编号 --- */
    'cpu': number;
    /** --- 此 worker 上次心跳时间 --- */
    'hbtime': number;
}> = {};

/** --- 是否已开始停止整个服务 --- */
let stopping = false;

/** --- 正在执行的停止任务，重复 stop 时继续等这个任务 --- */
let stopPromise: Promise<void> | null = null;

/** --- 正在执行的重启任务，重复请求不再另起一轮 --- */
let restartPromise: Promise<void> | null = null;

/** --- 正在替换失联 worker 的任务，重启时先等它结束 --- */
let workerCheckPromise: Promise<void> | null = null;

/** --- Master 托管的独立后台进程（ind）管理器 --- */
let indManager: masterInd.IndManager | null = null;

/**
 * --- 判断路径是否在指定目录内 ---
 * @param rootPath 已解析的真实根目录
 * @param candidate 候选绝对路径
 */
function isPathInside(rootPath: string, candidate: string): boolean {
    const relative = path.relative(rootPath, candidate);
    return (relative === '') || (!relative.startsWith(`..${path.sep}`) && (relative !== '..') && !path.isAbsolute(relative));
}

/**
 * --- 把输入路径转成完整路径，防止通过 .. 或软链接访问根目录外的文件 ---
 * @param rootPath 限定的根目录
 * @param inputPath 用户输入的相对路径
 */
async function resolvePathInside(rootPath: string, inputPath: string): Promise<string | null> {
    if ((typeof inputPath !== 'string') || inputPath.includes('\0')) {
        return null;
    }
    const rootReal = await fs.promises.realpath(rootPath);
    const normalizedInput = inputPath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (/^[a-zA-Z]:/.test(normalizedInput)) {
        return null;
    }
    const candidate = path.resolve(rootReal, normalizedInput);
    if (!isPathInside(rootReal, candidate)) {
        return null;
    }

    /** --- 路径还不存在时，往上找已有的部分，检查软链接是否指向根目录外 --- */
    let existingPath = candidate;
    const missingParts: string[] = [];
    while (true) {
        try {
            const existingReal = await fs.promises.realpath(existingPath);
            const resolved = path.resolve(existingReal, ...missingParts);
            return isPathInside(rootReal, resolved) ? resolved : null;
        }
        catch (e: unknown) {
            if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
                lCore.display('[master] [resolvePathInside]', e);
                return null;
            }
            // --- realpath 报 ENOENT 时用 lstat 排除悬空软链接，防止指向根目录外 ---
            try {
                await fs.promises.lstat(existingPath);
                return null;
            }
            catch (lstatErr: unknown) {
                if ((lstatErr as NodeJS.ErrnoException).code !== 'ENOENT') {
                    lCore.display('[master] [resolvePathInside]', lstatErr);
                    return null;
                }
            }
            const parent = path.dirname(existingPath);
            if (parent === existingPath) {
                return null;
            }
            missingParts.unshift(path.basename(existingPath));
            existingPath = parent;
        }
    }
}

/**
 * --- 解析并校验目标目录是否位于根目录内（同时兼容相对路径与根目录内的绝对路径） ---
 * @param rootPath 限定的根目录
 * @param inputPath 待校验目录路径
 */
async function resolveDirInside(rootPath: string, inputPath: string): Promise<string | null> {
    if ((typeof inputPath !== 'string') || inputPath.includes('\0')) {
        return null;
    }
    const rootReal = await fs.promises.realpath(rootPath);
    if (path.isAbsolute(inputPath)) {
        try {
            const targetReal = await fs.promises.realpath(inputPath);
            return isPathInside(rootReal, targetReal) ? targetReal : null;
        }
        catch {
            return null;
        }
    }
    return resolvePathInside(rootReal, inputPath);
}

/**
 * --- 统一 ZIP 文件路径中的斜杠，并拒绝 .. 等不安全写法 ---
 * @param archivePath ZIP 内的原始路径
 * @returns 以 / 开头的 ZIP 内路径；路径不允许时返回 null
 */
function normalizeArchivePath(archivePath: string): string | null {
    const normalizedSlashes = archivePath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (
        !normalizedSlashes ||
        normalizedSlashes.includes('\0') ||
        /^[a-zA-Z]:/.test(normalizedSlashes) ||
        normalizedSlashes.split('/').some(part => !part || (part === '.') || (part === '..'))
    ) {
        return null;
    }
    return `/${normalizedSlashes}`;
}

/**
 * --- 检查 JSON 中有没有 pwd 或 skey，嵌套对象也要检查 ---
 * @param value 待检查的 JSON 值
 * @returns 是否包含 pwd 或 skey 参数
 */
function hasSensitiveConfigKey(value: unknown): boolean {
    if (Array.isArray(value)) {
        return value.some(item => hasSensitiveConfigKey(item));
    }
    if ((value === null) || (typeof value !== 'object')) {
        return false;
    }
    for (const key of Object.keys(value)) {
        if ((key === 'pwd') || (key === 'skey')) {
            return true;
        }
        if (hasSensitiveConfigKey((value as Record<string, unknown>)[key])) {
            return true;
        }
    }
    return false;
}

/**
 * --- 检查 ZIP 中的 kebab.json 有没有 pwd 或 skey ---
 * @param content ZIP 文件内容
 * @returns 是否包含 pwd 或 skey 参数
 */
function hasSensitiveConfig(content: Buffer | string): boolean {
    const json = lText.parseJson<unknown>(typeof content === 'string' ? content : content.toString('utf8'));
    return (json !== false) && hasSensitiveConfigKey(json);
}

/**
 * --- 检查 ZIP 内的目录是否允许写入 ---
 * @param directory 相对部署目标的目录，非空时带尾斜杠
 * @param cgaDirs 同名 CGA 对应的源码目录，上传时跳过防源码泄露
 * @param projectDirs Kebab 项目目录
 * @returns 是否跳过该目录的上传
 */
function isCodeUploadDirExcluded(
    directory: string, cgaDirs: ReadonlySet<string>, projectDirs: ReadonlySet<string>
): boolean {
    let ancestor = '';
    for (const segment of directory.toLowerCase().split('/').filter(Boolean)) {
        ancestor += `${segment}/`;
        if (CODE_UPLOAD_RULES.excluded.has(segment) || cgaDirs.has(ancestor)) {
            return true;
        }
    }

    let project: string | undefined;
    for (const prefix of projectDirs) {
        if (directory.startsWith(prefix) && (project === undefined || prefix.length < project.length)) {
            project = prefix;
        }
    }
    if (project === undefined || directory === project) {
        return false;
    }
    const first = directory.slice(project.length).split('/')[0].toLowerCase();
    return !CODE_UPLOAD_RULES.project.has(first);
}

/**
 * --- 校验本次声明的全量目录，合并被父目录覆盖的子项后返回相对部署目标的目录前缀 ---
 * 拒绝运行根目录、conf/log/ftmp、受保护目录（node_modules）、越界路径以及经软链接重定向的路径。
 * @param root 运行根目录的真实路径
 * @param base 部署目标的真实路径
 * @param input RPC 提交的目录列表
 * @returns 非空的目录前缀列表；范围非法或经软链接重定向时返回 false
 */
async function getCodeSyncDirs(root: string, base: string, input: unknown): Promise<string[] | false> {
    if (!Array.isArray(input) || !input.length) {
        return false;
    }
    const dirs = new Set<string>();
    for (const item of input) {
        if (typeof item !== 'string' || item.startsWith('/') || /[\\:]/.test(item)) {
            return false;
        }
        const normalized = item === '.' ? '' : normalizeArchivePath(item.replace(/\/$/, ''));
        if (normalized === null) {
            return false;
        }
        const relative = normalized.slice(1);
        const absolute = path.resolve(base, relative);
        const rootRelative = path.relative(root, absolute);
        const parts = rootRelative.toLowerCase().split(path.sep);
        if (
            !rootRelative ||
            CODE_CLEANUP_RULES.roots.has(parts[0]) ||
            parts.some(part => CODE_CLEANUP_RULES.excluded.has(part))
        ) {
            return false;
        }
        if (await resolvePathInside(root, rootRelative) !== absolute) {
            return false;
        }
        dirs.add(relative ? `${relative}/` : '');
    }
    const scopes: string[] = [];
    for (const directory of [...dirs].sort()) {
        const parent = scopes.at(-1);
        if (parent === undefined || !directory.startsWith(parent)) {
            scopes.push(directory);
        }
    }
    return scopes;
}

/**
 * --- 扫描全量目录内包里缺少的旧文件和子目录，供写成功后清理 ---
 * 扫描时只保留软链接、本地配置文件（config.json/kebab.json）与受保护目录（node_modules）；
 * 返回的 dirs 已按由内向外顺序排列，可直接依次 rmdir。
 * @param base 部署目标的真实路径
 * @param dirs 通过校验的目录前缀
 * @param files 本次写入的文件路径，含前导斜杠
 * @param archiveDirs ZIP 内声明的目录，含前导斜杠和尾斜杠
 * @returns 待清理的旧文件与子目录；扫描失败时返回出错目录的绝对路径
 */
async function findStaleCode(
    base: string, dirs: readonly string[], files: ReadonlySet<string>, archiveDirs: ReadonlySet<string>
): Promise<{ 'files': string[]; 'dirs': string[]; } | string> {
    const staleFiles: string[] = [];
    const staleDirs: string[] = [];
    const pending = [...dirs];
    const ignoreCase = process.platform === 'win32' || process.platform === 'darwin';
    const published = ignoreCase ? new Set([...files].map(file => file.toLowerCase())) : files;
    const publishedDirs = ignoreCase ? new Set([...archiveDirs].map(dir => dir.toLowerCase())) : archiveDirs;

    while (pending.length) {
        const directory = pending.pop()!;
        const absolute = path.join(base, directory);
        let entries: fs.Dirent[];
        try {
            entries = await fs.promises.readdir(absolute, { 'withFileTypes': true });
        }
        catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
                continue;
            }
            return absolute;
        }
        for (const entry of entries) {
            if (entry.isDirectory()) {
                const child = `${directory}${entry.name}/`;
                if (CODE_CLEANUP_RULES.excluded.has(entry.name.toLowerCase())) {
                    continue;
                }
                pending.push(child);
                if (!publishedDirs.has(ignoreCase ? `/${child.toLowerCase()}` : `/${child}`)) {
                    staleDirs.push(path.join(absolute, entry.name));
                }
                continue;
            }
            if (!entry.isFile()) {
                continue;
            }
            if (CODE_CLEANUP_RULES.files.has(entry.name.toLowerCase())) {
                continue;
            }
            const archivePath = `/${directory}${entry.name}`;
            if (!published.has(ignoreCase ? archivePath.toLowerCase() : archivePath)) {
                staleFiles.push(path.join(absolute, entry.name));
            }
        }
    }
    return { 'files': staleFiles, 'dirs': staleDirs.reverse() };
}

/**
 * --- 等待 worker 开始监听端口，超时后继续执行 ---
 * @param worker 要等待的 worker 对象
 * @param timeout 超时时间（毫秒），默认 30 秒
 */
function waitForWorkerListening(worker: cluster.Worker, timeout: number = 30_000): Promise<void> {
    return new Promise((resolve) => {
        let timer: NodeJS.Timeout;
        const onListening = (w: cluster.Worker) => {
            if (w.id === worker.id) {
                clearTimeout(timer);
                cluster.removeListener('listening', onListening);
                resolve();
            }
        };
        timer = setTimeout(() => {
            lCore.display(`[master] Worker ${worker.process.pid ?? 'undefined'} timed out waiting for listening, proceeding anyway.`);
            cluster.removeListener('listening', onListening);
            resolve();
        }, timeout);
        cluster.on('listening', onListening);
    });
}

/**
 * --- 最终调用执行的函数块 ---
 */
async function run(): Promise<void> {
    // --- 设置 cluster 调度策略为 round-robin（在支持的平台上启用负载均衡） ---
    cluster.schedulingPolicy = cluster.SCHED_RR;
    // --- 设置 worker 进程的 Node 启动参数 ---
    cluster.setupPrimary({
        'execArgv': [
            ...process.execArgv,
            // --- 堆接近上限时自动生成堆快照（最多 3 次），用于定位内存泄漏 ---
            '--heapsnapshot-near-heap-limit=3',
        ],
    });
    // --- 读取配置文件 ---
    await lCore.loadEnv(kebab.ROOT_CWD);
    const configContent = await lFs.getContent(kebab.CONF_CWD + 'config.json', 'utf8');
    if (!configContent) {
        throw `File '${kebab.CONF_CWD}config.json' not found.`;
    }
    /** --- 系统 config.json --- */
    const config = lText.parseJson<any>(configContent);
    lCore.resolveEnvVars(config);
    for (const key in config) {
        lCore.globalConfig[key] = config[key];
    }
    // --- 未显式指定 NODE_ENV 时按框架 debug 开关设置，供 React SSR 等依赖区分生产/开发构建 ---
    process.env.NODE_ENV ??= lCore.globalConfig.debug ? 'development' : 'production';
    // --- 监听 RPC 命令 ---
    createRpcListener();
    // --- 开发模式下启用文件监听自动重载 ---
    startFileWatcher();
    // --- 启动定时日志清理 ---
    startLogCleaner();
    // --- 30 秒检测一次是否有丢失的子进程 ---
    setInterval(function() {
        checkWorkerLost().catch(function(e) {
            lCore.display('[master] [run] [checkWorkerLost]', e);
        });
    }, 30000);
    // --- 启动进程 ---
    const cpuLength = os.cpus().length;
    lCore.display('[master] [run] CPU LENGTH: ' + cpuLength.toString());
    const cpuLengthMax = cpuLength > lCore.globalConfig.max ? lCore.globalConfig.max : cpuLength;
    for (let i = 0; i < cpuLengthMax; ++i) {
        await createChildProcess(i);
    }
    // --- 由 Master 扫描 ind/<name>/ind.json 独立托管随启 ind（不挂在 HTTP worker 内，避免多核重复启动） ---
    const indConfigs = await masterInd.discoverIndConfigs(kebab.IND_CWD);
    indManager = new masterInd.IndManager(indConfigs);
    await indManager.startAll();
    cluster.on('listening', function(worker: cluster.Worker, address: { 'address': string; 'port': number; 'addressType': number | string; }) {
        // --- 子进程开始监听 ---
        lCore.display(`[master] Listening: worker ${worker.process.pid ?? 'undefined'}, Address: ${address.address}:${address.port}.`);
    }).on('exit', function(worker: cluster.Worker, code: number) {
        (async function() {
            if (!worker.process.pid) {
                return;
            }
            const entry = workerList[worker.process.pid];
            delete workerList[worker.process.pid];
            // --- 有子线程退出 ---
            if (code === 0) {
                // --- 正常退出，无需再启动替代进程 ---
                lCore.display(`[master] Worker ${worker.process.pid} has been disconnected.`);
            }
            else {
                // --- 异常退出，检查是否需要补一个 worker ---
                lCore.display(`[master] Worker ${worker.process.pid} has collapsed.`);
                if (!entry) {
                    return;
                }
                // --- 先等正在进行的重启或失联检查结束，免得重复启动 worker ---
                await Promise.allSettled([restartPromise, workerCheckPromise]);
                if (stopping) {
                    return;
                }
                for (const current of Object.values(workerList)) {
                    if (current.cpu === entry.cpu && current.worker.isConnected() && !current.worker.isDead()) {
                        return;
                    }
                }
                await createChildProcess(entry.cpu);
            }
        })().catch(function(e) {
            lCore.display('[master] [cluster] [exit]', e);
        });
    });
}

/**
 * --- 接收并执行本机命令行或其他服务器发来的 RPC 命令 ---
 */
function createRpcListener(): void {
    http.createServer(function(req: http.IncomingMessage, res: http.ServerResponse) {
        (async function() {
            const msg = rpc.authenticate(req, lCore.globalConfig.rpcSecret);
            if (!msg) {
                if (rpc.reject(req)) {
                    lCore.display('[master] [rpc] authentication rejected', req.socket.remoteAddress ?? 'unknown');
                }
                res.statusCode = 401;
                res.end('Unauthorized');
                return;
            }
            const upload = msg.action === 'code' && req.method === 'POST';
            let bodyLimit = 0;
            if (upload) {
                bodyLimit = 512 * 1024 * 1024;
            }
            else if (msg.action === 'vhost' && req.method === 'POST') {
                bodyLimit = 50 * 1024 * 1024;
            }
            const body = await rpc.readBody(req, msg.bodyHash, kebab.FTMP_CWD, upload, bodyLimit);
            if (!body) {
                if (rpc.reject(req)) {
                    lCore.display('[master] [rpc] authentication rejected', req.socket.remoteAddress ?? 'unknown');
                }
                res.statusCode = 401;
                res.end('Unauthorized');
                return;
            }
            switch (msg.action) {
                case 'reload': {
                    // --- 为所有子线程发送 reload 信息 ---
                    for (const pid in workerList) {
                        workerList[pid].worker.send({
                            'action': 'reload'
                        });
                    }
                    // --- 同步刷新 KV 配置并重新扫描 ind/<name>/ind.json 增量对齐托管列表 ---
                    if (indManager) {
                        await reloadIndConfig();
                    }
                    break;
                }
                case 'ind-status': {
                    res.setHeader('cache-control', 'no-store');
                    res.end(lText.stringifyJson({
                        'result': 1,
                        'list': indManager?.getStatus() ?? [],
                    }));
                    return;
                }
                case 'ind': {
                    if (!msg.name || typeof msg.name !== 'string') {
                        res.end('Invalid name');
                        return;
                    }
                    if (!/^[a-zA-Z0-9_-]+$/.test(msg.name)) {
                        res.end('Invalid name format');
                        return;
                    }
                    if (msg.indAction !== 'start' && msg.indAction !== 'stop' && msg.indAction !== 'restart') {
                        res.end('Invalid indAction');
                        return;
                    }
                    if (!indManager?.has(msg.name)) {
                        res.end('Ind not found');
                        return;
                    }
                    if (msg.indAction === 'start') {
                        await indManager.start(msg.name);
                    }
                    else if (msg.indAction === 'stop') {
                        await indManager.stop(msg.name);
                    }
                    else {
                        await indManager.restart(msg.name);
                    }
                    break;
                }
                case 'restart': {
                    await restartWorkers();
                    break;
                }
                case 'stop': {
                    gracefulStop().catch((e: unknown) => {
                        lCore.display('[master] [gracefulStop]', e);
                    });
                    break;
                }
                case 'global': {
                    if (typeof msg.key !== 'string' || msg.key === '__proto__' || msg.key === 'constructor' || msg.key === 'prototype') {
                        res.end('Invalid key');
                        return;
                    }
                    // --- 为所有子进程更新 global 变量 ---
                    for (const pid in workerList) {
                        workerList[pid].worker.send({
                            'action': 'global',
                            'key': msg.key,
                            'data': msg.data
                        });
                    }
                    // --- 更新 master 的数据 ---
                    if (msg.data === undefined || msg.data === null) {
                        delete lCore.global[msg.key];
                        break;
                    }
                    lCore.global[msg.key] = msg.data;
                    break;
                }
                case 'pm2': {
                    // --- 接收 PM2 操作 ---
                    if (!msg.name || typeof msg.name !== 'string') {
                        res.end('Invalid name');
                        return;
                    }
                    // --- 安全过滤，只允许字母、数字、下划线、短横线 ---
                    if (!/^[a-zA-Z0-9_-]+$/.test(msg.name)) {
                        res.end('Invalid name format');
                        return;
                    }
                    // --- 校验 pm2Action ---
                    if (msg.pm2Action !== 'start' && msg.pm2Action !== 'stop' && msg.pm2Action !== 'restart') {
                        res.end('Invalid pm2Action');
                        return;
                    }
                    // --- 先回复 Done 再执行 PM2，避免进程先退出，调用方收不到回复 ---
                    res.end('Done');
                    setTimeout(() => {
                        lCore.exec(`pm2 ${msg.pm2Action} ${msg.name}`).then((rtn) => {
                            if (rtn === false) {
                                lCore.display(`[master] PM2 ${msg.pm2Action} ${msg.name} failed.`);
                            }
                        }).catch((e: unknown) => {
                            lCore.display(`[master] PM2 ${msg.pm2Action} ${msg.name} failed.`, e);
                        });
                    }, 5_000);
                    return;
                }
                case 'npm': {
                    // --- 更新项目根目录内的生产依赖 ---
                    if (!msg.path || typeof msg.path !== 'string') {
                        res.end('Invalid path');
                        return;
                    }
                    const npmPath = await resolveDirInside(kebab.ROOT_CWD, msg.path);
                    if (!npmPath) {
                        res.end('Invalid path');
                        return;
                    }
                    if (!await lFs.isDir(npmPath)) {
                        res.end('Path not found');
                        return;
                    }
                    // --- 更新和重试合计最多 5 分钟，给 sendNpm 留 30 秒接收结果 ---
                    const npmTimeout = 300_000;
                    const npmDeadline = Date.now() + npmTimeout;
                    let rtn = await lCore.exec('npm update --omit=dev', {
                        'cwd': npmPath,
                        'timeout': npmTimeout,
                    });
                    if (rtn === false) {
                        // --- 部分项目可能存在 peerDependencies 冲突，失败后降级为 legacy-peer-deps 再试一次 ---
                        const remaining = npmDeadline - Date.now();
                        if (remaining > 0) {
                            rtn = await lCore.exec('npm update --omit=dev --legacy-peer-deps', {
                                'cwd': npmPath,
                                'timeout': remaining,
                            });
                        }
                    }
                    if (rtn === false) {
                        res.end('Exec failed');
                        return;
                    }
                    break;
                }
                case 'project': {
                    // --- 更新项目 kebab.json ---
                    if (!msg.path || typeof msg.path !== 'string') {
                        res.end('Invalid path');
                        return;
                    }
                    // --- 参数校验前置，避免无效 IO ---
                    if (!msg.staticVer || typeof msg.staticVer !== 'string') {
                        res.end('Invalid staticVer');
                        return;
                    }
                    const to = await resolvePathInside(kebab.ROOT_CWD, msg.path);
                    if (!to) {
                        res.end('Invalid path');
                        return;
                    }
                    if (!await lFs.isDir(to)) {
                        res.end('[project] Path not found: ' + to);
                        return;
                    }
                    const projectFile = path.join(to, 'kebab.json');
                    if (!await lFs.isFile(projectFile)) {
                        res.end('kebab.json not found in project path');
                        return;
                    }
                    const projectContent = await lFs.getContent(projectFile, 'utf8');
                    if (!projectContent) {
                        res.end('Failed to read kebab.json');
                        return;
                    }
                    const projectJson = lText.parseJson<any>(projectContent);
                    if (!projectJson) {
                        res.end('Invalid kebab.json');
                        return;
                    }
                    // --- 只允许更新 set.staticVer 字段 ---
                    projectJson.set ??= {};
                    projectJson.set.staticVer = msg.staticVer;
                    const wrtn = await lFs.putContent(projectFile, lText.stringifyJson(projectJson, 4));
                    if (!wrtn) {
                        res.end('Failed to write kebab.json');
                        return;
                    }
                    break;
                }
                case 'package': {
                    // --- 将用户的 package.json 的内容替换掉项目根的 package.json ---
                    if (!msg.content || typeof msg.content !== 'string') {
                        res.end('Invalid content');
                        return;
                    }
                    const parsedPkg = lText.parseJson<unknown>(msg.content);
                    if (!parsedPkg || typeof parsedPkg !== 'object' || Array.isArray(parsedPkg)) {
                        res.end('Invalid content');
                        return;
                    }
                    const packageFile = kebab.ROOT_CWD + 'package.json';
                    if (!await lFs.isFile(packageFile)) {
                        res.end('package.json not found');
                        return;
                    }
                    const wrtn = await lFs.putContent(packageFile, msg.content);
                    if (!wrtn) {
                        res.end('Failed to write package.json');
                        return;
                    }
                    break;
                }
                case 'vhost': {
                    if (req.method !== 'POST') {
                        res.end('Invalid method');
                        return;
                    }
                    const files = lText.parseJson<unknown>(body.body?.toString() ?? '');
                    if (!isVhostFiles(files)) {
                        res.end('Invalid vhost files');
                        return;
                    }
                    // --- 仅更新磁盘配置，是否 reload 由调用方决定 ---
                    const result = await replaceVhost(kebab.VHOST_CWD, files, (message, error) => {
                        lCore.display(`[master] [vhost] ${message}`, error);
                    });
                    res.end(result);
                    return;
                }
                case 'code': {
                    const previous = pendingCodeDeploy;
                    let finish!: () => void;
                    pendingCodeDeploy = new Promise<void>((resolve) => {
                        finish = resolve;
                    });
                    try {
                        await previous;
                        // --- 更新 code 代码包 ---
                        if (!body.file || req.method !== 'POST') {
                            res.end('Abnormal');
                            return;
                        }
                        const inputPath = msg.path;
                        if (typeof inputPath !== 'string') {
                            res.end('Invalid path');
                            return;
                        }
                        /** --- 最终更新的根目录 --- */
                        const targetPath = await resolvePathInside(kebab.ROOT_CWD, inputPath);
                        if (!targetPath) {
                            res.end('Invalid path');
                            return;
                        }
                        const rootReal = await fs.promises.realpath(kebab.ROOT_CWD);
                        const baseRelRaw = path.relative(rootReal, targetPath).replace(/\\/g, '/');
                        /** --- targetPath 相对运行根目录的前缀（根目录为空串，子目录以 / 结尾） --- */
                        const baseRel = baseRelRaw ? `${baseRelRaw}/` : '';
                        let syncDirs: string[] = [];
                        if (msg.fullDirs !== undefined) {
                            const requested = path.resolve(rootReal, inputPath.replace(/\\/g, '/').replace(/^\/+/, ''));
                            if (requested !== targetPath) {
                                res.end('Invalid code sync target');
                                return;
                            }
                            const dirs = await getCodeSyncDirs(rootReal, targetPath, msg.fullDirs);
                            if (!dirs) {
                                res.end('Invalid code sync directories');
                                return;
                            }
                            syncDirs = dirs;
                        }
                        const to = targetPath + path.sep;
                        const targetExists = await lFs.isDir(to);
                        if (!targetExists && msg.strict === '1') {
                            res.end(`[code][0] [${msg.strict}] Path not found: ${to}`);
                            return;
                        }
                        const buf = await lFs.getContent(body.file);
                        if (!buf) {
                            res.end('System error');
                            return;
                        }
                        const zip = await lZip.get(buf);
                        if (!zip) {
                            res.end('Zip error');
                            return;
                        }
                        const archiveEntries = zip.readDir('/', {
                            'hasChildren': true,
                            'hasDir': syncDirs.length > 0,
                        });
                        const archiveFiles = archiveEntries.filter(item => !item.isDirectory);
                        const archiveSize = archiveFiles.reduce((total, item) => total + item.uncompressedSize, 0);
                        if ((archiveFiles.length > 10_000) || (archiveSize > 512 * 1024 * 1024)) {
                            res.end('Archive limit exceeded');
                            return;
                        }
                        const rawList = await zip.getList();
                        /** --- 通过路径检查的 ZIP 文件，路径都以 / 开头 --- */
                        const ls: Record<string, Buffer | string> = {};
                        for (const archivePath in rawList) {
                            const normalizedPath = normalizeArchivePath(archivePath);
                            if (!normalizedPath || (ls[normalizedPath] !== undefined)) {
                                res.end('Invalid archive path');
                                return;
                            }
                            ls[normalizedPath] = rawList[archivePath];
                        }
                        // --- 预扫描：统一按相对运行根目录的路径定位包内和磁盘上的 Kebab 子项目 ---
                        /** --- .cga 锁定的目录集合（相对运行根目录），格式如 "www/pika/" --- */
                        const cgaLockedDirs = new Set<string>();
                        /** --- 含有 kebab.json 的目录集合（相对运行根目录），格式如 "www/pika/"，根目录为空字符串 --- */
                        const kebabProjectDirs = new Set<string>();
                        /** --- 本次部署涉及的目录集合（相对运行根目录） --- */
                        const touchedDirs = new Set<string>();
                        for (const scanPath in ls) {
                            const scanLio = scanPath.lastIndexOf('/');
                            const scanPat = `${baseRel}${scanPath.slice(1, scanLio + 1)}`;
                            // --- 排除目录里的 kebab.json 和 CGA 也不参与本次部署 ---
                            if (scanPat.toLowerCase().split('/').some(part => CODE_UPLOAD_RULES.excluded.has(part))) {
                                continue;
                            }
                            const scanFname = scanPath.slice(scanLio + 1);
                            touchedDirs.add(scanPat);
                            if (scanFname.toLowerCase() === 'kebab.json') {
                                kebabProjectDirs.add(scanPat);
                            }
                        }

                        // --- 补充扫描目标目录直至运行根目录的现存 kebab.json，防止通过子目录 path 绕过项目白名单 ---
                        for (const dir of touchedDirs) {
                            const dirs = dir ? dir.split('/').filter(Boolean) : [];
                            for (let i = dirs.length; i >= 0; --i) {
                                const currentDir = i ? dirs.slice(0, i).join('/') + '/' : '';
                                if (kebabProjectDirs.has(currentDir)) {
                                    break;
                                }
                                if (await lFs.isFile(path.join(rootReal, currentDir, 'kebab.json'))) {
                                    kebabProjectDirs.add(currentDir);
                                    break;
                                }
                            }
                        }

                        // --- 只有允许写入的 CGA 才排除其同名源码目录，避免上传源码泄露 ---
                        for (const archivePath in ls) {
                            if (!archivePath.toLowerCase().endsWith('.cga')) {
                                continue;
                            }
                            const directory = `${baseRel}${archivePath.slice(1, archivePath.lastIndexOf('/') + 1)}`;
                            if (!isCodeUploadDirExcluded(directory, cgaLockedDirs, kebabProjectDirs)) {
                                cgaLockedDirs.add(`${baseRel}${archivePath.slice(1, -4)}`.toLowerCase() + '/');
                            }
                        }

                        // --- 按安全与过滤规则筛选可部署文件（全部按相对运行根目录判定，防止子目录 path 绕过） ---
                        const files = new Set<string>();
                        for (const archivePath in ls) {
                            const slash = archivePath.lastIndexOf('/');
                            const directory = `${baseRel}${archivePath.slice(1, slash + 1)}`;
                            const rootArchivePath = `${baseRel}${archivePath.slice(1)}`;
                            const name = archivePath.slice(slash + 1);
                            const lower = name.toLowerCase();
                            if (
                                CODE_UPLOAD_RULES.files.has(lower) ||
                                CODE_UPLOAD_RULES.suffixes.some(suffix => lower.endsWith(suffix)) ||
                                CODE_UPLOAD_RULES.paths.has(rootArchivePath.toLowerCase()) ||
                                isCodeUploadDirExcluded(directory, cgaLockedDirs, kebabProjectDirs)
                            ) {
                                continue;
                            }
                            if (lower === 'kebab.json' && hasSensitiveConfig(ls[archivePath])) {
                                continue;
                            }
                            files.add(archivePath);
                        }

                        // --- 全量模式：校验每个目录非空并预先扫描待清理的旧文件与子目录 ---
                        let staleFiles: string[] = [];
                        let staleDirs: string[] = [];
                        if (syncDirs.length) {
                            const missing = syncDirs.find(directory => {
                                for (const file of files) {
                                    if (!file.startsWith(`/${directory}`)) {
                                        continue;
                                    }
                                    const name = file.slice(file.lastIndexOf('/') + 1).toLowerCase();
                                    if (!CODE_CLEANUP_RULES.files.has(name)) {
                                        return false;
                                    }
                                }
                                return true;
                            });
                            if (missing !== undefined) {
                                res.end(`No deployable files in code sync directory: ${missing || '.'}`);
                                return;
                            }
                            const archiveDirs = new Set<string>();
                            for (const entry of archiveEntries) {
                                if (!entry.isDirectory) {
                                    continue;
                                }
                                const normalized = normalizeArchivePath(entry.path + entry.name);
                                if (!normalized) {
                                    res.end('Invalid archive directory');
                                    return;
                                }
                                const directory = `${baseRel}${normalized.slice(1)}/`;
                                if (!isCodeUploadDirExcluded(directory, cgaLockedDirs, kebabProjectDirs)) {
                                    archiveDirs.add(`${normalized}/`);
                                }
                            }
                            const scan = await findStaleCode(targetPath, syncDirs, files, archiveDirs);
                            if (typeof scan === 'string') {
                                res.end(`Failed to scan code sync directory: ${scan}`);
                                return;
                            }
                            staleFiles = scan.files;
                            staleDirs = scan.dirs;
                        }

                        // --- 写入本次发布文件 ---
                        if (!targetExists && !await lFs.mkdir(to)) {
                            res.end(`Failed to create directory: ${to}`);
                            return;
                        }
                        for (const archivePath of files) {
                            const lio = archivePath.lastIndexOf('/');
                            const pat = archivePath.slice(1, lio + 1);
                            const fname = archivePath.slice(lio + 1);
                            const inSyncDir = syncDirs.some(dir => pat.startsWith(dir));
                            // --- 看文件夹是否存在 ---
                            const targetDir = await resolvePathInside(to, pat);
                            if (!targetDir || (inSyncDir && targetDir !== path.resolve(to, pat))) {
                                res.end('Invalid archive directory');
                                return;
                            }
                            if (pat && !await lFs.isDir(targetDir)) {
                                if (msg.strict === '1') {
                                    res.end(`[code][1] [${msg.strict}] Path not found: ${targetDir}`);
                                    return;
                                }
                                if (!await lFs.mkdir(targetDir)) {
                                    res.end(`Failed to create directory: ${targetDir}`);
                                    return;
                                }
                            }
                            const targetFile = await resolvePathInside(to, pat + fname);
                            if (!targetFile || (inSyncDir && targetFile !== path.resolve(to, pat + fname))) {
                                res.end('Invalid archive file');
                                return;
                            }
                            // --- 覆盖或创建文件 ---
                            if ((msg.strict === '1') && !await lFs.isFile(targetFile)) {
                                res.end(`[code][2] [${msg.strict}] Path not found: ${targetFile}`);
                                return;
                            }
                            if (!await lFs.putContent(targetFile, ls[archivePath])) {
                                res.end(`Failed to write file: ${targetFile}`);
                                return;
                            }
                        }

                        // --- 全量模式：写入全部成功后删除旧文件 ---
                        for (const file of staleFiles) {
                            if (!await lFs.unlink(file)) {
                                res.end(`Failed to remove stale code file: ${file}`);
                                return;
                            }
                        }
                        // --- 从最内层向外删空目录，保留仍含配置、链接或其他文件的目录 ---
                        for (const directory of staleDirs) {
                            try {
                                await fs.promises.rmdir(directory);
                            }
                            catch (error) {
                                const code = (error as NodeJS.ErrnoException).code;
                                if (code !== 'ENOENT' && code !== 'ENOTEMPTY' && code !== 'EEXIST') {
                                    res.end(`Failed to remove stale code directory: ${directory}`);
                                    return;
                                }
                            }
                        }
                        // --- 检查是否更新 config ---
                        const configType = msg.config;
                        if (configType === '1') {
                            /** --- 本次部署要更新的静态版本号 --- */
                            const staticVer = lTime.format(null, 'YmdHis');
                            for (const kdir of kebabProjectDirs) {
                                const projectFile = path.join(rootReal, kdir, 'kebab.json');
                                if (!await lFs.isFile(projectFile)) {
                                    continue;
                                }
                                const projectContent = await lFs.getContent(projectFile, 'utf8');
                                if (!projectContent) {
                                    res.end(`Failed to read file: ${projectFile}`);
                                    return;
                                }
                                const projectJson = lText.parseJson<any>(projectContent);
                                if (!projectJson) {
                                    res.end(`Invalid config: ${projectFile}`);
                                    return;
                                }
                                projectJson.set ??= {};
                                projectJson.set.staticVer = staticVer;
                                if (!await lFs.putContent(projectFile, lText.stringifyJson(projectJson, 4), {
                                    'encoding': 'utf8'
                                })) {
                                    res.end(`Failed to write file: ${projectFile}`);
                                    return;
                                }
                            }
                        }
                        else if (configType === '2') {
                            const configContent = await lFs.getContent(kebab.CONF_CWD + 'config.json', 'utf8');
                            if (!configContent) {
                                res.end(`Failed to read file: ${kebab.CONF_CWD}config.json`);
                                return;
                            }
                            if (!await lFs.putContent(kebab.CONF_CWD + 'config.json', configContent.replace(/"staticVer": ".+?"/, `"staticVer": "${lTime.format(null, 'YmdHis')}"`), {
                                'encoding': 'utf8'
                            })) {
                                res.end(`Failed to write file: ${kebab.CONF_CWD}config.json`);
                                return;
                            }
                        }
                        break;
                    }
                    finally {
                        finish();
                        if (body.file) {
                            await fs.promises.unlink(body.file).catch(() => {});
                        }
                    }
                }
                case 'log': {
                    // --- 获取日志信息 ---
                    const format = lCore.globalConfig.logFormat ?? 'jsonl';
                    const ext = format === 'jsonl' ? '.jsonl' : '.csv';
                    const fend = msg.fend ?? '';
                    if (
                        (typeof msg.hostname !== 'string') ||
                        (typeof msg.path !== 'string') ||
                        !/^[\w.-]+$/.test(msg.hostname) ||
                        !/^(?:|-[\w-]+)$/.test(fend) ||
                        !/^[\w./-]+$/.test(msg.path)
                    ) {
                        res.end('Invalid log path');
                        return;
                    }
                    const logPath = await resolvePathInside(
                        kebab.LOG_CWD,
                        `${msg.hostname}${fend}/${msg.path}${ext}`
                    );
                    if (!logPath) {
                        res.end('Invalid log path');
                        return;
                    }
                    if (!await lFs.isFile(logPath)) {
                        res.end(lText.stringifyJson({
                            'result': 1,
                            'data': null,
                        }));
                        return;
                    }
                    let limit = Number.isSafeInteger(msg.limit) ? msg.limit as number : 100;
                    const offset = Number.isSafeInteger(msg.offset) ? msg.offset as number : 0;
                    limit = Math.min(Math.max(limit, 1), 1000);
                    if (offset < 0) {
                        res.end('Invalid offset');
                        return;
                    }
                    if (msg.search && ((typeof msg.search !== 'string') || (msg.search.length > 500) || msg.search.includes('\0'))) {
                        res.end('Invalid search');
                        return;
                    }
                    /** --- 搜索词用换行分隔，命中其中一个就算匹配 --- */
                    const search = msg.search ? (msg.search as string).split('\n') : null;
                    /** --- CSV 返回字段数组，JSONL 返回解析后的对象 --- */
                    const list: string[][] | kebab.Json[] = [];
                    let total = 0;
                    let skipHeader = format === 'csv';
                    // --- 统计匹配行数并取出当前页，跳过 CSV 表头 ---
                    const consumeLine = (line: string): void => {
                        if (skipHeader) {
                            skipHeader = false;
                            return;
                        }
                        if (search && !search.some(pattern => line.includes(pattern))) {
                            return;
                        }
                        const index = total++;
                        // --- 搜索时按匹配行数分页，解析失败也占一行 ---
                        // --- 不搜索时跳过无效 JSON，继续读到当前页填满 ---
                        if (index < offset || list.length >= limit || search && index >= offset + limit) {
                            return;
                        }
                        if (format === 'jsonl') {
                            const item = lText.parseJson<kebab.Json>(line);
                            if (item) {
                                (list as kebab.Json[]).push(item);
                            }
                        }
                        else if (!search || line) {
                            (list as string[][]).push(lText.parseCsvLine(line));
                        }
                    };
                    // --- 文件只读一遍，同时统计行数并取出当前页；读失败时返回 500 ---
                    await new Promise<void>((resolve, reject) => {
                        let packet = '';
                        lFs.createReadStream(logPath, { 'encoding': 'utf8' }).on('data', (chunk: string) => {
                            let start = 0;
                            let end = chunk.indexOf('\n');
                            while (end !== -1) {
                                consumeLine(packet + chunk.slice(start, end));
                                packet = '';
                                start = end + 1;
                                end = chunk.indexOf('\n', start);
                            }
                            packet += chunk.slice(start);
                        }).on('end', () => {
                            if (packet) {
                                consumeLine(packet);
                            }
                            resolve();
                        }).on('error', reject);
                    });
                    res.end(lText.stringifyJson({
                        'result': 1,
                        'list': list,
                        'total': total,
                    }));
                    return;
                }
                case 'monitor-events': {
                    // --- 按天分页查询监控事件摘要 ---
                    const result = await sMonitorFiles.getEvents(
                        path.join(kebab.LOG_CWD, 'monitor'),
                        msg.path ?? lTime.format(null, 'Y/m/d'),
                        msg.offset ?? 0,
                        msg.limit ?? 20,
                    );
                    res.setHeader('cache-control', 'no-store');
                    res.end(lText.stringifyJson(result === false ? { 'result': 0 } : {
                        'result': 1,
                        ...result,
                    }));
                    return;
                }
                case 'monitor-event': {
                    // --- 查询单条监控事件详情与文件清单 ---
                    const data = await sMonitorFiles.getEvent(path.join(kebab.LOG_CWD, 'monitor'), msg.path);
                    res.setHeader('cache-control', 'no-store');
                    res.end(lText.stringifyJson(data === false ? { 'result': 0 } : {
                        'result': 1,
                        'data': data,
                    }));
                    return;
                }
                case 'monitor-file': {
                    // --- 校验目标诊断文件及预览权限 ---
                    const file = await sMonitorFiles.getFile(path.join(kebab.LOG_CWD, 'monitor'), msg.path);
                    res.setHeader('cache-control', 'no-store');
                    if (file === false || (msg.preview !== undefined && typeof msg.preview !== 'boolean')) {
                        res.writeHead(400);
                        res.end();
                        return;
                    }
                    if (file === null) {
                        res.writeHead(404);
                        res.end();
                        return;
                    }
                    if (msg.preview && file.info.preview === null) {
                        res.writeHead(file.stat.size > sMonitorFiles.PREVIEW_LIMIT ? 413 : 415);
                        res.end();
                        return;
                    }

                    // --- 设置响应头并流式输出文件 ---
                    let contentType = 'application/octet-stream';
                    if (msg.preview) {
                        contentType = file.info.preview === 'json'
                            ? 'application/json; charset=utf-8'
                            : 'text/plain; charset=utf-8';
                    }
                    res.setHeader('content-type', contentType);
                    res.setHeader('x-content-type-options', 'nosniff');
                    res.setHeader('x-kebab-monitor-file', '1');
                    res.setHeader('content-disposition', `attachment; filename="${file.info.name}"`);
                    res.setHeader('content-length', file.stat.size);
                    if (file.stat.size === 0) {
                        res.end();
                        return;
                    }
                    // --- 直接发送文件流，不把整个文件读入内存或压缩；客户端断开时 pipeline 会关闭文件流 ---
                    try {
                        await stream.pipeline(fs.createReadStream(file.path, { 'start': 0, 'end': file.stat.size - 1 }), res);
                    }
                    catch {
                        res.destroy();
                    }
                    return;
                }
                case 'ls': {
                    // --- 获取目录内文件/文件夹列表 ---
                    if (typeof msg.path !== 'string') {
                        res.end('Invalid path');
                        return;
                    }
                    const targetPath = await resolvePathInside(kebab.ROOT_CWD, msg.path);
                    if (targetPath === null) {
                        res.end('Invalid path');
                        return;
                    }
                    res.end(lText.stringifyJson({
                        'result': 1,
                        'data': (await lFs.readDir(targetPath, msg.encoding)).map(item => ({
                            'isFile': item.isFile(),
                            'isDirectory': item.isDirectory(),
                            'isSymbolicLink': item.isSymbolicLink(),
                            'name': item.name,
                        })),
                    }));
                    return;
                }
                default: {
                    res.end('Not command: ' + msg.action);
                    return;
                }
            }
            res.end('Done');
        })().catch(function(e) {
            lCore.display('[master] [createRpcListener]', e);
            if (res.headersSent) {
                res.destroy();
                return;
            }
            res.writeHead(500);
            res.end('Failed');
        });
    }).listen(lCore.globalConfig.rpcPort);
}

/**
 * --- 通知 worker 停止接收新连接，等它退出 ---
 * @param worker 要停止的 worker
 * @param waitForever 是否一直等现有连接结束；stop 为 true，restart 或替换失联 worker 时为 false（最多等一小时）
 * @returns worker 退出后完成
 */
function stopWorker(worker: cluster.Worker, waitForever = true): Promise<void> {
    if (worker.isDead()) {
        return Promise.resolve();
    }
    return new Promise((resolve) => {
        worker.once('exit', () => { resolve(); });
        try {
            if (worker.isConnected()) {
                worker.send({
                    'action': 'stop',
                    'waitForever': waitForever,
                }, (e: Error | null) => {
                    if (e) {
                        lCore.display(`[master] Failed to notify worker ${worker.process.pid ?? 'undefined'} to stop, using SIGTERM.`, e);
                        if (!worker.isDead()) {
                            worker.process.kill('SIGTERM');
                        }
                    }
                });
                return;
            }
            worker.process.kill('SIGTERM');
        }
        catch (e: unknown) {
            lCore.display(`[master] Failed to notify worker ${worker.process.pid ?? 'undefined'} to stop, using SIGTERM.`, e);
            worker.process.kill('SIGTERM');
        }
    });
}

/**
 * --- 通知所有 worker 停止，等它们退出后再退出 master ---
 * @returns 全部 worker 退出后完成
 */
async function gracefulStop(): Promise<void> {
    if (stopPromise) {
        return stopPromise;
    }
    stopping = true;
    stopPromise = (async (): Promise<void> => {
        lCore.display('[master] Graceful stop started.');
        // --- 旧 worker 可能已从 workerList 移除，但还有请求没结束，也要等它退出 ---
        const workers = Object.values(cluster.workers ?? {}).filter(
            (worker): worker is cluster.Worker => worker !== undefined
        );
        await Promise.all([
            ...workers.map(worker => stopWorker(worker)),
            indManager ? indManager.stopAll() : Promise.resolve(),
        ]);
        lCore.display('[master] Graceful stop completed.');
        process.exit(0);
    })();
    return stopPromise;
}

/**
 * --- 同时收到多次重启请求时，只执行一次重启 ---
 * @returns 本次重启完成后结束，旧 worker 可能还在处理请求
 */
function restartWorkers(): Promise<void> {
    restartPromise ??= restartWorkerList().finally(() => {
        restartPromise = null;
    });
    return restartPromise;
}

/**
 * --- 重启所有 worker：先启动新进程，等它监听端口后再停止旧进程 ---
 * @returns 本次重启完成后结束，旧 worker 可能还在处理请求
 */
async function restartWorkerList(): Promise<void> {
    await workerCheckPromise;
    if (stopping) {
        return;
    }
    // --- 先把旧 worker 记下来，后面创建新 worker 会改动 workerList ---
    const oldEntries: Array<{
        'pid': string;
        'cpu': number;
        'worker': cluster.Worker;
    }> = [];
    for (const pid in workerList) {
        oldEntries.push({
            'pid': pid,
            'cpu': workerList[pid].cpu,
            'worker': workerList[pid].worker
        });
    }
    // --- 阶段 1：创建新进程并等待其监听端口就绪 ---
    for (const entry of oldEntries) {
        if (stopping) {
            return;
        }
        const newWorker = await createChildProcess(entry.cpu);
        if (newWorker) {
            await waitForWorkerListening(newWorker);
        }
    }
    // --- 阶段 2：停止旧进程 ---
    for (const entry of oldEntries) {
        if (stopping) {
            return;
        }
        delete workerList[entry.pid];
        stopWorker(entry.worker, false).catch((e: unknown) => {
            lCore.display('[master] [restartWorkerList] [stopWorker]', e);
        });
    }
    // --- 刷新 KV 配置并重扫 ind/<name>/ind.json 增量对齐托管 ind，同时联动重启 restartWithWeb: true 的项 ---
    if (!stopping && indManager) {
        await reloadIndConfig(true);
    }
}

/**
 * --- 同步刷新 Master 的 KV 配置，并重新扫描 ind/<name>/ind.json 增量对齐托管列表 ---
 * @param restartWithWeb 是否同时重启保留且启用了 restartWithWeb 的 ind（仅 Web restart 时为 true）
 */
async function reloadIndConfig(restartWithWeb = false): Promise<void> {
    if (!indManager) {
        return;
    }
    const content = await lFs.getContent(kebab.CONF_CWD + 'config.json', 'utf8');
    if (content) {
        const config = lText.parseJson<Record<string, kebab.Json>>(content);
        if (config) {
            lCore.resolveEnvVars(config);
            if (config.kv && typeof config.kv === 'object') {
                lCore.globalConfig.kv = config.kv;
            }
        }
    }
    const nextConfigs = await masterInd.discoverIndConfigs(kebab.IND_CWD);
    await indManager.reload(nextConfigs, { 'restartWithWeb': restartWithWeb });
}

/**
 * --- 检查失联 worker，同一时间只检查一次；重启或停止时跳过 ---
 * @returns 本次失联检查结束后完成
 */
function checkWorkerLost(): Promise<void> {
    if (stopping || restartPromise) {
        return Promise.resolve();
    }
    workerCheckPromise ??= recoverLostWorkers().finally(() => {
        workerCheckPromise = null;
    });
    return workerCheckPromise;
}

/**
 * --- 替换超过 30 秒没发心跳的 worker ---
 * @returns 完成失联 worker 的替换
 */
async function recoverLostWorkers(): Promise<void> {
    const now = Date.now();
    for (const pid in workerList) {
        const entry = workerList[pid];
        if (now - entry.hbtime < 30000) {
            // --- 距离上次心跳，小于 30 秒，正常 ---
            // --- 子线程 10 秒发送一次心跳 ---
            continue;
        }
        // --- 超过 30 秒没收到心跳，停止旧 worker 并启动一个新的，避免旧进程恢复后继续发心跳 ---
        lCore.display(`[master] Worker ${pid} lost.`);
        delete workerList[pid];
        stopWorker(entry.worker, false).catch((e: unknown) => {
            lCore.display('[master] [recoverLostWorkers] [stopWorker]', e);
        });
        await createChildProcess(entry.cpu);
    }
}

/**
 * --- 创建一个新的子进程 ---
 * @param cpu CPU ID
 */
async function createChildProcess(cpu: number): Promise<cluster.Worker | null> {
    if (stopping) {
        return null;
    }
    const worker = cluster.fork();
    // --- 先监听 error 再做异步操作，避免 IPC 发送失败时导致 master 退出 ---
    worker.on('error', (e: Error) => {
        lCore.display(`[master] Worker ${worker.process.pid ?? 'undefined'} error.`, e);
    });
    if (!worker.process.pid) {
        return null;
    }
    workerList[worker.process.pid] = {
        'worker': worker,
        'cpu': cpu,
        'hbtime': Date.now()
    };
    // --- 如果是支持将线程放到对应的 CPU，则执行相关操作 ---
    if (!os.type().toLowerCase().includes('windows')) {
        // --- 非 Windows ---
        const cpr = await lCore.exec(`taskset -cp ${cpu} ${worker.process.pid}`);
        lCore.display(cpr);
        lCore.display(`[master] Worker ${worker.process.pid} start on cpu #${cpu}.`);
    }
    // --- 监听子进程发来的讯息，并扩散给所有子进程 ---
    worker.on('message', function(msg: kebab.Json) {
        try {
            switch (msg.action) {
                case 'global': {
                    if (typeof msg.key !== 'string' || msg.key === '__proto__' || msg.key === 'constructor' || msg.key === 'prototype') {
                        break;
                    }
                    // --- 为所有子进程更新 global 变量 ---
                    for (const pid in workerList) {
                        workerList[pid].worker.send({
                            'action': 'global',
                            'key': msg.key,
                            'data': msg.data
                        });
                    }
                    // --- 更新 master 的数据 ---
                    if (msg.data === undefined || msg.data === null) {
                        delete lCore.global[msg.key];
                        break;
                    }
                    lCore.global[msg.key] = msg.data;
                    break;
                }
                case 'hbtime': {
                    // --- 获得子进程发来的 10 秒一次的心跳 ---
                    if (!workerList[msg.pid]) {
                        // --- 线程存在，主进程记录里没找到 ---
                        lCore.display(`[master] Worker ${msg.pid} not found.`);
                        break;
                    }
                    workerList[msg.pid].hbtime = Date.now();
                    break;
                }
                case 'ws-broadcast': {
                    // --- 将 WebSocket 广播消息转发给所有其他子进程 ---
                    for (const pid in workerList) {
                        if (workerList[pid].worker === worker) {
                            continue;
                        }
                        workerList[pid].worker.send({
                            'action': 'ws-broadcast',
                            'channel': msg.channel,
                            'data': msg.data,
                        });
                    }
                    break;
                }
            }
        }
        catch (e) {
            lCore.display('[createChildProcess] [message]', e);
        }
    });
    // --- 将主线程的全局变量传给这个新建的子线程 ---
    if (Object.keys(lCore.global).length) {
        worker.send({
            'action': 'global',
            'key': '__init__',
            'data': lCore.global
        });
    }
    return worker;
}

/**
 * --- 开发模式下的文件监听自动重载（HMR），仅在 debug: true 时启用 ---
 */
function startFileWatcher(): void {
    if (!lCore.globalConfig.debug) {
        return;
    }
    /** --- 防抖定时器 --- */
    let debounceTimer: NodeJS.Timeout | null = null;
    /** --- 是否正在重启中 --- */
    let restarting = false;
    /** --- 本轮防抖窗口内待重启的目标集合 --- */
    let pendingWorkers = false;
    let pendingAllInds = false;
    let pendingIndConfigReload = false;
    const pendingIndNames = new Set<string>();
    /**
     * --- 跳过依赖、日志、临时及非运行目录，避免监听太多文件而用完系统额度（ENOSPC）---
     */
    const SKIP_DIRS = new Set(['node_modules', 'log', 'ftmp', 'abox']);

    /** --- 触发 worker 或定向 ind 重载 --- */
    const triggerReload = (formatName: string, scope: 'www' | 'ind' | 'shared', indName?: string, indConfigChanged = false): void => {
        if (scope === 'www') {
            pendingWorkers = true;
        }
        else if (scope === 'ind') {
            if (indConfigChanged) {
                pendingIndConfigReload = true;
            }
            else if (indName) {
                pendingIndNames.add(indName);
            }
        }
        else {
            pendingWorkers = true;
            pendingAllInds = true;
        }
        if (debounceTimer) {
            clearTimeout(debounceTimer);
        }
        // --- 防抖：500ms 内多次变化只触发一次 ---
        debounceTimer = setTimeout(() => {
            debounceTimer = null;
            if (restarting) {
                return;
            }
            const reloadWorkers = pendingWorkers;
            const reloadAllInds = pendingAllInds;
            const syncIndConfigs = pendingIndConfigReload;
            const reloadIndNames = Array.from(pendingIndNames);
            pendingWorkers = false;
            pendingAllInds = false;
            pendingIndConfigReload = false;
            pendingIndNames.clear();

            if (!reloadWorkers && !reloadAllInds && !syncIndConfigs && !reloadIndNames.length) {
                return;
            }
            restarting = true;
            lCore.display(`[HMR] File changed: ${formatName}, reloading...`);
            const tasks: Array<Promise<unknown>> = [];
            if (reloadWorkers) {
                tasks.push(restartWorkers());
            }
            if (indManager) {
                const manager = indManager;
                tasks.push((async (): Promise<void> => {
                    if (syncIndConfigs) {
                        await reloadIndConfig(false);
                    }
                    if (reloadAllInds) {
                        await manager.restartAllRunning();
                    }
                    else {
                        for (const name of reloadIndNames) {
                            if (manager.has(name)) {
                                await manager.restart(name);
                            }
                        }
                    }
                })());
            }
            Promise.all(tasks).then(() => {
                restarting = false;
                lCore.display('[HMR] Reload completed.');
            }).catch((e) => {
                restarting = false;
                lCore.display('[HMR] Reload error:', e);
            });
        }, 500);
    };

    /**
     * --- 逐层找出要监听的子目录，跳过 SKIP_DIRS 中的目录和隐藏目录 ---
     * @param dir 当前目录路径
     * @param result 收集结果数组
     */
    const collectDirs = async (dir: string, result: string[]): Promise<void> => {
        let entries: fs.Dirent[];
        try {
            entries = await fs.promises.readdir(dir, { 'withFileTypes': true });
        }
        catch (e: unknown) {
            lCore.display(`[HMR] Cannot scan directory: ${dir}`, e);
            return;
        }
        for (const entry of entries) {
            if (!entry.isDirectory()) {
                continue;
            }
            // --- 跳过隐藏目录（以 . 开头）及无需监听的目录 ---
            if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) {
                continue;
            }
            const subDir = `${dir}/${entry.name}`;
            result.push(subDir);
            await collectDirs(subDir, result);
        }
    };

    /**
     * --- 逐个监听筛选后的目录，避免连 .git 等已跳过的目录也一起监听 ---
     * @param dir 要监听的根目录路径
     * @param scope 目录作用域（www 仅重启 worker，ind 定向重启对应 ind，shared 两者都重启）
     */
    const watchDir = async (dir: string, scope: 'www' | 'ind' | 'shared'): Promise<void> => {
        // --- 去除末尾的路径分隔符，防止拼接时产生双斜杠 ---
        dir = dir.replace(/\/+$/, '');
        if (!await lFs.isDir(dir)) {
            return;
        }
        // --- 收集所有需要监听的目录（含根目录本身）---
        const dirs = [dir];
        await collectDirs(dir, dirs);
        for (const d of dirs) {
            try {
                const watcher = fs.watch(d, (eventType, filename) => {
                    if (!filename) {
                        return;
                    }
                    const formatName = filename.replace(/\\/g, '/');
                    // --- 仅关注 .js 文件和 .json 配置文件的变更 ---
                    if (!formatName.endsWith('.js') && !formatName.endsWith('.json')) {
                        return;
                    }
                    let indName: string | undefined;
                    let indConfigChanged = false;
                    if (scope === 'ind') {
                        const rel = path.relative(dir, `${d}/${formatName}`).replace(/\\/g, '/');
                        const parts = rel.split('/');
                        indName = parts[0];
                        indConfigChanged = parts.length === 2 && parts[1] === 'ind.json';
                    }
                    triggerReload(formatName, scope, indName, indConfigChanged);
                });
                watcher.on('error', (err) => {
                    lCore.display(`[HMR] Watcher error on ${d}:`, err);
                });
            }
            catch (err) {
                lCore.display(`[HMR] Cannot watch directory: ${d}`, err);
            }
        }
        lCore.display(`[HMR] Watching directory: ${dir} (${dirs.length} dirs)`);
    };

    // --- 监听用户项目、独立任务、自定义库及模型目录 ---
    const watchTargets: Array<{ 'dir': string; 'scope': 'www' | 'ind' | 'shared'; }> = [
        { 'dir': kebab.WWW_CWD, 'scope': 'www' },
        { 'dir': kebab.IND_CWD, 'scope': 'ind' },
        { 'dir': kebab.LIB_CWD, 'scope': 'shared' },
        { 'dir': kebab.MOD_CWD, 'scope': 'shared' },
    ];
    for (const target of watchTargets) {
        watchDir(target.dir, target.scope).catch((e: unknown) => {
            lCore.display(`[HMR] Cannot watch directory: ${target.dir}`, e);
        });
    }
}

/**
 * --- 启动 Master 定时日志清理任务，按保留天数与容量上限清理过期日志 ---
 */
function startLogCleaner(): void {
    const intervalMs = masterLogClean.getCleanIntervalMs(lCore.globalConfig.logRetention);
    if (intervalMs <= 0) {
        return;
    }
    let cleaning = false;
    const runClean = (): void => {
        if (cleaning || stopping) {
            return;
        }
        cleaning = true;
        masterLogClean.cleanLogs(kebab.LOG_CWD, lCore.globalConfig.logRetention).then((res) => {
            if (res.removedDirs || res.removedMonitorEvents) {
                lCore.display(
                    `[master] [logClean] removed ${res.removedDirs} day dir(s), ` +
                    `${res.removedMonitorEvents} monitor event(s) (${lText.sizeFormat(res.freedMonitorBytes)}).`
                );
            }
        }).catch((e: unknown) => {
            lCore.display('[master] [logClean]', e);
        }).finally(() => {
            cleaning = false;
        });
    };
    // --- 启动后延迟 60 秒执行首次清理，避免影响启动期 I/O ---
    setTimeout(runClean, 60_000).unref();
    setInterval(runClean, intervalMs).unref();
}

run().catch(function(e): void {
    lCore.display('[master] ------ [Process fatal Error] ------');
    lCore.display(e);
});
