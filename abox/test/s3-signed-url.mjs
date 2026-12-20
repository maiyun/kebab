import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as lS3 from '../../lib/s3.js';

function createStubCtr(s3Config = {}) {
    const config = {
        const: { logPath: '' },
        set: { log: false },
        s3: {
            AMAZON: {
                sid: 'AKIAIOSFODNN7EXAMPLE',
                skey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
                region: 'us-east-1',
                bucket: 'examplebucket',
            },
            TENCENT: {
                sid: 'cos-sid',
                skey: 'cos-skey',
                region: 'ap-shanghai',
                bucket: 'file-cn-1250000000',
            },
            ALIBABA: {
                sid: 'oss-sid',
                skey: 'oss-skey',
                region: 'cn-hangzhou',
                bucket: 'oss-bucket',
            },
            CF: {
                account: 'acct123456',
                sid: 'r2-sid',
                skey: 'r2-skey',
                region: 'auto',
                bucket: 'r2-bucket',
            },
            ...s3Config,
        },
    };
    return {
        getPrototype(key) {
            return key === '_config' ? config : undefined;
        },
    };
}

test('getSignedUrl matches AWS S3 official SigV4 query presign vector', (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2013, 4, 24, 0, 0, 0) });
    const client = lS3.get(createStubCtr(), { service: lS3.ESERVICE.AMAZON });
    try {
        const url = client.getSignedUrl('test.txt', {
            domain: 'examplebucket.s3.amazonaws.com',
            expiresIn: 86400,
        });
        assert.equal(
            url,
            'https://examplebucket.s3.amazonaws.com/test.txt'
            + '?X-Amz-Algorithm=AWS4-HMAC-SHA256'
            + '&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request'
            + '&X-Amz-Date=20130524T000000Z'
            + '&X-Amz-Expires=86400'
            + '&X-Amz-SignedHeaders=host'
            + '&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404'
        );
    }
    finally {
        client.destroy();
    }
});

test('getSignedUrl handles provider default endpoints, bucket override, and custom domain', (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 20, 12, 0, 0) });
    const ctr = createStubCtr();

    const cos = lS3.get(ctr, { service: lS3.ESERVICE.TENCENT });
    const oss = lS3.get(ctr, { service: lS3.ESERVICE.ALIBABA });
    const r2 = lS3.get(ctr, { service: lS3.ESERVICE.CF });
    const aws = lS3.get(ctr, { service: lS3.ESERVICE.AMAZON });
    try {
        // 腾讯云默认虚拟主机风格 + 临时指定 bucket
        const cosUrl = cos.getSignedUrl('/dir/hello world!().zip', {
            bucket: 'pfile-cn-1250000000',
            disposition: 'attachment; filename="report.zip"',
            type: 'application/zip',
            expiresIn: 120,
        });
        assert.equal(typeof cosUrl, 'string');
        const parsedCos = new URL(cosUrl);
        assert.equal(parsedCos.origin, 'https://pfile-cn-1250000000.cos.ap-shanghai.myqcloud.com');
        assert.equal(parsedCos.pathname, '/dir/hello%20world%21%28%29.zip');
        assert.equal(parsedCos.searchParams.get('X-Amz-Expires'), '120');
        assert.equal(parsedCos.searchParams.get('response-content-disposition'), 'attachment; filename="report.zip"');
        assert.equal(parsedCos.searchParams.get('response-content-type'), 'application/zip');

        // 自定义源站域名默认不拼 bucket；支持 http + 端口
        const customCos = cos.getSignedUrl('a/b.xlsx', {
            domain: 'pfile-cn.example.com',
        });
        assert.equal(new URL(customCos).origin, 'https://pfile-cn.example.com');
        assert.equal(new URL(customCos).pathname, '/a/b.xlsx');

        const customPathStyle = cos.getSignedUrl('a/b.xlsx', {
            domain: 'http://127.0.0.1:9000/',
            bucket: 'custom-bucket',
            pathStyle: true,
        });
        assert.equal(new URL(customPathStyle).origin, 'http://127.0.0.1:9000');
        assert.equal(new URL(customPathStyle).pathname, '/custom-bucket/a/b.xlsx');

        // CF R2 默认路径风格，支持切换 bucket
        const r2Url = r2.getSignedUrl('export/a.zip', { bucket: 'pfile-as' });
        assert.equal(new URL(r2Url).origin, 'https://acct123456.r2.cloudflarestorage.com');
        assert.equal(new URL(r2Url).pathname, '/pfile-as/export/a.zip');

        // 阿里云 OSS 默认虚拟主机风格
        const ossUrl = oss.getSignedUrl('a.txt');
        assert.equal(new URL(ossUrl).origin, 'https://oss-bucket.oss-cn-hangzhou.aliyuncs.com');
        assert.equal(new URL(ossUrl).pathname, '/a.txt');

        // AWS 默认虚拟主机风格与显式路径风格
        const awsVhost = aws.getSignedUrl('a.txt');
        assert.equal(new URL(awsVhost).origin, 'https://examplebucket.s3.us-east-1.amazonaws.com');
        const awsPath = aws.getSignedUrl('a.txt', { pathStyle: true });
        assert.equal(new URL(awsPath).origin, 'https://s3.us-east-1.amazonaws.com');
        assert.equal(new URL(awsPath).pathname, '/examplebucket/a.txt');
    }
    finally {
        cos.destroy();
        oss.destroy();
        r2.destroy();
        aws.destroy();
    }
});

