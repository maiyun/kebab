import * as assert from 'node:assert/strict';
import * as nodeTest from 'node:test';

import * as lDb from '#kebab/lib/db.js';
import * as lSql from '#kebab/lib/sql.js';
import sMod from '#kebab/sys/mod.js';

class VectorTestMod extends sMod {

    static _$table = 'kb_chunk';

    static _$primary = 'id';

    static _$partition = ['kb_id'];

    static _$vectors = ['embedding'];

}

class PlainTestMod extends sMod {

    static _$table = 'plain_chunk';

    static _$primary = 'id';

}

class FakePgDb {

    constructor(rows = []) {
        this.calls = [];
        this.rows = rows;
    }

    getService() {
        return lDb.ESERVICE.PGSQL;
    }

    query(sql, data = []) {
        this.calls.push({ 'type': 'query', 'sql': sql, 'data': data });
        return Promise.resolve({
            'rows': this.rows.map(row => ({ ...row })),
            'fields': [],
            'error': null,
            'result': 1,
        });
    }

    execute(sql, data = []) {
        this.calls.push({ 'type': 'execute', 'sql': sql, 'data': data });
        return Promise.resolve({
            'packet': {
                'affected': 1,
                'insert': 11,
            },
            'fields': [],
            'error': null,
            'result': 1,
        });
    }

}

await nodeTest.test('lSql.vector and parseVector serialize, parse, and fail closed on invalid input', () => {
    const queryVec = [0.1, -0.25, 0.5];
    const sql = lSql.get({ 'service': lSql.ESERVICE.PGSQL });
    sql.select([
        'id',
        'content',
        lSql.raw('embedding <=> ? AS distance', [lSql.vector(queryVec)]),
    ], 'kb_chunk')
        .where([
            { 'kb_id': 7 },
            lSql.raw('embedding <=> ? < ?', [lSql.vector(queryVec), 0.3]),
        ])
        .by(lSql.raw('embedding <=> ?', [lSql.vector(queryVec)]), 'ASC')
        .limit(10);

    assert.strictEqual(sql.getError(), '');
    assert.strictEqual(
        sql.getSql(),
        'SELECT "id", "content", "embedding" <=> $1::vector AS "distance" FROM "kb_chunk"' +
        ' WHERE "kb_id" = $2 AND "embedding" <=> $3::vector < $4' +
        ' ORDER BY "embedding" <=> $5::vector ASC LIMIT 10'
    );
    assert.deepStrictEqual(sql.getData(), [
        '[0.1,-0.25,0.5]',
        7,
        '[0.1,-0.25,0.5]',
        0.3,
        '[0.1,-0.25,0.5]',
    ]);

    assert.deepStrictEqual(lSql.parseVector('[0.1, -0.25, 0.5]'), [0.1, -0.25, 0.5]);
    assert.deepStrictEqual(lSql.parseVector([1, 2]), [1, 2]);
    assert.strictEqual(lSql.parseVector('[]'), null);
    assert.strictEqual(lSql.parseVector('[1, NaN]'), null);
    assert.strictEqual(lSql.parseVector('not-a-vector'), null);

    const invalidEmpty = lSql.get({ 'service': lSql.ESERVICE.PGSQL });
    invalidEmpty.insert('kb_chunk').values({ 'embedding': lSql.vector([]) });
    assert.notStrictEqual(invalidEmpty.getError(), '');
    assert.strictEqual(invalidEmpty.getSql(), '');
    assert.deepStrictEqual(invalidEmpty.getData(), []);

    const invalidNaN = lSql.get({ 'service': lSql.ESERVICE.PGSQL });
    invalidNaN.insert('kb_chunk').values({ 'embedding': lSql.vector([0.1, Number.NaN]) });
    assert.notStrictEqual(invalidNaN.getError(), '');
    assert.strictEqual(invalidNaN.getSql(), '');
});

