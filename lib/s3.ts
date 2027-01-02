/**
 * Project: Kebab, User: JianSuoQiYue
 * Date: 2024-2-18 18:32:45
 * Last: 2024-2-18 18:32:47, 2024-3-16 16:42:27, 2024-5-31 21:36:26, 2024-7-8 00:28:42, 2024-7-19 11:32:43, 2025-6-10 21:45:34, 2025-12-5 23:42:59
 */

// --- 系统 ---
import * as crypto from 'crypto';
import * as stream from 'stream';
// --- 第三方 ---
import * as s3 from '@aws-sdk/client-s3';
import * as ls from '@aws-sdk/lib-storage';
// --- 库和定义 ---
import * as sCtr from '#kebab/sys/ctr.js';
import * as lCore from '#kebab/lib/core.js';
import * as lText from '#kebab/lib/text.js';

/**
 * --- s3 文档：https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/client/s3/ ---
 */

/** --- 服务商定义 --- */
export enum ESERVICE {
    'AMAZON',
    'TENCENT',
    'ALIBABA',
    'CF',
}

/** --- 选项 --- */
export interface IOptions {
    /** --- 服务商 ---- */
    'service': ESERVICE;
    /** --- cf r2 使用 --- */
    'account'?: string;
    /** --- 密钥键 --- */
    'secretId'?: string;
    /** --- 密钥值 --- */
    'secretKey'?: string;
    /** --- 区域 --- */
    'region'?: string;
    /** --- 预定义 bucket --- */
    'bucket'?: string;
}

/** --- 批量上传单项 --- */
export interface IPutObjectItem {
    /** --- 对象路径 --- */
    'key': string;
    /** --- 内容 --- */
    'content': string | Buffer | stream.Readable;
    /** --- contentLength，流模式需要设置 --- */
    'length'?: number;
    /** --- content-type，如 application/javascript --- */
    'type'?: string;
    /** --- content-disposition --- */
    'disposition'?: string;
    /** --- bucket 名，优先级高于 options.bucket --- */
    'bucket'?: string;
}

/** --- 批量上传选项 --- */
export interface IPutObjectsOptions {
    /** --- 并发数，默认 5 --- */
    'concurrency'?: number;
    /** --- bucket 名 --- */
    'bucket'?: string;
}

/** --- 批量上传单项结果 --- */
export interface IPutObjectsItemResult {
    /** --- 对象路径 --- */
    'key': string;
    /** --- 是否成功 --- */
    'success': boolean;
    /** --- 对象访问地址，成功时返回 --- */
    'location'?: string;
    /** --- 错误信息，失败时返回 --- */
    'error'?: string;
}

/** --- 预签名 URL 选项 --- */
export interface IGetSignedUrlOptions {
    /** --- HTTP 方法，默认 GET --- */
    'method'?: 'GET' | 'PUT' | 'HEAD';
    /** --- 有效期（秒），范围 1–604800，默认 300 --- */
    'expiresIn'?: number;
    /** --- bucket 名，省略时使用预定义 bucket --- */
    'bucket'?: string;
    /** --- 自定义访问域名或源站地址（如 file.example.com 或 https://file.example.com），省略时使用当前服务商默认域名 --- */
    'domain'?: string;
    /** --- 是否使用路径风格（/<bucket>/<key>）；传入 domain 时默认 false，CF 默认 true，其余服务商默认 false --- */
    'pathStyle'?: boolean;
    /** --- 覆盖下载响应头 Content-Disposition（对应 response-content-disposition） --- */
    'disposition'?: string;
    /** --- 覆盖响应头 Content-Type（对应 response-content-type） --- */
    'type'?: string;
    /** --- 附加查询参数，统一参与 SigV4 签名 --- */
    'query'?: Record<string, string>;
    /** --- 附加参与签名的请求头（调用方请求时须携带完全一致的值），host 自动签入 --- */
    'headers'?: Record<string, string>;
}

/** --- 预签名 URL 最长有效期（7 天，AWS SigV4 上限） --- */
const MAX_PRESIGN_EXPIRES = 604800;

