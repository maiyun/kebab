/**
 * Project: Kebab, User: JianSuoQiYue
 * Date: 2026-12-23
 * --- Master 托管 ind 进程管理：支持 node 单机独立子进程与 cluster 同 KV 全集群选主单例 ---
 */

// --- 系统 ---
import * as cp from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
// --- 库和定义 ---
import * as kebab from '#kebab/index.js';
import * as lCore from '#kebab/lib/core.js';
import * as lKv from '#kebab/lib/kv.js';
import * as lText from '#kebab/lib/text.js';

// ================
// --- 公开类型 ---
// ================

/** --- 附带目录名的 ind 托管配置输入 --- */
export interface INamedIndConfig extends lCore.IIndConfig {
    /** --- ind 目录名（对应 ind/<name>/index.js） --- */
    'name': string;
}

/** --- 归一化后的单条 ind 托管配置 --- */
export interface INormalizedIndConfig {
    /** --- ind 目录名 --- */
    'name': string;
    /** --- 运行模式 --- */
    'mode': lCore.TIndMode;
    /** --- 目标实例数，cluster 模式固定为 1 --- */
    'instances': number;
    /** --- cluster 模式 KV 锁租约秒数 --- */
    'ttl': number;
    /** --- 是否跟随 Web restart 一起重启 --- */
    'restartWithWeb': boolean;
    /** --- 异常退出后是否自动拉起 --- */
    'autoRestart': boolean;
    /** --- 优雅退出超时（毫秒） --- */
    'stopTimeoutMs': number;
}

/** --- cluster 模式使用的 KV 分布式锁客户端最小契约 --- */
export interface IIndLockClient {
    /** --- 尝试抢占租约锁，返回令牌、null（已被占用）或 false（KV 异常） --- */
    'lock': (key: string, ttl: number, token?: string) => Promise<string | null | false>;
    /** --- 续期租约锁，返回 1（成功）、0（已失锁）或 false（KV 异常） --- */
    'renewLock': (key: string, token: string, ttl: number) => Promise<number | false>;
    /** --- 释放租约锁，返回 1（成功）、0（已失效）或 false（KV 异常） --- */
    'unlock': (key: string, token: string) => Promise<number | false>;
}

/** --- IndManager 构造选项（可用于覆盖运行时依赖与测试调参） --- */
export interface IIndManagerOptions {
    /** --- 托管子进程入口文件路径，默认指向 sys/ind.js --- */
    'runnerPath'?: string;
    /** --- 子进程工作目录，默认 kebab.ROOT_CWD --- */
    'cwd'?: string;
    /** --- 日志输出函数，默认 lCore.display --- */
    'log'?: (...args: unknown[]) => void;
    /** --- 获取 KV 锁客户端的回调，默认按 globalConfig.kv 创建 --- */
    'getLockClient'?: () => IIndLockClient | null;
    /** --- 自定义子进程创建函数，默认 child_process.fork --- */
    'forkFn'?: typeof cp.fork;
    /** --- cluster 模式续期间隔覆盖（毫秒）；未指定时按 floor(ttl * 1000 / 3) 计算 --- */
    'renewIntervalMs'?: number;
    /** --- cluster 模式热备抢锁轮询间隔覆盖（毫秒） --- */
    'standbyPollMs'?: number;
    /** --- 异常崩溃退避基础等待（毫秒），默认 1000 --- */
    'backoffBaseMs'?: number;
    /** --- 异常崩溃退避上限（毫秒），默认 30000 --- */
    'backoffMaxMs'?: number;
    /** --- 连续稳定运行超过该时长后清零崩溃计数（毫秒），默认 60000 --- */
    'stableResetMs'?: number;
}

/** --- 单个托管子进程槽位状态 --- */
interface ISlotRuntime {
    /** --- 槽位编号（0 起） --- */
    'slot': number;
    /** --- 子进程句柄 --- */
    'child': cp.ChildProcess | null;
    /** --- 本次启动时间戳（毫秒） --- */
    'startedAt': number;
    /** --- 最近一次收到心跳的时间戳（毫秒） --- */
    'hbtime': number;
    /** --- 当前是否由管理器主动触发停止 --- */
    'stopping': boolean;
    /** --- 连续崩溃次数 --- */
    'consecutiveFailures': number;
    /** --- 等待退避重启的定时器 --- */
    'backoffTimer': NodeJS.Timeout | null;
}

