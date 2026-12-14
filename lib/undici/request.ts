/**
 * Project: Kebab, User: JianSuoQiYue
 * Date: 2020-4-9 20:02:39
 * Last: 2020-4-9 20:47:58, 2022-09-10 01:35:34, 2025-9-23 12:41:58, 2026-8-22
 */
import * as stream from 'stream';
import * as lCookie from '#kebab/lib/cookie.js';
import * as lUndici from '#kebab/lib/undici.js';
import * as lResponse from './response.js';

export class Request {

    /** --- get 或 post 的数据 --- */
    private _data: Record<string, any> | Buffer | string | stream.Readable | undefined = undefined;

    /** --- 访问的 URL --- */
    private readonly _url: string = '';

    /** --- 要传递的参数 --- */
    private _opt: lUndici.IRequestOptions = {};

    public constructor(url: string) {
        this._url = url;
    }

    /**
     * --- 设置 get 或 post 的数据 ---
     * @param data 数据
     */
    public data(data: Record<string, any> | Buffer | string | stream.Readable): this {
        this._data = data;
        return this;
    }

    /**
     * --- 设置 get 或 post 请求 ---
     * @param method
     */
    public method(method: 'GET' | 'POST'): this {
        this._opt['method'] = method;
        return this;
    }

    /**
     * --- method get 方法别名 ---
     */
    public get(): this {
        return this.method('GET');
    }

    /**
     * --- method post 方法别名 ---
     */
    public post(): this {
        return this.method('POST');
    }

    /**
     * --- 设置提交模式，json 还是普通 form ---
     * @param type
     */
    public type(type: 'form' | 'json'): this {
        this._opt['type'] = type;
        return this;
    }

    /**
     * --- type json 方法别名 ---
     */
    public json(): this {
        return this.type('json');
    }

    /**
     * --- 设置请求有效期 ---
     * @param timeout 秒
     */
    public timeout(timeout: number): this {
        this._opt['timeout'] = timeout;
        return this;
    }

    /**
     * --- 设置空闲连接允许复用的最长时间 ---
     * @param timeout 秒数；非正数或无效值按未设置处理；默认无服务端提示时为 4 秒，有提示时采用提示值减 2 秒且最多 600 秒
     */
    public keepAliveTimeout(timeout: number): this {
        this._opt['keepAliveTimeout'] = timeout;
        return this;
    }

    /**
     * --- 设置连接建立后允许承接新请求的最长时间 ---
     * @param timeout 秒数；非正数或无效值按未设置处理；达到后不再复用但不会中断在途请求，默认不限制
     */
    public reuseTimeout(timeout: number): this {
        this._opt['reuseTimeout'] = timeout;
        return this;
    }

    /**
     * --- 设置网络异常后的重试次数 ---
     * @param retry 重试次数，默认为 1；非幂等请求需由调用方保证安全
     */
    public retry(retry: number = 1): this {
        this._opt['retry'] = retry;
        return this;
    }

    /**
     * --- 设置是否跟随请求方的 location，留空为跟随，不设置为不跟随 ---
     * @param follow
     */
    public follow(follow: number = 5): this {
        this._opt['follow'] = follow;
        return this;
    }

    /**
     * --- 设置域名 -> ip的对应键值，就像电脑里的 hosts 一样 ---
     * @param hosts
     */
    public hosts(hosts: Record<string, string> | string): this {
        this._opt['hosts'] = hosts;
        return this;
    }

    /**
     * --- 设置后将直接保存到本地文件，不会返回，save 为本地实体路径 ---
     * @param save
     */
    public save(save: string): this {
        this._opt['save'] = save;
        return this;
    }

    /**
     * --- 设置使用的本地网卡 IP ---
     * @param addr
     */
    public local(addr: string): this {
        this._opt['local'] = addr;
        return this;
    }

    /**
     * --- 强制指定解析与连接使用的 IP 协议族 ---
     * @param family 4 为 IPv4，6 为 IPv6
     * @returns 当前请求对象
     */
    public family(family: 4 | 6): this {
        this._opt['family'] = family;
        return this;
    }

    /**
     * --- 批量设置提交的 headers ---
     * @param headers
     */
    public headers(headers: lUndici.THttpHeaders): this {
        this._opt['headers'] = headers;
        return this;
    }

    /**
     * --- 设置单条 header ---
     * @param name
     * @param val
     */
    public setHeader(name: string, val: string): this {
        this._opt['headers'] ??= {};
        this._opt['headers'][name] = val;
        return this;
    }

    /**
     * --- 发起请求 ---
     * @param cookie
     */
    public request(cookie?: Record<string, lCookie.ICookie>): Promise<lResponse.Response> {
        this._opt.cookie = cookie;
        return lUndici.request(this._url, this._data, this._opt);
    }

}