/** --- 默认预签名 URL 有效期（5 分钟） --- */
const DEFAULT_PRESIGN_EXPIRES = 300;

export class S3 {

    /** --- S3 客户端实例 --- */
    private readonly _link: s3.S3Client;

    /** --- 服务商 --- */
    private readonly _service: ESERVICE;

    /** --- CF R2 账号 ID --- */
    private readonly _account: string;

    /** --- 访问密钥 ID --- */
    private readonly _secretId: string;

    /** --- 访问密钥值 --- */
    private readonly _secretKey: string;

    /** --- 区域 --- */
    private readonly _region: string;

    /** --- bucket 名 --- */
    private _bucket: string = '';

    /** --- 所属控制器 --- */
    private readonly _ctr: sCtr.Ctr;

    public constructor(ctr: sCtr.Ctr, opt: IOptions) {
        this._ctr = ctr;
        this._service = opt.service;
        const config = ctr.getPrototype('_config');
        const account = opt.account ?? config.s3?.[ESERVICE[opt.service]]?.account ?? '';
        const secretId = opt.secretId ?? config.s3?.[ESERVICE[opt.service]]?.sid ?? '';
        const secretKey = opt.secretKey ?? config.s3?.[ESERVICE[opt.service]]?.skey ?? '';
        const region = opt.region ?? config.s3?.[ESERVICE[opt.service]]?.region ?? '';
        this._account = account;
        this._secretId = secretId;
        this._secretKey = secretKey;
        this._region = region;
        this._bucket = opt.bucket ?? config.s3?.[ESERVICE[opt.service]]?.bucket ?? '';
        let endpoint: string | undefined;
        switch (opt.service) {
            case ESERVICE.TENCENT: {
                endpoint = `https://cos.${region}.myqcloud.com`;
                break;
            }
            case ESERVICE.ALIBABA: {
                endpoint = `https://oss-${region}.aliyuncs.com`;
                break;
            }
            case ESERVICE.CF: {
                endpoint = `https://${account}.r2.cloudflarestorage.com`;
                break;
            }
            default: {
                endpoint = undefined;
            }
        }
        this._link = new s3.S3Client({
            'region': region,
            'credentials': {
                'accessKeyId': secretId,
                'secretAccessKey': secretKey,
            },
            'endpoint': endpoint,
        });
    }

    /**
     * --- 修改预定义 bucket ---
     * @param bucket bucket 名
     */
    public setBucket(bucket: string): void {
        this._bucket = bucket;
    }