/** --- 单条托管 ind 的运行时状态 --- */
interface IManagedInd {
    /** --- 归一化配置 --- */
    'config': INormalizedIndConfig;
    /** --- 目标期望状态 --- */
    'desired': 'running' | 'stopped';
    /** --- 当前对外状态 --- */
    'state': lCore.TIndState;
    /** --- cluster 模式当前是否持锁为主节点 --- */
    'leader': boolean;
    /** --- cluster 模式当前锁令牌 --- */
    'lockToken': string | null;
    /** --- cluster 模式最近一次续租成功时间戳（毫秒） --- */
    'lastRenewAt': number;
    /** --- cluster 模式连续续租通信失败次数 --- */
    'renewFailures': number;
    /** --- cluster 模式续租定时器 --- */
    'renewTimer': NodeJS.Timeout | null;
    /** --- cluster 模式续租进行中防重入标志 --- */
    'renewing': boolean;
    /** --- cluster 模式热备/错误重试抢锁定时器 --- */
    'pollTimer': NodeJS.Timeout | null;
    /** --- 各实例槽位映射（slot => runtime） --- */
    'slots': Map<number, ISlotRuntime>;
    /** --- 累计自动拉起次数 --- */
    'restarts': number;
    /** --- 最近一次启动时间戳（毫秒） --- */
    'startedAt': number;
    /** --- 最近一次错误说明 --- */
    'lastError': string;
    /** --- 同名 ind 控制操作串行队列，避免 start/stop/restart/失锁回收交错 --- */
    'opQueue': Promise<void>;
}

// ================
// --- 内部常量 ---
// ================

/** --- 合法的 ind 目录名正则 --- */
export const IND_NAME_PATTERN = /^[a-zA-Z0-9_-]+$/;

/** --- cluster 模式 KV 锁键前缀 --- */
const IND_LOCK_PREFIX = 'kebab:ind:lock:';

/** --- node 模式允许的最大单机实例数 --- */
const MAX_NODE_INSTANCES = 64;

/** --- cluster 模式默认租约 TTL（秒） --- */
const DEFAULT_CLUSTER_TTL = 30;

/** --- cluster 模式最小租约 TTL（秒） --- */
const MIN_CLUSTER_TTL = 5;

/** --- 默认优雅退出等待超时（毫秒） --- */
const DEFAULT_STOP_TIMEOUT_MS = 10_000;

/** --- 最小优雅退出等待超时（毫秒） --- */
const MIN_STOP_TIMEOUT_MS = 500;

/** --- cluster 模式子进程连续崩溃达到该次数后主动释放锁让其他节点接管 --- */
const CLUSTER_CRASH_YIELD_LIMIT = 3;

// ================
// --- 公开 API ---
// ================

/**
 * --- 校验 ind 名称是否合法（仅允许字母、数字、下划线和短横线） ---
 * @param name 待校验的 ind 目录名
 * @returns 是否合法
 */
export function isValidIndName(name: unknown): name is string {
    return typeof name === 'string' && IND_NAME_PATTERN.test(name);
}

/**
 * --- 将附带目录名的 ind 托管配置列表归一化并去重，跳过非法条目 ---
 * @param entries 原始配置列表
 * @param log 可选告警输出回调
 * @returns 归一化后的配置列表
 */
export function normalizeIndConfigs(
    entries?: INamedIndConfig[],
    log?: (...args: unknown[]) => void
): INormalizedIndConfig[] {
    if (!Array.isArray(entries)) {
        return [];
    }
    const result: INormalizedIndConfig[] = [];
    const seen = new Set<string>();

    for (const raw of entries) {
        if (!raw || typeof raw !== 'object' || !isValidIndName(raw.name)) {
            log?.('[master][ind] Ignored invalid ind config entry:', raw);
            continue;
        }
        if (seen.has(raw.name)) {
            log?.(`[master][ind] Ignored duplicate ind entry: "${raw.name}".`);
            continue;
        }
        seen.add(raw.name);

        const mode: lCore.TIndMode = raw.mode === 'cluster' ? 'cluster' : 'node';
        let instances = 1;
        if (mode === 'node' && typeof raw.instances === 'number' && Number.isInteger(raw.instances)) {
            instances = Math.max(1, Math.min(MAX_NODE_INSTANCES, raw.instances));
        }

        const rawTtl = typeof raw.ttl === 'number' && Number.isFinite(raw.ttl)
            ? Math.trunc(raw.ttl)
            : DEFAULT_CLUSTER_TTL;
        const ttl = Math.max(MIN_CLUSTER_TTL, rawTtl);

        const rawStopTimeout = typeof raw.stopTimeoutMs === 'number' && Number.isFinite(raw.stopTimeoutMs)
            ? Math.trunc(raw.stopTimeoutMs)
            : DEFAULT_STOP_TIMEOUT_MS;
        const stopTimeoutMs = Math.max(MIN_STOP_TIMEOUT_MS, rawStopTimeout);

        result.push({
            'name': raw.name,
            'mode': mode,
            'instances': instances,
            'ttl': ttl,
            'restartWithWeb': raw.restartWithWeb === true,
            'autoRestart': raw.autoRestart !== false,
            'stopTimeoutMs': stopTimeoutMs,
        });
    }
    return result;
}

/**
 * --- 扫描 ind 根目录下一级子目录中的 ind.json，发现所有启用 autoStart: true 的托管配置 ---
 * 目录不存在时返回空数组；缺少 ind.json 或 autoStart 不为 true 的目录静默跳过（供 --ind 独立启动）；
 * 非法目录名或格式损坏的 ind.json 记录告警并跳过，不影响其他合法 ind。
 * @param indDir ind 根目录绝对路径
 * @param log 可选告警输出回调
 * @returns 按目录名排序并归一化后的托管配置列表
 */