test('getSignedUrl signs custom headers and extra query while protecting reserved SigV4 params', (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 11, 20, 12, 0, 0) });
    const client = lS3.get(createStubCtr(), { service: lS3.ESERVICE.AMAZON });
    try {
        const url = client.getSignedUrl('upload/doc.pdf', {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/pdf',
                'X-Amz-Meta-Author': '  alice   bob ',
            },
            query: {
                'versionId': 'v1',
                'X-Amz-Expires': '999999',
            },
            expiresIn: 60,
        });
        assert.equal(typeof url, 'string');
        const parsed = new URL(url);
        assert.equal(parsed.searchParams.get('X-Amz-Expires'), '60');
        assert.equal(parsed.searchParams.get('versionId'), 'v1');
        assert.equal(parsed.searchParams.get('X-Amz-SignedHeaders'), 'content-type;host;x-amz-meta-author');
        assert.match(parsed.searchParams.get('X-Amz-Signature') ?? '', /^[0-9a-f]{64}$/);
    }
    finally {
        client.destroy();
    }
});

test('getSignedUrl returns false for invalid arguments or missing config', () => {
    const client = lS3.get(createStubCtr(), { service: lS3.ESERVICE.TENCENT });
    const noCreds = lS3.get(createStubCtr({ TENCENT: { sid: '', skey: '', region: 'ap-shanghai', bucket: 'bk' } }), {
        service: lS3.ESERVICE.TENCENT,
    });
    const noBucket = lS3.get(createStubCtr({ TENCENT: { sid: 'a', skey: 'b', region: 'ap-shanghai', bucket: '' } }), {
        service: lS3.ESERVICE.TENCENT,
    });
    const noAccountR2 = lS3.get(createStubCtr({ CF: { account: '', sid: 'a', skey: 'b', region: 'auto', bucket: 'bk' } }), {
        service: lS3.ESERVICE.CF,
    });
    try {
        assert.equal(client.getSignedUrl(''), false);
        assert.equal(client.getSignedUrl('///'), false);
        assert.equal(client.getSignedUrl('a.txt', { expiresIn: 0 }), false);
        assert.equal(client.getSignedUrl('a.txt', { expiresIn: 604801 }), false);
        assert.equal(client.getSignedUrl('a.txt', { expiresIn: 12.5 }), false);
        assert.equal(client.getSignedUrl('a.txt', { method: 'DELETE' }), false);
        assert.equal(client.getSignedUrl('a.txt', { domain: '' }), false);
        assert.equal(client.getSignedUrl('a.txt', { domain: 'https://a.com/subpath' }), false);
        assert.equal(client.getSignedUrl('a.txt', { domain: 'https://user:pass@a.com' }), false);
        assert.equal(client.getSignedUrl('a.txt', { domain: 'ftp://a.com' }), false);
        assert.equal(noCreds.getSignedUrl('a.txt'), false);
        assert.equal(noBucket.getSignedUrl('a.txt'), false);
        assert.equal(noBucket.getSignedUrl('a.txt', { domain: 'pfile.example.com', pathStyle: true }), false);
        assert.equal(noAccountR2.getSignedUrl('a.txt'), false);
    }
    finally {
        client.destroy();
        noCreds.destroy();
        noBucket.destroy();
        noAccountR2.destroy();
    }
});