await nodeTest.test('lSql supports pgvector distance operators and raw ORDER BY arrays', () => {
    for (const op of ['<->', '<=>', '<#>', '<+>']) {
        const sql = lSql.get({ 'service': lSql.ESERVICE.PGSQL });
        sql.select('id', 'kb_chunk').where([
            ['embedding', op, lSql.vector([1, 0])],
        ]);
        assert.strictEqual(sql.getError(), '');
        assert.strictEqual(sql.getSql(), `SELECT "id" FROM "kb_chunk" WHERE "embedding" ${op} $1::vector`);
        assert.deepStrictEqual(sql.getData(), ['[1,0]']);
    }

    const orderSql = lSql.get({ 'service': lSql.ESERVICE.PGSQL });
    orderSql.select('id', 'kb_chunk').by([
        [lSql.raw('embedding <-> ?', [lSql.vector([1, 2])]), 'ASC'],
        ['id', 'DESC'],
    ]);
    assert.strictEqual(orderSql.getError(), '');
    assert.strictEqual(orderSql.getSql(), 'SELECT "id" FROM "kb_chunk" ORDER BY "embedding" <-> $1::vector ASC, "id" DESC');
    assert.deepStrictEqual(orderSql.getData(), ['[1,2]']);
});

await nodeTest.test('Mod with _$vectors auto-serializes writes and auto-parses reads', async () => {
    const db = new FakePgDb([
        { 'id': 11, 'kb_id': 3, 'content': 'doc', 'embedding': '[0.25,0.5,0.75]', 'distance': 0.12 },
    ]);

    const chunk = VectorTestMod.getCreate(db);
    const vec = [0.25, 0.5, 0.75];
    chunk.set({
        'kb_id': 3,
        'content': 'doc',
        'embedding': vec,
    });
    assert.strictEqual(chunk.embedding, vec);
    assert.strictEqual(await chunk.create(), true);
    assert.strictEqual(chunk.embedding, vec);
    assert.match(db.calls[0].sql, /VALUES \(\$1, \$2, \$3::vector\)/);
    assert.strictEqual(db.calls[0].data[2], '[0.25,0.5,0.75]');

    const updatedVec = [0.5, 0.5, 0.5];
    chunk.set('embedding', updatedVec);
    assert.strictEqual(await chunk.save(), true);
    assert.match(db.calls[1].sql, /"embedding" = \$1::vector/);
    assert.strictEqual(db.calls[1].data[0], '[0.5,0.5,0.5]');

    assert.strictEqual(await VectorTestMod.insert(db, ['kb_id', 'content', 'embedding'], [
        [3, 'a', [1, 0, 0]],
        [3, 'b', [0, 1, 0]],
    ]), true);
    assert.match(db.calls[2].sql, /VALUES \(\$1, \$2, \$3::vector\), \(\$4, \$5, \$6::vector\)/);
    assert.strictEqual(db.calls[2].data[2], '[1,0,0]');
    assert.strictEqual(db.calls[2].data[5], '[0,1,0]');

    const rows = await VectorTestMod.select(db, [
        'id',
        'kb_id',
        'content',
        'embedding',
        VectorTestMod.raw('embedding <=> ? AS distance', [VectorTestMod.vector([0.2, 0.4, 0.6])]),
    ])
        .where({ 'kb_id': 3 })
        .by(VectorTestMod.raw('embedding <=> ?', [VectorTestMod.vector([0.2, 0.4, 0.6])]), 'ASC')
        .limit(5)
        .allArray();

    assert.ok(Array.isArray(rows));
    assert.deepStrictEqual(rows[0].embedding, [0.25, 0.5, 0.75]);
    assert.strictEqual(rows[0].distance, 0.12);
    assert.strictEqual(
        db.calls[3].sql,
        'SELECT "id", "kb_id", "content", "embedding", "embedding" <=> $1::vector AS "distance" FROM "kb_chunk"' +
        ' WHERE "kb_id" = $2 ORDER BY "embedding" <=> $3::vector ASC LIMIT 5'
    );

    const modelRows = await VectorTestMod.where(db, { 'kb_id': 3 }).all();
    assert.ok(modelRows !== false);
    assert.deepStrictEqual(modelRows.item(0).embedding, [0.25, 0.5, 0.75]);

    const one = await VectorTestMod.one(db, { 'id': 11, 'kb_id': 3 });
    assert.ok(one && one !== false);
    assert.deepStrictEqual(one.embedding, [0.25, 0.5, 0.75]);

    assert.strictEqual(await one.refresh(), true);
    assert.deepStrictEqual(one.embedding, [0.25, 0.5, 0.75]);
});

