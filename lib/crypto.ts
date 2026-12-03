/**
 * Project: Kebab, User: JianSuoQiYue
 * Date: 2019-4-2 14:01:06
 */
import * as crypto from 'crypto';
// --- 库和定义 ---
import * as lFs from '#kebab/lib/fs.js';
import * as lCore from '#kebab/lib/core.js';
import * as lPassword from '#kebab/lib/crypto/password.js';

// --- 非对称加密 ---

/**
 * --- 创建非对称秘钥 ---
 * @param type 如 rsa/ec
 * @param options 参数
 */
export function generateKeyPair(type: string, options: {
    'modulusLength'?: number;
    'namedCurve'?: string;
    'publicKeyEncoding'?: {
        'type'?: 'pkcs1' | 'spki';
        'format'?: 'pem' | 'der';
    };
    'privateKeyEncoding'?: {
        'type'?: 'pkcs1' | 'pkcs8' | 'sec1';
        'format'?: 'pem' | 'der';
    };
} = {}): Promise<{
        'public': string | Buffer;
        'private': string | Buffer;
    }> {
    return new Promise(resolve => {
        options.modulusLength ??= 2048;
        if (options.namedCurve !== undefined) {
            options.namedCurve = options.namedCurve.toUpperCase();
        }
        options.publicKeyEncoding ??= {
            'format': 'pem',
            'type': 'spki'
        };
        options.publicKeyEncoding.type ??= 'spki';
        options.publicKeyEncoding.format ??= 'pem';
        options.privateKeyEncoding ??= {
            'format': 'pem',
            'type': 'pkcs8'
        };
        options.privateKeyEncoding.type ??= 'pkcs8';
        options.privateKeyEncoding.format ??= 'pem';
        /** --- 由于 generateKeyPair 重载过多且 options 为 any，此处参数也采用 any --- */
        crypto.generateKeyPair(type as any, options as any, (
            err: Error | null, publicKey: any, privateKey: any
        ) => {
            resolve({
                'private': privateKey,
                'public': publicKey
            });
        });
    });
}

/**
 * --- 非对称加签 ---
 * @param data 数据
 * @param privateKey 私钥
 * @param format 输出格式
 * @param algorithm 哈希方式
 */
export function sign(
    data: string | NodeJS.ArrayBufferView, privateKey: crypto.KeyLike | crypto.SignKeyObjectInput | crypto.SignPrivateKeyInput | crypto.SignJsonWebKeyInput, format: 'hex' | 'base64' | 'binary', algorithm?: string
): string;
export function sign(
    data: string | NodeJS.ArrayBufferView, privateKey: crypto.KeyLike | crypto.SignKeyObjectInput | crypto.SignPrivateKeyInput | crypto.SignJsonWebKeyInput, format?: 'buffer', algorithm?: string
): Buffer;
export function sign(
    data: string | NodeJS.ArrayBufferView, privateKey: crypto.KeyLike | crypto.SignKeyObjectInput | crypto.SignPrivateKeyInput | crypto.SignJsonWebKeyInput, format: 'hex' | 'base64' | 'buffer' | 'binary' = 'buffer', algorithm: string = 'sha256'
): string | Buffer {
    const sign = crypto.createSign(algorithm);
    sign.update(data);
    return format === 'buffer' ? sign.sign(privateKey) : sign.sign(privateKey, format);
}

/**
 * --- 非对称验签 ---
 * @param data 数据
 * @param object 证书
 * @param signature 签名
 * @param algorithm 哈希方式
 */
export function verify(
    data: string | NodeJS.ArrayBufferView, object: crypto.KeyLike | crypto.VerifyKeyObjectInput | crypto.VerifyPublicKeyInput | crypto.VerifyJsonWebKeyInput, signature: NodeJS.ArrayBufferView, algorithm: string = 'sha256'
): boolean {
    const verify = crypto.createVerify(algorithm);
    verify.update(data);
    return verify.verify(object, signature);
}

/**
 * --- 非对称公钥加密 ---
 * @param key 公钥
 * @param buffer 数据
 */
export function publicEncrypt(
    key: crypto.KeyLike | crypto.PublicKeyInput | crypto.PrivateKeyInput, buffer: NodeJS.ArrayBufferView | string
): Buffer {
    return crypto.publicEncrypt(key, buffer);
}

