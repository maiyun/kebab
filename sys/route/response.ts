/**
 * --- 路由多片段流式响应管道与正文限速 ---
 */
import * as stream from 'stream';
import { setTimeout as delay } from 'timers/promises';

/** --- 响应管道选项 --- */
export interface IPipeOptions {
    /** --- 在正文发送前使用的压缩流 --- */
    'compress'?: stream.Transform;
    /** --- 压缩后的正文每秒字节数，默认 0 表示不限速 --- */
    'bytesPerSecond'?: number;
    /** --- 输入结束或提前失败时触发一次 --- */
    'onInputDone'?: () => void;
}

/** --- 分段最多占用 50 毫秒的额度，空闲后最多补发同等额度 --- */
const pacingInterval = 50;

/**
 * --- 解析实际用于 HTTP 正文的每秒字节数 ---
 * @param bytesPerSecond 控制器指定的限速
 * @param method 请求方法
 * @param statusCode 响应状态
 * @returns 启用时为正数，无正文或未启用时为 0
 */
export function getBodyRate(bytesPerSecond: number, method: string | undefined, statusCode: number): number {
    if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) {
        return 0;
    }
    if (method === 'HEAD' || statusCode < 200 || statusCode === 204 || statusCode === 205 || statusCode === 304) {
        return 0;
    }
    return bytesPerSecond;
}

/**
 * --- 将多个流或缓冲片段依次输出为一个响应，出错或断连时关闭所有输入源 ---
 * @param parts 待依次输出的流、字符串或 Buffer 片段
 * @param response 目标可写响应流
 * @param options 压缩、限速和输入结束回调
 * @returns void
 */
export function pipeResponse(
    parts: Array<stream.Readable | string | Buffer>,
    response: stream.Writable,
    options: IPipeOptions = {}
): void {
    const { compress, bytesPerSecond = 0, onInputDone } = options;
    const sources = parts.filter((part): part is stream.Readable => part instanceof stream.Readable);
    let failure: Error | undefined;
    let inputDone = false;
    const h2Stream = (response as { 'stream'?: stream.Writable & { 'closed'?: boolean; }; }).stream;
    const isClosed = (): boolean => {
        if (response.destroyed || response.writableEnded || (response as { 'closed'?: boolean; }).closed) {
            return true;
        }
        return !!(h2Stream && (h2Stream.destroyed || h2Stream.writableEnded || h2Stream.closed));
    };
    const stopSources = (): void => {
        for (const source of sources) {
            if (!source.destroyed) {
                source.destroy();
            }
        }
    };
    const finishInput = (): void => {
        if (!inputDone) {
            inputDone = true;
            onInputDone?.();
        }
    };
    if (isClosed()) {
        stopSources();
        finishInput();
        return;
    }
    const combined = stream.Readable.from((async function*() {
        for (const part of parts) {
            if (failure) {
                return;
            }
            if (part instanceof stream.Readable) {
                for await (const chunk of part) {
                    yield chunk;
                }
            }
            else {
                yield part;
            }
        }
    })());
    const onError = (error: Error): void => {
        failure ??= error;
        if (!inputDone) {
            combined.destroy(error);
        }
        stopSources();
    };
    for (const source of sources) {
        source.on('error', onError);
        source.once('close', () => source.off('error', onError));
    }
    response.once('close', stopSources);
    h2Stream?.once('close', stopSources);
    combined.once('end', finishInput);
    const done = (): void => {
        stopSources();
        response.off('close', stopSources);
        h2Stream?.off('close', stopSources);
        finishInput();
    };
    try {
        const stages: Array<
            stream.Readable | stream.Transform | stream.Writable |
            ((source: AsyncIterable<string | ArrayBufferView>, stageOptions?: { 'signal'?: AbortSignal; }) => AsyncGenerator<Buffer>)
        > = [combined];
        if (compress) {
            stages.push(compress);
        }
        if (bytesPerSecond > 0) {
            stages.push((source, stageOptions) => paceResponse(source, bytesPerSecond, stageOptions?.signal));
        }
        stages.push(response);
        stream.pipeline(stages, done);
    }
    catch {
        done();
    }
}

/**
 * --- 按输出字节安排分段发送，慢客户端暂停读取时只保留少量发送额度 ---
 * @param source 已完成可选压缩的输入流
 * @param bytesPerSecond 正文每秒字节数，须为正数
 * @param signal 管道断开时取消尚未完成的等待
 * @returns 按发送时刻产出的二进制片段
 */
async function* paceResponse(
    source: AsyncIterable<string | ArrayBufferView>, bytesPerSecond: number, signal: AbortSignal | undefined
): AsyncGenerator<Buffer> {
    const partSize = Math.max(1, Math.min(64 * 1024, Math.floor(bytesPerSecond * pacingInterval / 1000)));
    let sendAt = performance.now();
    for await (const chunk of source) {
        let buffer: Buffer;
        if (typeof chunk === 'string') {
            buffer = Buffer.from(chunk);
        }
        else if (Buffer.isBuffer(chunk)) {
            buffer = chunk;
        }
        else {
            buffer = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
        }
        for (let start = 0; start < buffer.length; start += partSize) {
            const part = buffer.subarray(start, start + partSize);
            const now = performance.now();
            sendAt = Math.max(sendAt, now - pacingInterval) + part.length * 1000 / bytesPerSecond;
            const wait = sendAt - now;
            if (wait > 0) {
                await delay(Math.ceil(wait), undefined, { 'signal': signal });
            }
            yield part;
        }
    }
}