export async function discoverIndConfigs(
    indDir: string,
    log?: (...args: unknown[]) => void
): Promise<INormalizedIndConfig[]> {
    let dirEntries: fs.Dirent[];
    try {
        dirEntries = await fs.promises.readdir(indDir, { 'withFileTypes': true });
    }
    catch (error: unknown) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            return [];
        }
        log?.(`[master][ind] Failed to scan ind directory "${indDir}":`, error);
        return [];
    }

    const dirNames = dirEntries
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
        .map((entry) => entry.name)
        .sort((a, b) => (a < b ? -1 : (a > b ? 1 : 0)));

    const discovered: INamedIndConfig[] = [];
    for (const name of dirNames) {
        if (!IND_NAME_PATTERN.test(name)) {
            log?.(`[master][ind] Ignored invalid ind directory name: "${name}".`);
            continue;
        }
        const configPath = path.join(indDir, name, 'ind.json');
        let content: string;
        try {
            content = await fs.promises.readFile(configPath, 'utf8');
        }
        catch (error: unknown) {
            const code = (error as NodeJS.ErrnoException).code;
            if (code === 'ENOENT' || code === 'EISDIR' || code === 'ENOTDIR') {
                continue;
            }
            log?.(`[master][ind] Failed to read "${configPath}":`, error);
            continue;
        }
        const parsed = lText.parseJson<unknown>(content);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            log?.(`[master][ind] Ignored invalid ind.json in "${name}".`);
            continue;
        }
        const raw = parsed as lCore.IIndConfig;
        if (raw.autoStart !== true) {
            continue;
        }
        discovered.push({
            ...raw,
            'name': name,
        });
    }
    return normalizeIndConfigs(discovered, log);
}

/**
 * --- Master 托管 ind 进程管理器 ---
 * 负责将随 Kebab 启动的 ind 作为独立子进程托管，与 HTTP cluster worker 解耦：
 * - node 模式：单机按 instances 数量拉起，完全不依赖 KV；
 * - cluster 模式：同 KV 集群竞争租约锁，抢锁成功才 fork 子进程，续租失败自动停机防脑裂。
 */
export class IndManager {

    private readonly _runnerPath: string;

    private readonly _cwd: string;

    private readonly _log: (...args: unknown[]) => void;

    private readonly _getLockClient: () => IIndLockClient | null;

    private readonly _forkFn: typeof cp.fork;

    private readonly _renewIntervalMs?: number;

    private readonly _standbyPollMs?: number;

    private readonly _backoffBaseMs: number;

    private readonly _backoffMaxMs: number;

    private readonly _stableResetMs: number;

    /** --- 已纳管的 ind 映射（name => runtime） --- */
    private readonly _items = new Map<string, IManagedInd>();

    /** --- 管理器是否处于全局停止状态 --- */
    private _stopping = false;

    public constructor(entries?: INamedIndConfig[], options: IIndManagerOptions = {}) {
        this._runnerPath = options.runnerPath ?? path.join(kebab.SYS_PATH, 'ind.js');
        this._cwd = options.cwd ?? kebab.ROOT_CWD;
        this._log = options.log ?? ((...args: unknown[]) => {
            lCore.display(...args);
        });
        this._getLockClient = options.getLockClient ?? createDefaultLockClient;
        this._forkFn = options.forkFn ?? cp.fork;
        this._renewIntervalMs = options.renewIntervalMs;
        this._standbyPollMs = options.standbyPollMs;
        this._backoffBaseMs = options.backoffBaseMs ?? 1_000;
        this._backoffMaxMs = options.backoffMaxMs ?? 30_000;
        this._stableResetMs = options.stableResetMs ?? 60_000;

        for (const config of normalizeIndConfigs(entries, this._log)) {
            this._items.set(config.name, this._createEntry(config));
        }
    }

    /**
     * --- 启动全部已配置的托管 ind ---
     * @returns 全部启动流程派发完成后返回
     */
    public async startAll(): Promise<void> {
        if (this._stopping) {
            return;
        }
        const tasks: Array<Promise<boolean>> = [];
        for (const name of this._items.keys()) {
            tasks.push(this.start(name));
        }
        await Promise.all(tasks);
    }

    /**
     * --- 优雅停止全部托管 ind 并释放所有持有的 cluster 锁 ---
     * @returns 所有子进程退出且锁释放后返回
     */
    public async stopAll(): Promise<void> {
        this._stopping = true;
        const tasks: Array<Promise<boolean>> = [];
        for (const name of this._items.keys()) {
            tasks.push(this.stop(name));
        }
        await Promise.all(tasks);
    }

    /**
     * --- 启动指定名称的托管 ind ---
     * @param name ind 目录名
     * @returns 存在并启动流程执行后返回 true，未找到返回 false
     */
    public async start(name: string): Promise<boolean> {
        const entry = this._items.get(name);
        if (!entry) {
            return false;
        }
        await this._enqueue(entry, async () => {
            if (this._stopping) {
                return;
            }
            await this._startEntry(entry);
        });
        return true;
    }