/**
 * --- 非对称私钥加密 ---
 * @param key 私钥
 * @param buffer 数据
 */
export function privateEncrypt(
    key: crypto.KeyLike | crypto.PrivateKeyInput, buffer: NodeJS.ArrayBufferView | string
): Buffer {
    return crypto.privateEncrypt(key, buffer);
}

/**
 * --- 非对称公钥解密 ---
 * @param key 公钥
 * @param buffer 数据
 */
export function publicDecrypt(
    key: crypto.KeyLike | crypto.PublicKeyInput | crypto.PrivateKeyInput, buffer: NodeJS.ArrayBufferView | string
): Buffer {
    return crypto.publicDecrypt(key, buffer);
}

/**
 * --- 非对称私钥解密 ---
 * @param key 私钥
 * @param buffer 数据
 */
export function privateDecrypt(
    key: crypto.KeyLike | crypto.PrivateKeyInput, buffer: NodeJS.ArrayBufferView | string
): Buffer {
    return crypto.privateDecrypt(key, buffer);
}

// --- Cipher (AES/SM4...) 加/解密 ---

/** --- 勿使用，无 iv 默认，但勿使用 --- */
export const AES_256_ECB = 'aes-256-ecb';
/** --- 一般不用，兼容性场景下用 --- */
export const AES_256_CBC = 'aes-256-cbc';
/** --- 设置 iv 会自动切换为 CTR，流式下使用，非流直接使用 GCM --- */
export const AES_256_CTR = 'aes-256-ctr';
/** --- 非流直接使用 GCM --- */
export const AES_256_GCM = 'aes-256-gcm';

/** --- SM4 如果未设置 iv，则默认这个 --- */
export const SM4_ECB = 'sm4-ecb';
export const SM4_CBC = 'sm4-cbc';
/** --- SM4 一般用这个，设置 iv，自动就切换成了这个 --- */
export const SM4_CFB = 'sm4-cfb';

/**
 * --- cipher 加密，强烈不建议使用 AES_256_ECB ---
 * @param original 原始字符串
 * @param key 密钥 32 个英文字母和数字
 * @param iv 向量 16(CTR) 或 12(GCM) 个英文字母和数字
 * @param method 加密方法
 * @param output 输出类型
 */
export function cipherEncrypt(original: string | Buffer, key: crypto.KeyLike, iv: string = '', method: string = AES_256_ECB, output: 'base64' | 'buffer' = 'base64'): string | Buffer | false {
    try {
        if (typeof key === 'string') {
            if (method.startsWith('sm4-')) {
                if (Buffer.byteLength(key) !== 16) {
                    key = hashHmac('md5', key, 'MaiyunSalt', 'buffer');
                }
            }
            else if (key.length !== 32) {
                key = hashHmac('md5', key, 'MaiyunSalt');
            }
        }
        if (iv) {
            if (method === AES_256_CTR) {
                if (iv.length !== 16) {
                    return false;
                }
            }
            else if (method === AES_256_GCM) {
                if (iv.length !== 12) {
                    return false;
                }
            }
        }
        /** --- 由于 createCipheriv 在 method 为 string 类型时无法自动匹配 GCM 类型的 options，故此处使用 any --- */
        const cip = crypto.createCipheriv(method, key, iv, (method === AES_256_GCM) ? {
            'authTagLength': 16,
        } as any : undefined);
        let r: string | Buffer;
        if (output !== 'buffer') {
            // --- base64 ---
            if (typeof original === 'string') {
                r = cip.update(original, 'utf8', 'base64');
            }
            else {
                r = cip.update(original, undefined, 'base64');
            }
            r += cip.final('base64');
            if (method === AES_256_GCM) {
                r += (cip as crypto.CipherGCM).getAuthTag().toString('hex');
            }
        }
        else {
            // --- buffer ---
            if (typeof original === 'string') {
                r = cip.update(original, 'utf8');
            }
            else {
                r = cip.update(original);
            }
            r = Buffer.concat([r, cip.final()]);
            if (method === AES_256_GCM) {
                r = Buffer.concat([r, (cip as crypto.CipherGCM).getAuthTag()]);
            }
        }
        return r;
    }
    catch {
        return false;
    }
}