    /**
     * --- 上传对象，流内容可省略 length ---
     * @param key 对象路径
     * @param content 内容
     * @param length contentLength 或上传选项
     * @param bucket bucket 名
     * @returns 上传结果，失败或取消返回 false；传入 signal 时，返回前会尝试清理已知的未完成分片
     */
    public async putObject(
        key: string, content: string | Buffer | stream.Readable, length?: number | {
            /** --- contentLength，流内容可省略 --- */
            'length'?: number;
            /** --- content-type，如 application/javascript --- */
            'type'?: string;
            /** --- content-disposition，如 attachment --- */
            'disposition'?: string;
            /** --- bucket 名，省略时使用预定义 bucket --- */
            'bucket'?: string;
            /**
             * --- 取消上传请求并销毁输入流，等待已知的未完成分片清理后返回 false ---
             * --- 清理使用独立的 30 秒超时信号，失败时记录错误；不传则沿用原上传流程 ---
             * --- 不删除同名对象，上传完成与取消同时发生时，由调用方清理独立任务文件 ---
             */
            'signal'?: AbortSignal;
        }, bucket?: string
    ): Promise<s3.CompleteMultipartUploadCommandOutput | false> {
        // --- 解析上传参数 ---
        let type: string | undefined;
        let disposition: string | undefined;
        let signal: AbortSignal | undefined;
        if (typeof length !== 'number') {
            type = length?.type;
            disposition = length?.disposition;
            bucket = length?.bucket ?? bucket;
            signal = length?.signal;
            length = length?.length;
        }
        bucket ??= this._bucket;

        // --- 准备取消信号与未完成分片跟踪 ---
        const source = content instanceof stream.Readable ? content : undefined;
        const onAbort = (): void => {
            source?.destroy();
        };
        /** --- 尚未确认合并或清理完成的分片上传 ID，用于失败后的兜底清理 --- */
        let uploadId: string | undefined;
        let success = false;
        /** --- 分片清理请求的超时毫秒数 --- */
        const cleanupTimeout = 30_000;

        try {
            if (signal?.aborted) {
                return false;
            }
            signal?.addEventListener('abort', onAbort, { 'once': true });

            // --- 传入 signal 时创建独立客户端壳，避免修改共享实例的 send ---
            const client = signal ? Object.create(this._link) as s3.S3Client : this._link;
            if (signal) {
                // --- Upload.abort() 不会取消在途请求，这里逐条注入信号并跟踪分片 ID ---
                client.send = (async (command: Parameters<s3.S3Client['send']>[0]) => {
                    const isCleanup = command instanceof s3.AbortMultipartUploadCommand;
                    const res = await this._link.send(command, {
                        'abortSignal': isCleanup ? AbortSignal.timeout(cleanupTimeout) : signal,
                    });
                    if (command instanceof s3.CreateMultipartUploadCommand) {
                        uploadId = (res as s3.CreateMultipartUploadCommandOutput).UploadId;
                    }
                    else if (isCleanup || (command instanceof s3.CompleteMultipartUploadCommand)) {
                        uploadId = undefined;
                    }
                    return res;
                }) as s3.S3Client['send'];
            }

            // --- 执行分片上传 ---
            const upload = new ls.Upload({
                'client': client,
                'params': {
                    'Bucket': bucket,
                    'Key': key,
                    'Body': content,
                    'ContentLength': length,
                    'ContentType': type,
                    'ContentDisposition': disposition,
                },
            });
            const res = await upload.done();
            if (signal?.aborted || !res.Location || !res.Bucket || !res.Key) {
                return false;
            }
            success = true;
            return res;
        }
        catch (e: unknown) {
            if (!signal?.aborted) {
                lCore.log(this._ctr, `[LIB][S3][putObject] ${lText.stringifyError(e)}`, '-error');
            }
            return false;
        }
        finally {
            // --- 释放监听，并在失败或取消时兜底清理未完成分片 ---
            signal?.removeEventListener('abort', onAbort);
            if (signal && !success) {
                source?.destroy();
            }
            if (uploadId) {
                try {
                    await this._link.send(new s3.AbortMultipartUploadCommand({
                        'Bucket': bucket,
                        'Key': key,
                        'UploadId': uploadId,
                    }), { 'abortSignal': AbortSignal.timeout(cleanupTimeout) });
                }
                catch (e: unknown) {
                    lCore.log(this._ctr, `[LIB][S3][putObject][cleanup] ${lText.stringifyError(e)}`, '-error');
                }
            }
        }
    }

    /**
     * --- 批量上传对象，并发控制，单次失败不影响其他项 ---
     * @param items 上传项列表
     * @param options 批量上传选项
     */
    public async putObjects(
        items: IPutObjectItem[], options?: IPutObjectsOptions
    ): Promise<IPutObjectsItemResult[]> {
        const concurrency = options?.concurrency ?? 5;
        const sharedBucket = options?.bucket;
        const results: IPutObjectsItemResult[] = new Array(items.length);
        let cursor = 0;
        const worker = async (): Promise<void> => {
            while (cursor < items.length) {
                const i = cursor++;
                const item = items[i];
                const bucket = item.bucket ?? sharedBucket;
                const res = await this.putObject(
                    item.key,
                    item.content,
                    {
                        'length': item.length,
                        'type': item.type,
                        'disposition': item.disposition,
                        'bucket': bucket,
                    }
                );
                if (res) {
                    results[i] = {
                        'key': item.key,
                        'success': true,
                        'location': res.Location,
                    };
                }
                else {
                    results[i] = {
                        'key': item.key,
                        'success': false,
                        'error': 'upload failed',
                    };
                }
            }
        };
        // --- 按并发上限启动 worker 逐项上传 ---
        const workers = Array.from(
            { 'length': Math.min(concurrency, items.length) },
            () => worker()
        );
        await Promise.all(workers);
        return results;
    }

