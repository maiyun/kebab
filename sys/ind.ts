/**
 * Project: Kebab, User: JianSuoQiYue
 * Date: 2026-12-23
 * --- 托管与独立 ind 通用子进程运行入口，负责配置加载、生命周期钩子、心跳与优雅停机 ---
 */

// --- 系统 ---
import * as path from 'path';
import { pathToFileURL } from 'url';
// --- 库和定义 ---
import * as kebab from '#kebab/index.js';
import * as lFs from '#kebab/lib/fs.js';
import * as lText from '#kebab/lib/text.js';
import * as lCore from '#kebab/lib/core.js';

// ================
// --- 公开类型 ---
// ================

/** --- ind/<name>/index.js 可选导出的生命周期钩子 --- */
export interface IIndModule {
    /** --- 启动钩子；未导出时沿用顶层脚本直接执行的旧写法 --- */
    'start'?: (ctx: lCore.IIndContext) => void | Promise<void>;
    /** --- 优雅退出钩子；收到 stop 指令或 SIGTERM/SIGINT 时调用 --- */
    'stop'?: () => void | Promise<void>;
}

// ================
// --- 内部常量 ---
// ================

/** --- 允许的 ind 目录名格式，防止路径穿越 --- */
const IND_NAME_PATTERN = /^[a-zA-Z0-9_-]+$/;

/** --- 托管模式下向 Master 发送心跳的间隔（毫秒） --- */
const HEARTBEAT_INTERVAL_MS = 10_000;

// ================
// --- 公开 API ---
// ================

/**
 * --- 加载并运行指定的 ind 入口模块，同时挂载优雅退出监听 ---
 * 托管模式（node/cluster）与命令行独立启动（standalone）共用此入口，确保生命周期一致。
 * 调用前须已完成全局 config.json 加载；入口不存在或启动异常时记录日志并以退出码 1 结束进程。
 * @param name ind 目录名
 * @param mode 运行模式
 * @param slot 单机实例槽位编号，从 0 起
 * @returns 启动完成或发生致命错误结束时返回
 */
export async function runIndEntry(
    name: string,
    mode: lCore.TIndMode | 'standalone' = 'standalone',
    slot: number = 0
): Promise<boolean> {
    if (!name || !IND_NAME_PATTERN.test(name)) {
        lCore.display('IND ERROR', `Invalid ind name: "${name}".`);
        return false;
    }

    const entryPath = path.join(kebab.IND_CWD, name, 'index.js');
    if (!await lFs.isFile(entryPath)) {
        lCore.display('IND ERROR', `IND FILE "${name}" NOT FOUND.`);
        return false;
    }

    const managed = mode !== 'standalone';
    process.title = slot > 0 ? `${name}#${slot} - kebab ind` : `${name} - kebab ind`;

    const controller = new AbortController();
    const ctx: lCore.IIndContext = {
        'name': name,
        'mode': mode,
        'slot': slot,
        'signal': controller.signal,
    };

    let loadedModule: IIndModule | null = null;
    let shutdownPromise: Promise<void> | null = null;
    let pendingShutdown = false;

    /** --- 托管模式下定期向 Master 发送心跳；unref 避免拖住一次性脚本的自然退出 --- */
    let hbTimer: NodeJS.Timeout | null = null;
    if (managed) {
        hbTimer = setInterval(() => {
            if (!process.connected || !process.send) {
                return;
            }
            process.send({
                'action': 'hbtime',
                'pid': process.pid,
            });
        }, HEARTBEAT_INTERVAL_MS);
        hbTimer.unref();
    }

    /** --- 执行优雅退出：通知业务中止、等待 stop 钩子完成并刷新日志后退出 --- */
    const shutdown = (reason: string): Promise<void> => {
        pendingShutdown = true;
        if (shutdownPromise) {
            return shutdownPromise;
        }
        shutdownPromise = (async (): Promise<void> => {
            if (hbTimer) {
                clearInterval(hbTimer);
                hbTimer = null;
            }
            controller.abort(reason);
            if (loadedModule && typeof loadedModule.stop === 'function') {
                try {
                    await loadedModule.stop();
                }
                catch (e: unknown) {
                    lCore.display(`[IND][${name}] stop error:`, e);
                }
            }
            await lCore.flushLog();
            process.exit(0);
        })();
        return shutdownPromise;
    };

    process.on('SIGTERM', () => {
        shutdown('SIGTERM').catch((e: unknown) => {
            lCore.display(`[IND][${name}] shutdown error:`, e);
        });
    });
    process.on('SIGINT', () => {
        shutdown('SIGINT').catch((e: unknown) => {
            lCore.display(`[IND][${name}] shutdown error:`, e);
        });
    });

    if (managed) {
        process.on('message', (msg: kebab.Json) => {
            if (msg?.action === 'stop') {
                shutdown('ipc:stop').catch((e: unknown) => {
                    lCore.display(`[IND][${name}] shutdown error:`, e);
                });
            }
        });
    }

    // --- 动态导入目标 ind 模块并按需执行 start 钩子 ---
    try {
        const mod = await import(pathToFileURL(entryPath).href) as IIndModule;
        loadedModule = mod;
        if (pendingShutdown) {
            await shutdown('early-stop');
            return true;
        }
        if (typeof mod.start === 'function') {
            await mod.start(ctx);
        }
        if (pendingShutdown) {
            await shutdown('early-stop');
            return true;
        }
        if (managed && process.connected && process.send) {
            process.send({
                'action': 'ready',
                'pid': process.pid,
            });
        }
        return true;
    }
    catch (e: unknown) {
        if (hbTimer) {
            clearInterval(hbTimer);
            hbTimer = null;
        }
        lCore.display(`[IND][${name}] fatal error:`, e);
        await lCore.flushLog();
        return false;
    }
}

// ================
// --- 内部辅助 ---
// ================

/**
 * --- 托管子进程入口：加载环境变量与全局配置后启动目标 ind ---
 * 仅在由 Master 通过 child_process.fork 启动（KEBAB_IND_MANAGED=1）时执行。
 */
async function runManagedMain(): Promise<void> {
    await lCore.loadEnv(kebab.ROOT_CWD);
    const configContent = await lFs.getContent(kebab.CONF_CWD + 'config.json', 'utf8');
    if (!configContent) {
        lCore.display('[IND] config.json not found:', kebab.CONF_CWD + 'config.json');
        process.exit(1);
    }
    const config = lText.parseJson<Record<string, kebab.Json>>(configContent);
    if (!config) {
        lCore.display('[IND] invalid config.json.');
        process.exit(1);
    }
    lCore.resolveEnvVars(config);
    for (const key in config) {
        lCore.globalConfig[key] = config[key];
    }
    process.env.NODE_ENV ??= lCore.globalConfig.debug ? 'development' : 'production';

    const name = process.env.KEBAB_IND_NAME ?? process.argv[2] ?? '';
    const mode: lCore.TIndMode = process.env.KEBAB_IND_MODE === 'cluster' ? 'cluster' : 'node';
    const rawSlot = Number.parseInt(process.env.KEBAB_IND_SLOT ?? '0', 10);
    const slot = Number.isInteger(rawSlot) && rawSlot >= 0 ? rawSlot : 0;

    const ok = await runIndEntry(name, mode, slot);
    if (!ok) {
        process.exit(1);
    }
}

if (process.env.KEBAB_IND_MANAGED === '1') {
    runManagedMain().catch((e: unknown) => {
        lCore.display('[IND] fatal startup error:', e);
        process.exit(1);
    });
}
