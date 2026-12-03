/**
 * --- 路由多片段流式响应管道 ---
 */
import * as stream from 'stream';

/**
 * --- 将多个流或缓冲片段依次输出为一个响应，出错或断连时关闭所有输入源 ---
 * @param parts 待依次输出的流、字符串或 Buffer 片段
 * @param response 目标可写响应流
 * @param compress 可选的压缩转换流
 * @param onInputDone 输入结束或提前失败时触发一次的回调
 * @returns void
 */
export function pipeResponse(
    parts: Array<stream.Readable | string | Buffer>,
    response: stream.Writable,
    compress?: stream.Transform,
    onInputDone?: () => void
): void {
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
        if (compress) {
            stream.pipeline(combined, compress, response, done);
        }
        else {
            stream.pipeline(combined, response, done);
        }
    }
    catch {
        done();
    }
}
