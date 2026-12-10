import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { test } from 'node:test';
import * as lS3 from '../../lib/s3.js';

function createStubCtr() {
    const config = {
        const: { logPath: '' },
        set: { log: false },
        s3: {
            TENCENT: {
                sid: 'test-sid',
                skey: 'test-skey',
                region: 'ap-shanghai',
                bucket: 'test-bucket',
            },
        },
    };
    return {
        getPrototype(key) {
            return key === '_config' ? config : undefined;
        },
    };
}

async function withMockS3Server(handler, fn) {
    const requests = [];
    const server = http.createServer((req, res) => {
        const chunks = [];
        req.on('data', chunk => chunks.push(chunk));
        req.on('end', () => {
            const body = Buffer.concat(chunks);
            requests.push({
                method: req.method,
                url: req.url,
                headers: req.headers,
                body,
            });
            handler(req, res, body, requests.length);
        });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    try {
        await fn({ port, requests });
    }
    finally {
        await new Promise(resolve => server.close(resolve));
    }
}

function createLocalS3(port) {
    const client = lS3.get(createStubCtr(), { service: lS3.ESERVICE.TENCENT });
    // 指向本地模拟服务端，保留完整中间件与 SigV4 签名链路
    client._link.config.endpoint = async () => ({
        protocol: 'http:',
        hostname: '127.0.0.1',
        port,
        path: '/',
    });
    client._link.config.forcePathStyle = true;
    return client;
}

test('deleteObjects sends valid Content-MD5 signed in SigV4 and strips CRC32 header', async () => {
    await withMockS3Server((_req, res) => {
        res.writeHead(200, { 'content-type': 'application/xml' });
        res.end('<?xml version="1.0" encoding="UTF-8"?><DeleteResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Deleted><Key>a.jpg</Key></Deleted><Deleted><Key>b.jpg</Key></Deleted></DeleteResult>');
    }, async ({ port, requests }) => {
        const client = createLocalS3(port);
        try {
            const ok = await client.deleteObjects(['a.jpg', 'b.jpg']);
            assert.equal(ok, true);
            assert.equal(requests.length, 1);
            const req = requests[0];
            const expectedMd5 = crypto.createHash('md5').update(req.body).digest('base64');
            assert.equal(req.headers['content-md5'], expectedMd5);
            assert.equal(req.headers['x-amz-checksum-crc32'], undefined);
            assert.match(String(req.headers['authorization']), /SignedHeaders=[^,]*content-md5/);
        }
        finally {
            client.destroy();
        }
    });
});

test('deleteObjects chunks more than 1000 keys and returns true immediately for empty array', async () => {
    await withMockS3Server((_req, res) => {
        res.writeHead(200, { 'content-type': 'application/xml' });
        res.end('<?xml version="1.0" encoding="UTF-8"?><DeleteResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"></DeleteResult>');
    }, async ({ port, requests }) => {
        const client = createLocalS3(port);
        try {
            assert.equal(await client.deleteObjects([]), true);
            assert.equal(requests.length, 0);

            const keys = Array.from({ length: 1005 }, (_, i) => `k/${i}.jpg`);
            assert.equal(await client.deleteObjects(keys), true);
            assert.equal(requests.length, 2);
            assert.equal((requests[0].body.toString('utf8').match(/<Key>/g) ?? []).length, 1000);
            assert.equal((requests[1].body.toString('utf8').match(/<Key>/g) ?? []).length, 5);
        }
        finally {
            client.destroy();
        }
    });
});

test('deleteObjects returns false when S3 responds 200 with item Errors', async () => {
    await withMockS3Server((_req, res) => {
        res.writeHead(200, { 'content-type': 'application/xml' });
        res.end('<?xml version="1.0" encoding="UTF-8"?><DeleteResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Error><Key>a.jpg</Key><Code>AccessDenied</Code><Message>Denied</Message></Error></DeleteResult>');
    }, async ({ port }) => {
        const client = createLocalS3(port);
        try {
            assert.equal(await client.deleteObjects(['a.jpg']), false);
        }
        finally {
            client.destroy();
        }
    });
});