    /**
     * --- 优雅停止指定名称的托管 ind；cluster 模式下等待子进程完全退出后再释放锁 ---
     * @param name ind 目录名
     * @returns 存在并停止后返回 true，未找到返回 false
     */
    public async stop(name: string): Promise<boolean> {
        const entry = this._items.get(name);
        if (!entry) {
            return false;
        }
        await this._enqueue(entry, async () => {
            await this._stopEntry(entry);
        });
        return true;
    }

    /**
     * --- 重启指定名称的托管 ind，严格遵循“先停旧、再起新”避免端口占用或双写 ---
     * @param name ind 目录名
     * @returns 存在并重启完成后返回 true，未找到返回 false
     */
    public async restart(name: string): Promise<boolean> {
        const entry = this._items.get(name);
        if (!entry) {
            return false;
        }
        await this._enqueue(entry, async () => {
            await this._stopEntry(entry);
            if (!this._stopping) {
                await this._startEntry(entry);
            }
        });
        return true;
    }

    /**
     * --- 重启所有标记为 restartWithWeb: true 的托管 ind（供 Web restart 联动调用） ---
     * @returns 对应 ind 全部重启完成后返回
     */
    public async restartWithWeb(): Promise<void> {
        if (this._stopping) {
            return;
        }
        const tasks: Array<Promise<boolean>> = [];
        for (const entry of this._items.values()) {
            if (entry.config.restartWithWeb && entry.desired === 'running') {
                tasks.push(this.restart(entry.config.name));
            }
        }
        await Promise.all(tasks);
    }

    /**
     * --- 重启所有当前期望运行中的托管 ind（供公共 lib/mod 变更触发 HMR 时调用） ---
     * @returns 全部重启完成后返回
     */
    public async restartAllRunning(): Promise<void> {
        if (this._stopping) {
            return;
        }
        const tasks: Array<Promise<boolean>> = [];
        for (const entry of this._items.values()) {
            if (entry.desired === 'running') {
                tasks.push(this.restart(entry.config.name));
            }
        }
        await Promise.all(tasks);
    }

    /**
     * --- 根据最新扫描到的 ind.json 配置增量对齐托管列表 ---
     * 已移除的先停后删，新增的自动启动，核心运行参数变更的重启生效，其余保持不动。
     * 传入 restartWithWeb: true 时，未发生参数变更但启用了 restartWithWeb 且处于运行期望的项也会顺带重启一次。
     * @param entries 最新配置列表
     * @param options 可选行为开关
     * @returns 对齐完成后返回
     */
    public async reload(
        entries?: INamedIndConfig[],
        options: { 'restartWithWeb'?: boolean; } = {}
    ): Promise<void> {
        if (this._stopping) {
            return;
        }
        const nextList = normalizeIndConfigs(entries, this._log);
        const nextMap = new Map<string, INormalizedIndConfig>();
        for (const item of nextList) {
            nextMap.set(item.name, item);
        }

        const tasks: Array<Promise<void>> = [];

        // --- 停止并移除已下线的 ind ---
        for (const [name, entry] of this._items) {
            if (!nextMap.has(name)) {
                tasks.push(this._enqueue(entry, async () => {
                    await this._stopEntry(entry);
                    this._items.delete(name);
                }));
            }
        }

        // --- 新增或更新已有 ind ---
        for (const [name, nextConfig] of nextMap) {
            const existing = this._items.get(name);
            if (!existing) {
                const created = this._createEntry(nextConfig);
                this._items.set(name, created);
                tasks.push(this._enqueue(created, async () => {
                    if (!this._stopping) {
                        await this._startEntry(created);
                    }
                }));
                continue;
            }
            const configChanged = existing.config.mode !== nextConfig.mode
                || existing.config.instances !== nextConfig.instances
                || existing.config.ttl !== nextConfig.ttl
                || existing.config.stopTimeoutMs !== nextConfig.stopTimeoutMs;
            const linkedRestart = options.restartWithWeb === true && nextConfig.restartWithWeb;
            if (!configChanged && !linkedRestart) {
                existing.config = nextConfig;
                continue;
            }
            tasks.push(this._enqueue(existing, async () => {
                const wasRunning = existing.desired === 'running';
                if (!wasRunning) {
                    existing.config = nextConfig;
                    return;
                }
                await this._stopEntry(existing);
                existing.config = nextConfig;
                if (!this._stopping) {
                    await this._startEntry(existing);
                }
            }));
        }

        await Promise.all(tasks);
    }

    /**
     * --- 判断指定名称是否位于托管列表中 ---
     * @param name ind 目录名
     * @returns 是否已纳管
     */
    public has(name: string): boolean {
        return this._items.has(name);
    }

    /**
     * --- 返回全部托管 ind 的当前状态快照 ---
     * @returns 状态数组
     */
    public getStatus(): lCore.IIndStatus[] {
        const list: lCore.IIndStatus[] = [];
        for (const entry of this._items.values()) {
            const pids: number[] = [];
            for (const slot of entry.slots.values()) {
                if (slot.child?.pid && !slot.child.killed && slot.child.exitCode === null) {
                    pids.push(slot.child.pid);
                }
            }
            list.push({
                'name': entry.config.name,
                'mode': entry.config.mode,
                'state': entry.state,
                'instances': entry.config.instances,
                'leader': entry.leader,
                'pids': pids,
                'restarts': entry.restarts,
                'startedAt': entry.startedAt,
                'lastError': entry.lastError,
            });
        }
        return list;
    }