/**
 * --- AES 加密 ---
 * @param original 原始字符串
 * @param key 密钥尽量 32 个英文字母和数字，不是 32 个系统会自动处理
 * @param iv 向量 16(CTR) 或 12(GCM) 个英文字母和数字
 * @param method 加密方法
 * @param output 输出类型
 */
export function aesEncrypt(original: string | Buffer, key: crypto.KeyLike, iv: string, method: string, output: 'buffer'): Buffer | false;
export function aesEncrypt(original: string | Buffer, key: crypto.KeyLike, iv?: string, method?: string, output?: 'base64'): string | false;
export function aesEncrypt(original: string | Buffer, key: crypto.KeyLike, iv: string = '', method: string = AES_256_ECB, output: 'base64' | 'buffer' = 'base64'): string | Buffer | false {
    if (iv !== '') {
        method = method === AES_256_ECB ? AES_256_CTR : method;
    }
    return cipherEncrypt(original, key, iv, method, output);
}

/**
 * --- AES GCM 托管加密 ---
 * @param original 原始字符串
 * @param key 密钥尽量 32 个英文字母和数字，不是 32 个系统会自动处理
 * @param output 输出类型
 */
export function gcmEncrypt(original: string | Buffer, key: crypto.KeyLike, output: 'buffer'): Buffer | false;
export function gcmEncrypt(original: string | Buffer, key: crypto.KeyLike, output?: 'base64'): string | false;
export function gcmEncrypt(original: string | Buffer, key: crypto.KeyLike, output: 'base64' | 'buffer' = 'base64'): string | Buffer | false {
    const iv = lCore.random(12, lCore.RANDOM_LUNS);
    const rtn = cipherEncrypt(original, key, iv, AES_256_GCM, output);
    if (!rtn) {
        return false;
    }
    return typeof rtn === 'string' ? iv + rtn : Buffer.concat([Buffer.from(iv), rtn]);
}

/**
 * --- SM4 加密 ---
 * @param original 原始字符串
 * @param key 密钥 32 个英文字母和数字
 * @param iv 向量 16 个英文字母和数字
 * @param method 加密方法
 */
export function sm4Encrypt(original: string | Buffer, key: crypto.KeyLike, iv: string, method: string, output: 'buffer'): Buffer | false;
export function sm4Encrypt(original: string | Buffer, key: crypto.KeyLike, iv?: string, method?: string, output?: 'base64'): string | false;
export function sm4Encrypt(original: string | Buffer, key: crypto.KeyLike, iv: string = '', method: string = SM4_ECB, output: 'base64' | 'buffer' = 'base64'): string | Buffer | false {
    if (iv !== '') {
        method = method === SM4_ECB ? SM4_CFB : method;
    }
    return cipherEncrypt(original, key, iv, method, output);
}

/**
 * --- cipher 解密 ---
 * @param encrypt 需解密的字符串
 * @param key 密钥 32 个英文字母和数字
 * @param iv 向量 16(CTR) 或 12(GCM) 个英文字母和数字
 * @param method 加密方法
 * @param output 输出类型
 */
export function cipherDecrypt(encrypt: string | Buffer, key: crypto.KeyLike, iv: string = '', method: string = AES_256_ECB, output: 'binary' | 'buffer' = 'binary'): string | Buffer | false {
    try {
        if (typeof key === 'string') {
            if (method.startsWith('sm4-')) {
                if (Buffer.byteLength(key) !== 16) {
                    key = hashHmac('md5', key, 'MaiyunSalt', 'buffer');
                }
            }
            else if (key.length !== 32) {
                key = hashHmac('md5', key, 'MaiyunSalt');
            }
        }
        if (iv) {
            if (method === AES_256_CTR) {
                if (iv.length !== 16) {
                    return false;
                }
            }
            else if (method === AES_256_GCM) {
                if (iv.length !== 12) {
                    return false;
                }
            }
        }
        /** --- 由于 createDecipheriv 在 method 为 string 类型时无法自动匹配 GCM 类型的 options，故此处使用 any --- */
        const cip = crypto.createDecipheriv(method, key, iv, (method === AES_256_GCM) ? {
            'authTagLength': 16,
        } as any : undefined);
        if (method === AES_256_GCM) {
            if (typeof encrypt === 'string') {
                (cip as crypto.DecipherGCM).setAuthTag(Buffer.from(encrypt.slice(-32), 'hex'));
                encrypt = encrypt.slice(0, -32);
            }
            else {
                (cip as crypto.DecipherGCM).setAuthTag(encrypt.subarray(-16));
                encrypt = encrypt.subarray(0, -16);
            }
        }
        let r: string | Buffer;
        if (output !== 'buffer') {
            // --- base64 ---
            if (typeof encrypt === 'string') {
                r = cip.update(encrypt, 'base64', 'binary');
            }
            else {
                r = cip.update(encrypt, undefined, 'binary');
            }
            r += cip.final('binary');
        }
        else {
            // --- buffer ---
            if (typeof encrypt === 'string') {
                r = cip.update(encrypt, 'base64');
            }
            else {
                r = cip.update(encrypt);
            }
            r = Buffer.concat([r, cip.final()]);
        }
        return r;
    }
    catch {
        return false;
    }
}

