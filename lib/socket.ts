/**
 * Project: Kebab, User: JianSuoQiYue
 * Date: 2025-9-25 16:49:45
 * Last: 2025-9-25 16:49:48
 */
// --- 系统 ---
import net from 'net';
// --- 库和定义 ---
import * as lUndici from '#kebab/lib/undici.js';
import * as lTime from '#kebab/lib/time.js';
import * as lWs from '#kebab/lib/ws.js';
import * as lCore from '#kebab/lib/core.js';
import * as lCokie from '#kebab/lib/cookie.js';

export interface IRwebsocketOptions {
    /** --- 超时秒数 --- */
    'timeout'?: number;
    /** --- 自定义域名到 IP 映射 --- */
    'hosts'?: Record<string, string>;
    /** --- 使用的本地网卡 IP --- */
    'local'?: string;
    /** --- 握手请求头 --- */
    'headers'?: lUndici.THttpHeaders;
    /** --- cookie 托管对象 --- */
    'cookie'?: Record<string, lCokie.ICookie>;
    /** --- 小帧模式，默认 false --- */
    'mode'?: lWs.EFrameReceiveMode;
    /** --- 加密模式，默认 true --- */
    'masking'?: boolean;
    /** --- 正向 mproxy 代理，url 如 wss://xxx/abc --- */
    'mproxy'?: {
        'url': string;
        'auth': string;
    };
}

/** --- 远端 WebSocket 握手完成前允许暂存的本地首包字节上限，超出后触发背压暂停读取 --- */
const MAX_HANDSHAKE_BUFFER_BYTES = 64 * 1024;

/**
 * --- 创建一个 Socket 服务器并反代到 WebSocket ---
 * @param port 监听端口
 * @param url 反代到的 WebSocket
 * @param opt 选项
 */
export function rwebsocket(
    port: number,
    url: string,
    opt: IRwebsocketOptions = {}
): net.Server {
    /** --- 请求端产生的双向 socket --- */
    const server = net.createServer(socket => {
        socket.setKeepAlive(true);
        /** --- 远程端的双向 WebSocket --- */
        let rws: lWs.Socket | null = null;
        /** --- 心跳定时器 --- */
        let timer: NodeJS.Timeout | null = null;
        /** --- 是否已开始清理 --- */
        let closed: boolean = false;
        /** --- 握手阶段暂存的本地上行数据 --- */
        const pendingChunks: Buffer[] = [];
        let pendingBytes = 0;
        /** --- 本地断开时立即中止正在进行的远端 WebSocket 握手 --- */
        const connectAbort = new AbortController();
        /** --- 同时清理 TCP、WebSocket、握手信号与心跳 --- */
        const close = (): void => {
            if (closed) {
                return;
            }
            closed = true;
            pendingChunks.length = 0;
            pendingBytes = 0;
            connectAbort.abort();
            if (timer) {
                clearInterval(timer);
                timer = null;
            }
            socket.destroy();
            rws?.destroy();
        };
        // --- 必须在异步连接前监听数据与关闭事件，避免本地写入首包后断开时因流暂停无法感知 EOF ---
        socket.on('data', data => {
            if (closed) {
                return;
            }
            const chunk = typeof data === 'string' ? Buffer.from(data) : data;
            if (!rws) {
                pendingChunks.push(chunk);
                pendingBytes += chunk.length;
                if (pendingBytes >= MAX_HANDSHAKE_BUFFER_BYTES) {
                    socket.pause();
                }
                return;
            }
            if (!rws.writeBinary(chunk)) {
                socket.pause();
            }
        }).on('drain', () => {
            rws?.resume();
        }).on('end', () => {
            lCore.display('[' + lTime.format(null, 'Y-m-d H:i:s') + '] Client disconnected: ' + socket.remoteAddress + ':' + socket.remotePort);
            close();
        }).on('close', close).on('error', err => {
            lCore.display('[' + lTime.format(null, 'Y-m-d H:i:s') + '] Client error: ' + socket.remoteAddress + ':' + socket.remotePort + ', ' + err.message);
            close();
        });
        (async () => {
            // --- 每次进一个新连接都反代到一个新 WebSocket ---
            lCore.display('[' + lTime.format(null, 'Y-m-d H:i:s') + '] New client: ' + socket.remoteAddress + ':' + socket.remotePort);
            const connected = await lWs.connect(url, {
                ...opt,
                'signal': connectAbort.signal,
            });
            if (!connected) {
                close();
                return false;
            }
            if (closed) {
                connected.destroy();
                return false;
            }
            rws = connected;
            timer = setInterval(() => {
                rws?.ping();
            }, 10_000);
            rws.on('message', msg => {
                switch (msg.opcode) {
                    case lWs.EOpcode.TEXT:
                    case lWs.EOpcode.BINARY: {
                        if (!socket.write(msg.data)) {
                            rws?.pause();
                        }
                        break;
                    }
                    case lWs.EOpcode.CLOSE: {
                        close();
                        break;
                    }
                    case lWs.EOpcode.PING: {
                        rws?.pong();
                        break;
                    }
                    case lWs.EOpcode.PONG: {
                        break;
                    }
                    default: {
                        // --- EOpcode.CONTINUATION ---
                    }
                }
            }).on('drain', () => {
                socket.resume();
            }).on('close', close);
            let backpressured = false;
            while (pendingChunks.length) {
                const chunk = pendingChunks.shift();
                if (!chunk) {
                    continue;
                }
                pendingBytes -= chunk.length;
                if (!rws.writeBinary(chunk)) {
                    backpressured = true;
                }
            }
            if (backpressured) {
                socket.pause();
            }
            else {
                socket.resume();
            }
        })().catch(() => {});
    }).listen(port, () => {
        lCore.display('[' + lTime.format(null, 'Y-m-d H:i:s') + '] Listening: ' + port);
    });
    return server;
}
