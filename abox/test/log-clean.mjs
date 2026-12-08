import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { cleanLogs, getCleanIntervalMs } from '../../sys/master/log-clean.js';

async function touch(filePath, size = 16) {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, Buffer.alloc(size, 0x61));
}

async function exists(target) {
    try {
        await fs.lstat(target);
        return true;
    }
    catch {
        return false;
    }
}

test('cleanLogs removes expired visit/error/slow day dirs while preserving recent, cron, lock.txt, and symlinks', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'kebab-log-clean-'));
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'kebab-log-outside-'));
    try {
        // --- 基准时间：2026-12-08 ---
        const now = new Date(2026, 11, 8, 12, 0, 0);

        // --- visit: 保留 7 天（cutoff 2026-12-01） ---
        await touch(path.join(root, 'example.test-visit/2026/11/30/10.jsonl'));
        await touch(path.join(root, 'example.test-visit/2026/12/01/10.jsonl'));
        await touch(path.join(root, 'example.test-visit/2026/12/08/10.jsonl'));

        // --- error/slow: 保留 30 天（cutoff 2026-11-08） ---
        await touch(path.join(root, 'example.test-error/2026/11/07/09.jsonl'));
        await touch(path.join(root, 'example.test-error/2026/11/08/09.jsonl'));
        await touch(path.join(root, 'example.test-slow/2025/12/31/23.jsonl'));

        // --- 保护项：cron、lock.txt、符号链接 ---
        await touch(path.join(root, 'cron/job.json'));
        await touch(path.join(root, 'lock.txt'));
        await touch(path.join(outside, 'keep.txt'));
        await fs.mkdir(path.join(root, 'example.test-visit/2025/01'), { recursive: true });
        await fs.symlink(outside, path.join(root, 'example.test-visit/2025/01/01'), 'dir');

        const res = await cleanLogs(root, { visitDays: 7, defaultDays: 30, monitorDays: 14, monitorMaxMb: 1024 }, now);

        assert.equal(res.removedDirs, 3);
        assert.equal(await exists(path.join(root, 'example.test-visit/2026/11/30')), false);
        assert.equal(await exists(path.join(root, 'example.test-visit/2026/11')), false);
        assert.equal(await exists(path.join(root, 'example.test-visit/2026/12/01/10.jsonl')), true);
        assert.equal(await exists(path.join(root, 'example.test-visit/2026/12/08/10.jsonl')), true);

        assert.equal(await exists(path.join(root, 'example.test-error/2026/11/07')), false);
        assert.equal(await exists(path.join(root, 'example.test-error/2026/11/08/09.jsonl')), true);
        assert.equal(await exists(path.join(root, 'example.test-slow/2025')), false);

        assert.equal(await exists(path.join(root, 'cron/job.json')), true);
        assert.equal(await exists(path.join(root, 'lock.txt')), true);
        assert.equal(await exists(path.join(outside, 'keep.txt')), true);
    }
    finally {
        await fs.rm(root, { recursive: true, force: true });
        await fs.rm(outside, { recursive: true, force: true });
    }
});

test('cleanLogs enforces monitor retention days and max MB limit by evicting oldest events', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'kebab-monitor-clean-'));
    try {
        const now = new Date(2026, 11, 8, 12, 0, 0);
        // --- 过期事件 ---
        await touch(path.join(root, 'monitor/2026/11/01/100000-pid-1-1/event.json'), 100);
        // --- 未过期但总容量超过 1 MB（3 个 600KB 事件 = 1.8MB） ---
        const chunk = 600 * 1024;
        await touch(path.join(root, 'monitor/2026/12/06/080000-pid-1-1/heap.heapsnapshot'), chunk);
        await touch(path.join(root, 'monitor/2026/12/07/090000-pid-2-2/heap.heapsnapshot'), chunk);
        await touch(path.join(root, 'monitor/2026/12/08/100000-pid-3-3/heap.heapsnapshot'), chunk);

        const res = await cleanLogs(root, { monitorDays: 14, monitorMaxMb: 1 }, now);

        assert.equal(res.removedDirs, 1);
        assert.equal(res.removedMonitorEvents, 2);
        assert.equal(res.freedMonitorBytes, chunk * 2);
        assert.equal(await exists(path.join(root, 'monitor/2026/11')), false);
        assert.equal(await exists(path.join(root, 'monitor/2026/12/06')), false);
        assert.equal(await exists(path.join(root, 'monitor/2026/12/07')), false);
        assert.equal(await exists(path.join(root, 'monitor/2026/12/08/100000-pid-3-3/heap.heapsnapshot')), true);
    }
    finally {
        await fs.rm(root, { recursive: true, force: true });
    }
});

test('cleanLogs skips cleanup and interval returns 0 when config is false', async () => {
    assert.equal(getCleanIntervalMs(false), 0);
    assert.equal(getCleanIntervalMs({ intervalHours: 6 }), 6 * 3_600_000);
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'kebab-log-disabled-'));
    try {
        await touch(path.join(root, 'example.test-visit/2020/01/01/00.jsonl'));
        const res = await cleanLogs(root, false, new Date(2026, 11, 8));
        assert.equal(res.removedDirs, 0);
        assert.equal(await exists(path.join(root, 'example.test-visit/2020/01/01/00.jsonl')), true);
    }
    finally {
        await fs.rm(root, { recursive: true, force: true });
    }
});