await nodeTest.test('Plain Mod without _$vectors works with explicit Mod.vector()', async () => {
    const db = new FakePgDb();
    const item = PlainTestMod.getCreate(db);
    const vec = [0.1, 0.9];
    item.set('embedding', PlainTestMod.vector(vec));
    assert.strictEqual(item.embedding, vec);
    assert.strictEqual(await item.create(), true);
    assert.match(db.calls[0].sql, /VALUES \(\$1::vector\)/);
    assert.strictEqual(db.calls[0].data[0], '[0.1,0.9]');
});

await nodeTest.test('lSql.near and Mod.near build structured pgvector queries without raw SQL', async () => {
    const vec = [0.1, -0.25, 0.5];
    const sql = lSql.get({ 'service': lSql.ESERVICE.PGSQL });
    sql.select(['id', 'content'], 'kb_chunk')
        .where({ 'kb_id': 7 })
        .near('embedding', vec, {
            'metric': lSql.EVECTOR.COSINE,
            'maxDistance': 0.3,
            'as': 'distance',
        })
        .limit(10);

    assert.strictEqual(sql.getError(), '');
    assert.strictEqual(
        sql.getSql(),
        'SELECT "id", "content", "embedding" <=> $2::vector AS "distance" FROM "kb_chunk"' +
        ' WHERE ("kb_id" = $1) AND "embedding" <=> $2::vector < $3' +
        ' ORDER BY "embedding" <=> $2::vector ASC LIMIT 10'
    );
    assert.deepStrictEqual(sql.getData(), [7, '[0.1,-0.25,0.5]', 0.3]);
    assert.strictEqual(
        sql.format(),
        'SELECT "id", "content", "embedding" <=> \'[0.1,-0.25,0.5]\'::vector AS "distance" FROM "kb_chunk"' +
        ' WHERE ("kb_id" = 7) AND "embedding" <=> \'[0.1,-0.25,0.5]\'::vector < 0.3' +
        ' ORDER BY "embedding" <=> \'[0.1,-0.25,0.5]\'::vector ASC LIMIT 10'
    );

    const db = new FakePgDb([
        { 'id': 11, 'kb_id': 7, 'content': 'doc', 'embedding': '[0.25,0.5,0.75]', 'distance': 0.08 },
    ]);
    const rows = await VectorTestMod.select(db, ['id', 'kb_id', 'content', 'embedding'])
        .where({ 'kb_id': 7 })
        .near(vec, { 'maxDistance': 0.3 })
        .limit(5)
        .allArray();

    assert.ok(Array.isArray(rows));
    assert.deepStrictEqual(rows[0].embedding, [0.25, 0.5, 0.75]);
    assert.strictEqual(rows[0].distance, 0.08);
    assert.strictEqual(
        db.calls[0].sql,
        'SELECT "id", "kb_id", "content", "embedding", "embedding" <=> $2::vector AS "distance" FROM "kb_chunk"' +
        ' WHERE ("kb_id" = $1) AND "embedding" <=> $2::vector < $3' +
        ' ORDER BY "embedding" <=> $2::vector ASC LIMIT 5'
    );
    assert.deepStrictEqual(db.calls[0].data, [7, '[0.1,-0.25,0.5]', 0.3]);

    // --- 校验不同 metric、as: false 及失败关闭 ---
    const l2Sql = lSql.get({ 'service': lSql.ESERVICE.PGSQL });
    l2Sql.select('id', 'kb_chunk').near('embedding', [1, 2], { 'metric': 'l2', 'as': false }).limit(3);
    assert.strictEqual(l2Sql.getError(), '');
    assert.strictEqual(l2Sql.getSql(), 'SELECT "id" FROM "kb_chunk" ORDER BY "embedding" <-> $1::vector ASC LIMIT 3');

    const badMysql = lSql.get({ 'service': lSql.ESERVICE.MYSQL });
    badMysql.select('id', 'kb_chunk').near('embedding', [1, 2]);
    assert.notStrictEqual(badMysql.getError(), '');
    assert.strictEqual(badMysql.getSql(), '');

    const badMetric = lSql.get({ 'service': lSql.ESERVICE.PGSQL });
    badMetric.select('id', 'kb_chunk').near('embedding', [1, 2], { 'metric': 'bad' });
    assert.notStrictEqual(badMetric.getError(), '');

    const badPlain = PlainTestMod.select(db, ['id']).near([1, 2]);
    assert.strictEqual(await badPlain.allArray(), false);
});