    /**
     * --- 构造单条初始运行时状态 ---
     * @param config 归一化配置
     */
    private _createEntry(config: INormalizedIndConfig): IManagedInd {
        return {
            'config': config,
            'desired': 'stopped',
            'state': 'stopped',
            'leader': false,
            'lockToken': null,
            'lastRenewAt': 0,
            'renewFailures': 0,
            'renewTimer': null,
            'renewing': false,
            'pollTimer': null,
            'slots': new Map(),
            'restarts': 0,
            'startedAt': 0,
            'lastError': '',
            'opQueue': Promise.resolve(),
        };
    }

    /**
     * --- 将同一 ind 的控制操作串行入队，避免并发交错 ---
     * @param entry 目标运行状态
     * @param task 待执行的异步操作
     */
    private _enqueue(entry: IManagedInd, task: () => Promise<void>): Promise<void> {
        const next = entry.opQueue.then(task, task);
        entry.opQueue = next.catch((e: unknown) => {
            this._log(`[master][ind][${entry.config.name}] operation error:`, e);
        });
        return next;
    }

    /**
     * --- 按模式启动单条 ind ---
     * @param entry 目标运行状态
     */
    private async _startEntry(entry: IManagedInd): Promise<void> {
        entry.desired = 'running';
        entry.lastError = '';
        if (entry.config.mode === 'cluster') {
            if (entry.leader && entry.lockToken) {
                return;
            }
            await this._tryAcquireAndRun(entry);
            return;
        }
        // --- node 模式：按目标实例数拉起各槽位 ---
        entry.state = 'running';
        for (let slot = 0; slot < entry.config.instances; ++slot) {
            const current = entry.slots.get(slot);
            if (current?.child?.exitCode === null) {
                continue;
            }
            this._spawnSlot(entry, slot);
        }
    }

    /**
     * --- 彻底停止单条 ind：清除定时器、等待全部子进程退出，最后释放 cluster 锁 ---
     * @param entry 目标运行状态
     */
    private async _stopEntry(entry: IManagedInd): Promise<void> {
        entry.desired = 'stopped';
        this._clearClusterTimers(entry);
        await this._stopAllSlots(entry);
        await this._releaseLock(entry);
        entry.leader = false;
        entry.state = 'stopped';
    }

    /**
     * --- 清除 cluster 模式的续租与轮询定时器 ---
     * @param entry 目标运行状态
     */
    private _clearClusterTimers(entry: IManagedInd): void {
        if (entry.renewTimer) {
            clearInterval(entry.renewTimer);
            entry.renewTimer = null;
        }
        if (entry.pollTimer) {
            clearTimeout(entry.pollTimer);
            entry.pollTimer = null;
        }
    }

    /**
     * --- cluster 模式：尝试抢占 KV 分布式锁，成功才 fork 子进程 ---
     * Fail-Closed：未配置 KV 或 KV 报错时绝不降级本地直接启动。
     * @param entry 目标运行状态
     */
    private async _tryAcquireAndRun(entry: IManagedInd): Promise<void> {
        if (this._stopping || entry.desired !== 'running' || entry.config.mode !== 'cluster') {
            return;
        }
        if (entry.leader && entry.lockToken) {
            return;
        }
        if (entry.pollTimer) {
            clearTimeout(entry.pollTimer);
            entry.pollTimer = null;
        }

        const lockClient = this._getLockClient();
        if (!lockClient) {
            entry.leader = false;
            entry.state = 'error';
            entry.lastError = 'KV is not configured for cluster mode';
            this._log(`[master][ind][${entry.config.name}] ${entry.lastError}.`);
            this._scheduleClusterPoll(entry, true);
            return;
        }

        const lockKey = `${IND_LOCK_PREFIX}${entry.config.name}`;
        let token: string | null | false;
        try {
            token = await lockClient.lock(lockKey, entry.config.ttl);
        }
        catch (e: unknown) {
            token = false;
            this._log(`[master][ind][${entry.config.name}] KV lock threw error:`, e);
        }

        // --- 等待抢锁期间可能已被停止或下线，若恰好抢到了锁必须立刻归还 ---
        if (this._stopping || entry.desired !== 'running') {
            if (typeof token === 'string') {
                await this._unlockQuietly(lockClient, lockKey, token);
            }
            return;
        }

        if (token === false) {
            entry.leader = false;
            entry.state = 'error';
            entry.lastError = 'KV lock request failed';
            this._scheduleClusterPoll(entry, true);
            return;
        }

        if (token === null) {
            entry.leader = false;
            entry.state = 'standby';
            entry.lastError = '';
            this._scheduleClusterPoll(entry, false);
            return;
        }

        // --- 抢锁成功，成为 Leader 并启动续租与唯一业务子进程 ---
        entry.lockToken = token;
        entry.leader = true;
        entry.lastRenewAt = Date.now();
        entry.renewFailures = 0;
        entry.lastError = '';
        entry.state = 'running';
        this._log(`[master][ind][${entry.config.name}] Acquired cluster lock, starting as leader.`);
        this._startRenewLoop(entry, lockKey, token);
        this._spawnSlot(entry, 0);
    }