    /**
     * --- 获取对象流，可通过流获取 buffer 或 text ---
     * @param key 对象路径
     * @param bucket bucket 名
     */
    public async getObject(key: string, bucket?: string) {
        try {
            const go = new s3.GetObjectCommand({
                'Bucket': bucket ?? this._bucket,
                'Key': key
            });
            const r = await this._link.send(go);
            return r.Body;
        }
        catch (e: any) {
            lCore.log(this._ctr, '[LIB][S3][getObject] ' + lText.stringifyJson(e.message ?? '').slice(1, -1).replace(/"/g, '""'), '-error');
            return false;
        }
    }

    /**
     * --- 获取对象 Buffer ---
     * @param key 对象路径
     * @param bucket bucket 名
     * @returns 对象内容，获取失败或对象无内容时返回 false
     */
    public async getObjectBuffer(key: string, bucket?: string): Promise<Buffer | false> {
        try {
            const go = new s3.GetObjectCommand({
                'Bucket': bucket ?? this._bucket,
                'Key': key
            });
            const r = await this._link.send(go);
            if (!r.Body) {
                return false;
            }
            return Buffer.from(await r.Body.transformToByteArray());
        }
        catch (e: any) {
            lCore.log(this._ctr, '[LIB][S3][getObjectBuffer] ' + lText.stringifyJson(e.message ?? '').slice(1, -1).replace(/"/g, '""'), '-error');
            return false;
        }
    }

    /**
     * --- 删除对象 ---
     * @param key 对象路径
     * @param bucket bucket 名
     */
    public async deleteObject(key: string, bucket?: string): Promise<boolean> {
        try {
            const doc = new s3.DeleteObjectCommand({
                'Bucket': bucket ?? this._bucket,
                'Key': key
            });
            await this._link.send(doc);
            return true;
        }
        catch (e: any) {
            lCore.log(this._ctr, '[LIB][S3][deleteObject] ' + lText.stringifyJson(e.message ?? '').slice(1, -1).replace(/"/g, '""'), '-error');
            return false;
        }
    }

    /**
     * --- 批量删除对象，自动按 1000 条分批并补充 Content-MD5 以兼容腾讯云 COS 等服务商 ---
     * @param keys 批量对象路径
     * @param bucket bucket 名
     * @returns 全部删除成功返回 true，任一批或单项失败返回 false
     */
    public async deleteObjects(keys: string[], bucket?: string): Promise<boolean> {
        if (!keys.length) {
            return true;
        }
        try {
            const targetBucket = bucket ?? this._bucket;
            for (let offset = 0; offset < keys.length; offset += 1000) {
                const chunk = keys.slice(offset, offset + 1000);
                const doc = new s3.DeleteObjectsCommand({
                    'Bucket': targetBucket,
                    'Delete': {
                        'Objects': chunk.map((key) => ({ 'Key': key })),
                    },
                });
                // --- AWS SDK v3 新版默认发 CRC32 不发 Content-MD5，在签名之前补齐 Content-MD5 兼容 COS/OSS ---
                doc.middlewareStack.add((next) => async (args) => {
                    const req = args.request as {
                        'body'?: unknown;
                        'headers'?: Record<string, string>;
                    };
                    if (req.headers && (typeof req.body === 'string' || req.body instanceof Uint8Array)) {
                        const buf = typeof req.body === 'string' ? Buffer.from(req.body, 'utf8') : req.body;
                        req.headers['content-md5'] = crypto.createHash('md5').update(buf).digest('base64');
                        delete req.headers['x-amz-checksum-crc32'];
                        delete req.headers['x-amz-sdk-checksum-algorithm'];
                    }
                    return next(args);
                }, {
                    'step': 'build',
                    'priority': 'low',
                    'name': 'kebabDeleteObjectsContentMd5',
                });
                const r = await this._link.send(doc);
                if (r.Errors?.length) {
                    const detail = r.Errors.slice(0, 5)
                        .map((item) => `${item.Key ?? ''}:${item.Code ?? item.Message ?? 'error'}`)
                        .join(',');
                    lCore.log(
                        this._ctr,
                        '[LIB][S3][deleteObjects] ' + lText.stringifyJson(detail).slice(1, -1).replace(/"/g, '""'),
                        '-error'
                    );
                    return false;
                }
            }
            return true;
        }
        catch (e: any) {
            lCore.log(this._ctr, '[LIB][S3][deleteObjects] ' + lText.stringifyJson(e.message ?? '').slice(1, -1).replace(/"/g, '""'), '-error');
            return false;
        }
    }

    /**
     * --- 检测对象是否存在 ---
     * @param key 对象路径
     * @param bucket bucket 名
     */
    public async headObject(key: string, bucket?: string): Promise<s3.HeadObjectCommandOutput | false> {
        try {
            const ho = new s3.HeadObjectCommand({
                'Bucket': bucket ?? this._bucket,
                'Key': key
            });
            return await this._link.send(ho);
        }
        catch (e: any) {
            if (e.$metadata?.httpStatusCode !== 404) {
                lCore.log(this._ctr, '[LIB][S3][headObject] ' + lText.stringifyJson(e.message ?? '').slice(1, -1).replace(/"/g, '""'), '-error');
            }
            return false;
        }
    }

    /**
     * --- 生成基于标准 S3 SigV4 的查询参数预签名 URL ---
     * 不发起网络请求；支持指定 bucket、自定义源站域名及额外签名查询参数与请求头。
     * @param key 对象路径（自动去除前导斜杠并按路径段做 RFC 3986 编码）
     * @param options 预签名选项，不传时默认生成 300 秒有效的 GET 下载链接
     * @returns 完整预签名 URL；缺少密钥/区域/目标桶信息或参数无效时返回 false
     */
    public getSignedUrl(key: string, options: IGetSignedUrlOptions = {}): string | false {
        const method = options.method ?? 'GET';
        if (method !== 'GET' && method !== 'PUT' && method !== 'HEAD') {
            return false;
        }
        const expiresIn = options.expiresIn ?? DEFAULT_PRESIGN_EXPIRES;
        if (!Number.isInteger(expiresIn) || expiresIn < 1 || expiresIn > MAX_PRESIGN_EXPIRES) {
            return false;
        }
        const normalizedKey = key.replace(/^\/+/, '');
        if (!normalizedKey || !this._secretId || !this._secretKey || !this._region) {
            return false;
        }

        const bucket = options.bucket ?? this._bucket;
        const target = resolveSignedTarget({
            'service': this._service,
            'account': this._account,
            'region': this._region,
            'bucket': bucket,
            'key': normalizedKey,
            'domain': options.domain,
            'pathStyle': options.pathStyle,
        });
        if (!target) {
            return false;
        }

        const { amzDate, dateStamp } = formatAmzDate(new Date());
        const credentialScope = `${dateStamp}/${this._region}/s3/aws4_request`;

        // --- 组装参与签名的请求头，始终包含目标 host ---
        const signedHeaderMap: Record<string, string> = {
            'host': target.host.toLowerCase(),
        };
        if (options.headers) {
            for (const [rawName, rawValue] of Object.entries(options.headers)) {
                const name = rawName.trim().toLowerCase();
                if (!name || name === 'host') {
                    continue;
                }
                signedHeaderMap[name] = rawValue.trim().replace(/\s+/g, ' ');
            }
        }
        const signedHeaderNames = Object.keys(signedHeaderMap).sort(compareCodeUnits);
        const signedHeaders = signedHeaderNames.join(';');
        const canonicalHeaders = signedHeaderNames
            .map((name) => `${name}:${signedHeaderMap[name]}\n`)
            .join('');

        // --- 组装查询参数：业务覆盖参数 + SigV4 固定签名参数 ---
        const queryEntries: Array<[string, string]> = [];
        const reservedQueryKeys = new Set([
            'x-amz-algorithm',
            'x-amz-credential',
            'x-amz-date',
            'x-amz-expires',
            'x-amz-signedheaders',
            'x-amz-signature',
        ]);
        if (options.query) {
            for (const [qKey, qVal] of Object.entries(options.query)) {
                const lower = qKey.toLowerCase();
                if (!qKey || reservedQueryKeys.has(lower)) {
                    continue;
                }
                if (options.disposition && lower === 'response-content-disposition') {
                    continue;
                }
                if (options.type && lower === 'response-content-type') {
                    continue;
                }
                queryEntries.push([qKey, qVal]);
            }
        }
        if (options.disposition) {
            queryEntries.push(['response-content-disposition', options.disposition]);
        }
        if (options.type) {
            queryEntries.push(['response-content-type', options.type]);
        }
        queryEntries.push(
            ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
            ['X-Amz-Credential', `${this._secretId}/${credentialScope}`],
            ['X-Amz-Date', amzDate],
            ['X-Amz-Expires', String(expiresIn)],
            ['X-Amz-SignedHeaders', signedHeaders],
        );

        const canonicalQueryString = queryEntries
            .map(([qKey, qVal]): [string, string] => [encodeRfc3986(qKey), encodeRfc3986(qVal)])
            .sort((a, b) => compareCodeUnits(a[0], b[0]) || compareCodeUnits(a[1], b[1]))
            .map(([qKey, qVal]) => `${qKey}=${qVal}`)
            .join('&');

        // --- 计算 SigV4 规范请求与签名 ---
        const canonicalRequest = [
            method,
            target.canonicalUri,
            canonicalQueryString,
            canonicalHeaders,
            signedHeaders,
            'UNSIGNED-PAYLOAD',
        ].join('\n');
        const hashedRequest = crypto.createHash('sha256').update(canonicalRequest, 'utf8').digest('hex');
        const stringToSign = [
            'AWS4-HMAC-SHA256',
            amzDate,
            credentialScope,
            hashedRequest,
        ].join('\n');

        const kDate = hmacSha256(`AWS4${this._secretKey}`, dateStamp);
        const kRegion = hmacSha256(kDate, this._region);
        const kService = hmacSha256(kRegion, 's3');
        const kSigning = hmacSha256(kService, 'aws4_request');
        const signature = hmacSha256(kSigning, stringToSign).toString('hex');

        return `${target.protocol}//${target.host}${target.canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
    }

    /**
     * --- 销毁连接，释放资源 ---
     * --- 一般会自动垃圾回收，但高频接口也可主动调用 ---
     */
    public destroy(): void {
        this._link.destroy();
    }

}

/**
 * --- 创建一个对象存储对象 ---
 * @param opt 选项
 */
export function get(ctr: sCtr.Ctr, opt: IOptions): S3 {
    return new S3(ctr, opt);
}

/**
 * --- 解析预签名目标的协议、主机与规范路径 ---
 * @param input 服务商、凭据环境与调用选项
 * @returns 解析结果，缺少必要配置或自定义域名非法时返回 null
 */
function resolveSignedTarget(input: {
    'service': ESERVICE;
    'account': string;
    'region': string;
    'bucket': string;
    'key': string;
    'domain'?: string;
    'pathStyle'?: boolean;
}): {
    'protocol': string;
    'host': string;
    'canonicalUri': string;
} | null {
    const encodedKey = encodeS3Path(input.key);
    if (input.domain !== undefined) {
        const trimmed = input.domain.trim().replace(/\/+$/, '');
        if (!trimmed) {
            return null;
        }
        const rawUrl = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
        let parsed: URL;
        try {
            parsed = new URL(rawUrl);
        }
        catch {
            return null;
        }
        if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
            !parsed.host || parsed.username || parsed.password ||
            parsed.pathname !== '/' || parsed.search || parsed.hash) {
            return null;
        }
        const pathStyle = input.pathStyle ?? false;
        if (pathStyle && !input.bucket) {
            return null;
        }
        return {
            'protocol': parsed.protocol,
            'host': parsed.host,
            'canonicalUri': pathStyle ? `/${encodeRfc3986(input.bucket)}${encodedKey}` : encodedKey,
        };
    }

    if (!input.bucket) {
        return null;
    }
    const pathStyle = input.pathStyle ?? (input.service === ESERVICE.CF);
    const encodedBucket = encodeRfc3986(input.bucket);
    let host = '';
    switch (input.service) {
        case ESERVICE.AMAZON: {
            host = pathStyle ? `s3.${input.region}.amazonaws.com` : `${input.bucket}.s3.${input.region}.amazonaws.com`;
            break;
        }
        case ESERVICE.TENCENT: {
            host = pathStyle ? `cos.${input.region}.myqcloud.com` : `${input.bucket}.cos.${input.region}.myqcloud.com`;
            break;
        }
        case ESERVICE.ALIBABA: {
            host = pathStyle ? `oss-${input.region}.aliyuncs.com` : `${input.bucket}.oss-${input.region}.aliyuncs.com`;
            break;
        }
        case ESERVICE.CF: {
            if (!input.account) {
                return null;
            }
            host = pathStyle ? `${input.account}.r2.cloudflarestorage.com` : `${input.bucket}.${input.account}.r2.cloudflarestorage.com`;
            break;
        }
        default: {
            return null;
        }
    }
    return {
        'protocol': 'https:',
        'host': host,
        'canonicalUri': pathStyle ? `/${encodedBucket}${encodedKey}` : encodedKey,
    };
}

/**
 * --- 按 RFC 3986 编码单个 URI 组件（含 !'()*） ---
 * @param value 原始字符串
 * @returns 编码后的字符串
 */
function encodeRfc3986(value: string): string {
    return encodeURIComponent(value).replace(
        /[!'()*]/g,
        (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
    );
}

/**
 * --- 按路径段编码 S3 对象路径，保留斜杠分隔符 ---
 * @param key 不含前导斜杠的对象路径
 * @returns 以斜杠开头的规范路径
 */
function encodeS3Path(key: string): string {
    return '/' + key.split('/').map((segment) => encodeRfc3986(segment)).join('/');
}

/**
 * --- 按 UTF-16 码元字典序比较字符串，用于 SigV4 规范排序 ---
 * @param a 左侧字符串
 * @param b 右侧字符串
 * @returns 比较结果
 */
function compareCodeUnits(a: string, b: string): number {
    if (a < b) {
        return -1;
    }
    if (a > b) {
        return 1;
    }
    return 0;
}

/**
 * --- 格式化 SigV4 使用的 UTC 时间戳与日期段 ---
 * @param now 当前时间
 * @returns amzDate（YYYYMMDDTHHMMSSZ）与 dateStamp（YYYYMMDD）
 */
function formatAmzDate(now: Date): {
    'amzDate': string;
    'dateStamp': string;
} {
    const year = String(now.getUTCFullYear()).padStart(4, '0');
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');
    const day = String(now.getUTCDate()).padStart(2, '0');
    const hour = String(now.getUTCHours()).padStart(2, '0');
    const minute = String(now.getUTCMinutes()).padStart(2, '0');
    const second = String(now.getUTCSeconds()).padStart(2, '0');
    const dateStamp = `${year}${month}${day}`;
    return {
        'amzDate': `${dateStamp}T${hour}${minute}${second}Z`,
        'dateStamp': dateStamp,
    };
}

/**
 * --- 计算 HMAC-SHA256 摘要 ---
 * @param key 密钥字节或字符串
 * @param data 待签名文本
 * @returns 原始摘要字节
 */
function hmacSha256(key: string | Buffer, data: string): Buffer {
    return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}