/**
 * --- AES 解密 ---
 * @param encrypt 需解密的字符串
 * @param key 密钥 32 个英文字母和数字
 * @param iv 向量 16(CTR) 或 12(GCM) 个英文字母和数字
 * @param method 加密方法
 */
export function aesDecrypt(encrypt: string | Buffer, key: crypto.KeyLike, iv: string, method: string, output: 'buffer'): Buffer | false;
export function aesDecrypt(encrypt: string | Buffer, key: crypto.KeyLike, iv?: string, method?: string, output?: 'binary'): string | false;
export function aesDecrypt(encrypt: string | Buffer, key: crypto.KeyLike, iv: string = '', method: string = AES_256_ECB, output: 'binary' | 'buffer' = 'binary'): string | Buffer | false {
    if (iv !== '') {
        method = method === AES_256_ECB ? AES_256_CTR : method;
    }
    return cipherDecrypt(encrypt, key, iv, method, output);
}

/**
 * --- AES 解密 ---
 * @param encrypt 需解密的字符串
 * @param key 密钥 32 个英文字母和数字
 * @param output 输出类型
 */
export function gcmDecrypt(encrypt: string | Buffer, key: crypto.KeyLike, output: 'buffer'): Buffer | false;
export function gcmDecrypt(encrypt: string | Buffer, key: crypto.KeyLike, output?: 'binary'): string | false;
export function gcmDecrypt(encrypt: string | Buffer, key: crypto.KeyLike, output: 'binary' | 'buffer' = 'binary'): string | Buffer | false {
    return cipherDecrypt(
        typeof encrypt === 'string' ? encrypt.slice(12) : encrypt.subarray(12),
        key,
        typeof encrypt === 'string' ? encrypt.slice(0, 12) : encrypt.subarray(0, 12).toString(),
        AES_256_GCM, output
    );
}

/**
 * --- SM4 解密 ---
 * @param encrypt 需解密的字符串
 * @param key 密钥 32 个英文字母和数字
 * @param iv 向量 16 个英文字母和数字
 * @param method 加密方法
 */
export function sm4Decrypt(encrypt: string | Buffer, key: crypto.KeyLike, iv: string, method: string, output: 'buffer'): Buffer | false;
export function sm4Decrypt(encrypt: string | Buffer, key: crypto.KeyLike, iv?: string, method?: string, output?: 'binary'): string | false;
export function sm4Decrypt(encrypt: string | Buffer, key: crypto.KeyLike, iv: string = '', method: string = SM4_ECB, output: 'binary' | 'buffer' = 'binary'): string | Buffer | false {
    if (iv !== '') {
        method = method === SM4_ECB ? SM4_CFB : method;
    }
    return cipherDecrypt(encrypt, key, iv, method, output);
}

/**
 * --- hash 或 hmac 加密 ---
 * @param algorithm 哈希方式
 * @param data 源数据
 * @param key 设置则采用 hmac 加密
 */
export function hashHmac(algorithm: string, data: Buffer | string, key?: crypto.KeyLike, format?: 'hex' | 'base64'): string;
export function hashHmac(algorithm: string, data: Buffer | string, key: crypto.KeyLike | undefined, format: 'buffer'): Buffer;
export function hashHmac(algorithm: string, data: Buffer | string, key?: crypto.KeyLike, format: 'hex' | 'base64' | 'buffer' = 'hex'): string | Buffer {
    const cry = key !== undefined ? crypto.createHmac(algorithm, key) : crypto.createHash(algorithm);
    cry.update(data);
    if (format === 'buffer') {
        return cry.digest();
    }
    else {
        return cry.digest(format);
    }
}