    /**
     * --- 调度 cluster 模式热备轮询或错误重试抢锁 ---
     * @param entry 目标运行状态
     * @param isError 是否为 KV 错误场景
     */
    private _scheduleClusterPoll(entry: IManagedInd, isError: boolean): void {
        if (this._stopping || entry.desired !== 'running' || entry.pollTimer) {
            return;
        }
        const defaultPoll = Math.max(1_000, Math.min(5_000, Math.floor(entry.config.ttl * 1_000 / 3)));
        const baseDelay = this._standbyPollMs ?? defaultPoll;
        // --- 热备轮询加少量随机抖动，避免多节点同时惊群 ---
        const maxJitter = Math.min(500, Math.max(20, Math.floor(baseDelay * 0.2)));
        const jitter = isError ? 0 : Math.floor(Math.random() * maxJitter);
        entry.pollTimer = setTimeout(() => {
            entry.pollTimer = null;
            this._enqueue(entry, async () => {
                await this._tryAcquireAndRun(entry);
            }).catch((e: unknown) => {
                this._log(`[master][ind][${entry.config.name}] poll error:`, e);
            });
        }, baseDelay + jitter);
        entry.pollTimer.unref();
    }

    /**
     * --- 启动 cluster 模式定时续租循环，失锁时立即停止子进程防脑裂 ---
     * @param entry 目标运行状态
     * @param lockKey KV 锁键
     * @param token 持有者令牌
     */
    private _startRenewLoop(entry: IManagedInd, lockKey: string, token: string): void {
        if (entry.renewTimer) {
            clearInterval(entry.renewTimer);
        }
        const renewInterval = this._renewIntervalMs ?? Math.max(1_000, Math.floor(entry.config.ttl * 1_000 / 3));
        const maxSilentMs = Math.max(renewInterval * 2, Math.floor(entry.config.ttl * 1_000 * 0.75));

        entry.renewTimer = setInterval(() => {
            if (entry.renewing || entry.lockToken !== token || !entry.leader) {
                return;
            }
            entry.renewing = true;
            (async (): Promise<void> => {
                try {
                    const lockClient = this._getLockClient();
                    let renewed: number | false = false;
                    if (lockClient) {
                        renewed = await lockClient.renewLock(lockKey, token, entry.config.ttl);
                    }
                    if (entry.lockToken !== token) {
                        return;
                    }
                    if (renewed === 1) {
                        entry.lastRenewAt = Date.now();
                        entry.renewFailures = 0;
                        entry.lastError = '';
                        return;
                    }
                    if (renewed === 0) {
                        // --- 锁已过期或被其他节点抢占，立刻触发失锁自停 ---
                        this._enqueue(entry, async () => {
                            await this._handleLockLost(entry, token, 'Cluster lock lost or expired');
                        }).catch((e: unknown) => {
                            this._log(`[master][ind][${entry.config.name}] lock-lost error:`, e);
                        });
                        return;
                    }
                    // --- KV 通信异常：允许单次抖动，但超过安全续期窗口必须自停防脑裂 ---
                    ++entry.renewFailures;
                    entry.lastError = 'Cluster lock renewal failed';
                    const elapsed = Date.now() - entry.lastRenewAt;
                    if (elapsed >= maxSilentMs || entry.renewFailures >= 2) {
                        this._enqueue(entry, async () => {
                            await this._handleLockLost(entry, token, 'Cluster lock renewal exceeded safety window');
                        }).catch((e: unknown) => {
                            this._log(`[master][ind][${entry.config.name}] lock-lost error:`, e);
                        });
                    }
                }
                catch (e: unknown) {
                    ++entry.renewFailures;
                    entry.lastError = 'Cluster lock renewal threw error';
                    this._log(`[master][ind][${entry.config.name}] renew error:`, e);
                    if (entry.renewFailures >= 2) {
                        this._enqueue(entry, async () => {
                            await this._handleLockLost(entry, token, 'Cluster lock renewal threw error');
                        }).catch((err: unknown) => {
                            this._log(`[master][ind][${entry.config.name}] lock-lost error:`, err);
                        });
                    }
                }
                finally {
                    entry.renewing = false;
                }
            })().catch((e: unknown) => {
                this._log(`[master][ind][${entry.config.name}] renew loop error:`, e);
            });
        }, renewInterval);
        entry.renewTimer.unref();
    }

    /**
     * --- 处理失锁：立刻停止业务子进程并退回热备重新竞选 ---
     * @param entry 目标运行状态
     * @param expectedToken 触发失锁时的原令牌，避免误处理新一轮锁
     * @param reason 失锁原因
     */
    private async _handleLockLost(entry: IManagedInd, expectedToken: string, reason: string): Promise<void> {
        if (entry.lockToken !== expectedToken) {
            return;
        }
        this._log(`[master][ind][${entry.config.name}] ${reason}, stopping child to prevent split-brain.`);
        this._clearClusterTimers(entry);
        entry.leader = false;
        entry.lockToken = null;
        entry.lastError = reason;
        await this._stopAllSlots(entry);
        if (!this._stopping && entry.desired === 'running') {
            entry.state = 'standby';
            this._scheduleClusterPoll(entry, true);
        }
    }

    /**
     * --- 主动释放当前持有的 cluster 锁 ---
     * @param entry 目标运行状态
     */
    private async _releaseLock(entry: IManagedInd): Promise<void> {
        const token = entry.lockToken;
        if (!token) {
            return;
        }
        entry.lockToken = null;
        entry.leader = false;
        const lockClient = this._getLockClient();
        if (!lockClient) {
            return;
        }
        await this._unlockQuietly(lockClient, `${IND_LOCK_PREFIX}${entry.config.name}`, token);
    }

    /**
     * --- 静默调用 KV unlock，记录但不向外抛出异常 ---
     * @param lockClient 锁客户端
     * @param lockKey 锁键
     * @param token 持有者令牌
     */
    private async _unlockQuietly(lockClient: IIndLockClient, lockKey: string, token: string): Promise<void> {
        try {
            await lockClient.unlock(lockKey, token);
        }
        catch (e: unknown) {
            this._log(`[master][ind] unlock error for ${lockKey}:`, e);
        }
    }

    /**
     * --- 在指定槽位启动一个独立 ind 子进程 ---
     * @param entry 目标运行状态
     * @param slot 槽位编号
     */
    private _spawnSlot(entry: IManagedInd, slot: number): void {
        if (this._stopping || entry.desired !== 'running') {
            return;
        }
        if (entry.config.mode === 'cluster' && (!entry.leader || !entry.lockToken)) {
            return;
        }

        let runtime = entry.slots.get(slot);
        if (!runtime) {
            runtime = {
                'slot': slot,
                'child': null,
                'startedAt': 0,
                'hbtime': 0,
                'stopping': false,
                'consecutiveFailures': 0,
                'backoffTimer': null,
            };
            entry.slots.set(slot, runtime);
        }
        if (runtime.backoffTimer) {
            clearTimeout(runtime.backoffTimer);
            runtime.backoffTimer = null;
        }

        const now = Date.now();
        runtime.stopping = false;
        runtime.startedAt = now;
        runtime.hbtime = now;
        entry.startedAt = now;
        entry.state = 'running';

        const child = this._forkFn(this._runnerPath, [entry.config.name], {
            'cwd': this._cwd,
            'env': {
                ...process.env,
                'KEBAB_IND_MANAGED': '1',
                'KEBAB_IND_NAME': entry.config.name,
                'KEBAB_IND_MODE': entry.config.mode,
                'KEBAB_IND_SLOT': slot.toString(),
            },
        });
        runtime.child = child;
        this._log(
            `[master][ind][${entry.config.name}] Started slot #${slot} ` +
            `(mode=${entry.config.mode}, pid=${child.pid ?? 'unknown'}).`
        );

        child.on('error', (err: Error) => {
            entry.lastError = err.message;
            this._log(`[master][ind][${entry.config.name}] slot #${slot} process error:`, err);
        });

        child.on('message', (msg: kebab.Json) => {
            if (!msg || typeof msg !== 'object') {
                return;
            }
            if (msg.action === 'hbtime') {
                runtime.hbtime = Date.now();
            }
            else if (msg.action === 'ready') {
                runtime.hbtime = Date.now();
            }
        });

        child.once('exit', (code: number | null, signal: NodeJS.Signals | null) => {
            if (runtime.child !== child) {
                return;
            }
            runtime.child = null;
            this._onSlotExit(entry, runtime, code, signal);
        });
    }