/**
 * --- hash 或 hmac 加密文件 ---
 * @param algorithm 加密方式，如 md5、sha256、sm3 等
 * @param path 文件路径
 * @param key 设置则采用 hmac 加密
 */
export function hashHmacFile(algorithm: string, path: string, key?: crypto.KeyLike, encoding?: 'hex' | 'base64' | 'base64url'): Promise<string | false>;
export function hashHmacFile(algorithm: string, path: string, key: crypto.KeyLike, encoding: 'buffer'): Promise<Buffer | false>;
export function hashHmacFile(algorithm: string, path: string, key?: crypto.KeyLike, encoding: 'hex' | 'base64' | 'base64url' | 'buffer' = 'hex'): Promise<string | Buffer | false> {
    return new Promise(function(resolve) {
        const cry = key !== undefined ? crypto.createHmac(algorithm, key) : crypto.createHash(algorithm);
        const rs = lFs.createReadStream(path);
        rs.on('data', (chunk) => {
            cry.update(chunk);
        }).on('end', function() {
            if (encoding === 'buffer') {
                resolve(cry.digest());
            }
            else {
                resolve(cry.digest(encoding));
            }
        }).on('error', function() {
            resolve(false);
        });
    });
}

/**
 * --- base64 编码 ---
 * @param data 字符串或 Buffer
 * @param pad 是否保留末尾 = 填充，默认 true
 * @returns base64 编码字符串
 */
export function base64Encode(data: string | Buffer, pad: boolean = true): string {
    const encoded = (typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data)).toString('base64');
    return pad ? encoded : encoded.replace(/=+$/, '');
}

/**
 * --- base64 解码 ---
 * @param data base64 编码的字符串
 * @param encoding 指定解出 Buffer 还是 string ---
 */
export function base64Decode(data: string, encoding: 'buffer'): Buffer;
export function base64Decode(data: string, encoding?: 'utf8'): string;
export function base64Decode(data: string, encoding: 'utf8' | 'buffer' = 'utf8'): Buffer | string {
    const buffer = Buffer.from(data, 'base64');
    if (encoding === 'buffer') {
        return buffer;
    }
    return buffer.toString('utf8');
}

/**
 * --- 生成 uuid ---
 * @param options 选项
 */
export function uuid(options?: crypto.RandomUUIDOptions): string {
    return crypto.randomUUID(options);
}

/** --- 密码散列的计算成本，未指定的选项使用默认值 --- */
export interface IPasswordOptions {
    /** --- 内存成本，单位 KiB，默认 65536（64 MiB）；整数，至少为并行度的 8 倍，最多 262144 --- */
    'memory'?: number;
    /** --- 计算轮数，默认 3；整数，范围 1～10 --- */
    'passes'?: number;
    /** --- 并行度，默认 1；整数，范围 1～8 --- */
    'parallelism'?: number;
}

/**
 * --- 使用 Argon2id 生成包含随机盐和计算参数的密码散列 ---
 * 需要 Node.js 24.7.0+；固定使用 16 字节随机盐和 32 字节散列，不修改或截断密码。
 * @param password 原始密码，按 UTF-8 编码；长度和强度由应用校验
 * @param options 计算成本，省略时使用 64 MiB 内存、3 轮和并行度 1
 * @returns 可直接保存的 PHC 字符串；参数无效、运行环境不支持或计算失败时返回 false
 */
export function passwordHash(password: string, options: IPasswordOptions = {}): Promise<string | false> {
    return lPassword.hash(password, options);
}

/**
 * --- 使用散列中保存的参数验证密码 ---
 * 接受 Argon2id v19，成本范围与 IPasswordOptions 相同，盐为 8～64 字节、散列为 16～64 字节。
 * @param password 原始密码，按 UTF-8 编码
 * @param encoded 数据库存储的 PHC 字符串，不接受客户端指定的散列
 * @returns 匹配返回 true；不匹配、格式不支持或参数越界返回 false；环境不支持或计算失败时返回 null
 */
export function passwordVerify(password: string, encoded: string): Promise<boolean | null> {
    return lPassword.verify(password, encoded);
}