    /**
     * --- 处理单个槽位子进程退出：主动停止不拉起，异常退出按指数退避恢复或 cluster 让贤 ---
     * @param entry 目标运行状态
     * @param runtime 槽位运行时
     * @param code 退出码
     * @param signal 终止信号
     */
    private _onSlotExit(
        entry: IManagedInd,
        runtime: ISlotRuntime,
        code: number | null,
        signal: NodeJS.Signals | null
    ): void {
        if (runtime.stopping || this._stopping || entry.desired !== 'running') {
            return;
        }

        const ranMs = Date.now() - runtime.startedAt;
        if (ranMs >= this._stableResetMs) {
            runtime.consecutiveFailures = 0;
        }
        ++runtime.consecutiveFailures;
        entry.lastError = `Exited unexpectedly (code=${code ?? 'null'}, signal=${signal ?? 'none'})`;
        this._log(`[master][ind][${entry.config.name}] slot #${runtime.slot} ${entry.lastError}.`);

        if (!entry.config.autoRestart) {
            if (entry.config.mode === 'cluster') {
                this._enqueue(entry, async () => {
                    this._clearClusterTimers(entry);
                    await this._releaseLock(entry);
                    entry.desired = 'stopped';
                    entry.state = 'stopped';
                }).catch((e: unknown) => {
                    this._log(`[master][ind][${entry.config.name}] autoRestart=false cleanup error:`, e);
                });
            }
            else if (this._countAliveSlots(entry) === 0) {
                entry.state = 'stopped';
            }
            return;
        }

        // --- cluster 模式连续崩溃达到阈值时主动让出锁，避免故障节点霸占全集群 ---
        if (entry.config.mode === 'cluster' && runtime.consecutiveFailures >= CLUSTER_CRASH_YIELD_LIMIT) {
            this._log(
                `[master][ind][${entry.config.name}] Crashed ${runtime.consecutiveFailures} times, ` +
                'releasing cluster lock for failover.'
            );
            runtime.consecutiveFailures = 0;
            this._enqueue(entry, async () => {
                this._clearClusterTimers(entry);
                await this._releaseLock(entry);
                if (!this._stopping && entry.desired === 'running') {
                    entry.state = 'backoff';
                    this._scheduleClusterPoll(entry, true);
                }
            }).catch((e: unknown) => {
                this._log(`[master][ind][${entry.config.name}] crash-yield error:`, e);
            });
            return;
        }

        const delay = Math.min(
            this._backoffMaxMs,
            this._backoffBaseMs * Math.pow(2, Math.max(0, runtime.consecutiveFailures - 1))
        );
        if (this._countAliveSlots(entry) === 0) {
            entry.state = 'backoff';
        }
        runtime.backoffTimer = setTimeout(() => {
            runtime.backoffTimer = null;
            if (this._stopping || entry.desired !== 'running') {
                return;
            }
            if (entry.config.mode === 'cluster' && (!entry.leader || !entry.lockToken)) {
                return;
            }
            ++entry.restarts;
            this._spawnSlot(entry, runtime.slot);
        }, delay);
        runtime.backoffTimer.unref();
    }

    /**
     * --- 停止单条 ind 下全部槽位子进程，并等待所有进程彻底退出 ---
     * @param entry 目标运行状态
     */
    private async _stopAllSlots(entry: IManagedInd): Promise<void> {
        const stopPromises: Array<Promise<void>> = [];
        for (const runtime of entry.slots.values()) {
            runtime.stopping = true;
            if (runtime.backoffTimer) {
                clearTimeout(runtime.backoffTimer);
                runtime.backoffTimer = null;
            }
            const child = runtime.child;
            if (child) {
                stopPromises.push(this._stopChild(child, entry.config.stopTimeoutMs).finally(() => {
                    if (runtime.child === child) {
                        runtime.child = null;
                    }
                }));
            }
        }
        await Promise.all(stopPromises);
        entry.slots.clear();
    }

    /**
     * --- 通知单个子进程优雅退出，超时仍未退出则 SIGKILL 强制回收 ---
     * @param child 子进程句柄
     * @param timeoutMs 超时毫秒数
     */
    private _stopChild(child: cp.ChildProcess, timeoutMs: number): Promise<void> {
        if (child.exitCode !== null || child.signalCode !== null) {
            return Promise.resolve();
        }
        return new Promise((resolve) => {
            let settled = false;
            let killTimer: NodeJS.Timeout | null = null;
            const finish = (): void => {
                if (settled) {
                    return;
                }
                settled = true;
                if (killTimer) {
                    clearTimeout(killTimer);
                    killTimer = null;
                }
                resolve();
            };

            killTimer = setTimeout(() => {
                if (child.exitCode === null && child.signalCode === null) {
                    try {
                        child.kill('SIGKILL');
                    }
                    catch {
                        finish();
                    }
                }
            }, timeoutMs);
            killTimer.unref();

            child.once('exit', finish);
            child.once('error', finish);

            // --- 优先通过 IPC 发 stop，通道已断时降级为 SIGTERM ---
            try {
                if (child.connected) {
                    child.send({ 'action': 'stop' }, (err: Error | null) => {
                        if (err && child.exitCode === null && child.signalCode === null) {
                            try {
                                child.kill('SIGTERM');
                            }
                            catch {
                                finish();
                            }
                        }
                    });
                }
                else {
                    child.kill('SIGTERM');
                }
            }
            catch {
                try {
                    child.kill('SIGTERM');
                }
                catch {
                    finish();
                }
            }
        });
    }

    /**
     * --- 统计当前仍存活的槽位数量 ---
     * @param entry 目标运行状态
     */
    private _countAliveSlots(entry: IManagedInd): number {
        let count = 0;
        for (const runtime of entry.slots.values()) {
            if (runtime.child?.exitCode === null && runtime.child.signalCode === null) {
                ++count;
            }
        }
        return count;
    }

}

// ================
// --- 内部辅助 ---
// ================

/**
 * --- 按全局 conf/config.json 的 kv 配置创建默认分布式锁客户端 ---
 * 未配置 kv.host 时返回 null，由调用方触发 Fail-Closed。
 * @returns 锁客户端或 null
 */
function createDefaultLockClient(): IIndLockClient | null {
    const kvConfig = lCore.globalConfig.kv;
    if (!kvConfig?.host) {
        return null;
    }
    return lKv.get(kvConfig);
}
