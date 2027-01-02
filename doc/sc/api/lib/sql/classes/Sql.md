[**Documents for @maiyunnet/kebab**](../../../index.md)

***

[Documents for @maiyunnet/kebab](../../../index.md) / [lib/sql](../index.md) / Sql

# Class: Sql

Defined in: [lib/sql.ts:227](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L227)

## Constructors

### Constructor

> **new Sql**(`opt`): `Sql`

Defined in: [lib/sql.ts:263](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L263)

#### Parameters

##### opt

###### alias?

`string`[]

###### ctr?

[`Ctr`](../../../sys/ctr/classes/Ctr.md)

###### data?

[`DbValue`](../../../index/type-aliases/DbValue.md)[]

###### pre?

`string`

表前缀/Schema 名：MySQL 中作为表前缀（如 prefix_），PostgreSQL 中作为 Schema 名

###### service

[`ESERVICE`](../enumerations/ESERVICE.md)

###### sql?

`string`[]

#### Returns

`Sql`

## Methods

### append()

> **append**(`sql`): `this`

Defined in: [lib/sql.ts:1643](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L1643)

在 sql 最后追加字符串

#### Parameters

##### sql

`string`

#### Returns

`this`

***

### by()

> **by**(`c`, `d?`): `this`

Defined in: [lib/sql.ts:1144](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L1144)

ORDER BY

#### Parameters

##### c

`string` \| [`IRawValue`](../interfaces/IRawValue.md) \| (`string` \| [`IRawValue`](../interfaces/IRawValue.md) \| (`string` \| [`IRawValue`](../interfaces/IRawValue.md))[])[]

字段字符串、raw() 表达式或排序项数组

##### d?

`"ASC"` \| `"DESC"` = `'DESC'`

排序规则

#### Returns

`this`

***

### copy()

> **copy**(`f?`, `opt?`): `Sql`

Defined in: [lib/sql.ts:1429](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L1429)

创建一个本对象的一个新的 sql 对象拷贝

#### Parameters

##### f?

`string` \| `string`[]

可为空，可设置新对象的 table 名变化

##### opt?

###### andWhere?

`any`

在现有 WHERE 基础上 AND 追加条件，保留原有租户/权限筛选

###### limit?

`false`

false 时移除本查询的 LIMIT/OFFSET，不修改子查询

###### order?

`false`

false 时移除本查询的排序，不修改子查询

###### where?

`any`

替换原有 WHERE 条件

#### Returns

`Sql`

***

### crossJoin()

> **crossJoin**(`f`, `s?`, `suf?`, `pre?`): `this`

Defined in: [lib/sql.ts:787](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L787)

cross join 方法

#### Parameters

##### f

`string`

表名

##### s?

`any` = `[]`

ON 信息

##### suf?

`string` = `''`

表后缀

##### pre?

`string` = `''`

MySQL 时为表前缀，PostgreSQL 时为 Schema 名，仅在 join 非默认前缀时填写

#### Returns

`this`

***

### delete()

> **delete**(`f`): `this`

Defined in: [lib/sql.ts:652](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L652)

'xx'

#### Parameters

##### f

`string`

表名

#### Returns

`this`

***

### field()

> **field**(`str`, `pre?`, `suf?`): `string`

Defined in: [lib/sql.ts:1717](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L1717)

对字段进行包裹

#### Parameters

##### str

`string` \| `number`

字段名或受限聚合/算术表达式（原始 SQL 表达式请使用 raw()）

##### pre?

`string` = `''`

MySQL 时为表前缀，PostgreSQL 时为 Schema 名，仅请在 field 表名时倒入前缀/Schema

##### suf?

`string` = `''`

表后缀，仅请在 field 表名时倒入后缀，前面加 # 代表要强制 AS，可能是分表查询时用

#### Returns

`string`

***

### format()

> **format**(`sql?`, `data?`): `string`

Defined in: [lib/sql.ts:1633](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L1633)

获取带 data 的 sql 语句

#### Parameters

##### sql?

`string`

##### data?

[`DbValue`](../../../index/type-aliases/DbValue.md)[]

#### Returns

`string`

***

### fullJoin()

> **fullJoin**(`f`, `s?`, `suf?`, `pre?`): `this`

Defined in: [lib/sql.ts:776](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L776)

full join 方法

#### Parameters

##### f

`string`

表名

##### s?

`any` = `[]`

ON 信息

##### suf?

`string` = `''`

表后缀

##### pre?

`string` = `''`

MySQL 时为表前缀，PostgreSQL 时为 Schema 名，仅在 join 非默认前缀时填写

#### Returns

`this`

***

### getData()

> **getData**(): [`DbValue`](../../../index/type-aliases/DbValue.md)[]

Defined in: [lib/sql.ts:1614](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L1614)

获取全部 data；存在构建错误时返回空数组

#### Returns

[`DbValue`](../../../index/type-aliases/DbValue.md)[]

***

### getError()

> **getError**(): `string`

Defined in: [lib/sql.ts:296](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L296)

获取当前构建错误，正常时为空字符串

#### Returns

`string`

***

### getPre()

> **getPre**(): `string`

Defined in: [lib/sql.ts:1624](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L1624)

获取定义的 pre

#### Returns

`string`

***

### getSql()

> **getSql**(): `string`

Defined in: [lib/sql.ts:1591](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L1591)

获取 sql 语句；存在构建错误时返回空字符串

#### Returns

`string`

***

### group()

> **group**(`c`): `this`

Defined in: [lib/sql.ts:1359](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L1359)

GROUP BY

#### Parameters

##### c

`string` \| `string`[]

字段字符串或数组

#### Returns

`this`

***

### having()

> **having**(`s?`): `this`

Defined in: [lib/sql.ts:794](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L794)

having 后置筛选器，用法类似 where

#### Parameters

##### s?

`any` = `''`

#### Returns

`this`

***

### hint()

> **hint**(`h`): `this`

Defined in: [lib/sql.ts:331](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L331)

设置 MySQL 优化器 Hint
会以 Optimizer Hint 注释语法注入到 SELECT 关键字后
传入 hint 内容即可，无需包裹注释符号

#### Parameters

##### h

`string`

Hint 内容

#### Returns

`this`

#### Example

```ts
// --- 强制走指定索引（最常用）
INDEX(`supply_date_0_0` `idx_supply_date_query`)

// --- 指定某表不用某索引
NO_INDEX(`supply_date_0_0` `idx_old`)

// --- 指定 JOIN 顺序和索引
JOIN_ORDER(`a` `b`) INDEX(`a` `idx_a`) INDEX(`b` `idx_b`)

// --- 指定 JOIN 中某表使用的索引
JOIN_INDEX(`supply_date_0_0` `idx_supply_date_query`)

// --- 多表多索引组合
INDEX(`t1` `idx_a`) JOIN_INDEX(`t2` `idx_b`)

// --- 官方文档: https://dev.mysql.com/doc/refman/8.0/en/optimizer-hints.html
```

***

### innerJoin()

> **innerJoin**(`f`, `s?`, `suf?`, `pre?`): `this`

Defined in: [lib/sql.ts:765](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L765)

inner join 方法

#### Parameters

##### f

`string`

表名

##### s?

`any` = `[]`

ON 信息

##### suf?

`string` = `''`

表后缀

##### pre?

`string` = `''`

MySQL 时为表前缀，PostgreSQL 时为 Schema 名，仅在 join 非默认前缀时填写

#### Returns

`this`

***

### insert()

> **insert**(`table`, `ignore?`): `this`

Defined in: [lib/sql.ts:350](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L350)

插入数据前导

#### Parameters

##### table

`string`

表名

##### ignore?

`boolean` = `false`

是否忽略错误（MySQL: INSERT IGNORE, PGSQL: ON CONFLICT DO NOTHING）

#### Returns

`this`

***

### join()

> **join**(`f`, `s?`, `type?`, `suf?`, `pre?`): `this`

Defined in: [lib/sql.ts:708](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L708)

join 方法

#### Parameters

##### f

`string`

表名

##### s?

`any` = `[]`

ON 信息

##### type?

`string` = `'INNER'`

类型

##### suf?

`string` = `''`

表后缀

##### pre?

`string` = `''`

MySQL 时为表前缀，PostgreSQL 时为 Schema 名，仅在 join 非默认前缀时填写

#### Returns

`this`

***

### leftJoin()

> **leftJoin**(`f`, `s?`, `suf?`, `pre?`): `this`

Defined in: [lib/sql.ts:743](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L743)

left join 方法

#### Parameters

##### f

`string`

表名

##### s?

`any` = `[]`

ON 信息

##### suf?

`string` = `''`

表后缀

##### pre?

`string` = `''`

MySQL 时为表前缀，PostgreSQL 时为 Schema 名，仅在 join 非默认前缀时填写

#### Returns

`this`

***

### limit()

> **limit**(`a`, `b?`): `this`

Defined in: [lib/sql.ts:1399](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L1399)

LIMIT（limit、offset, limit）

#### Parameters

##### a

`number`

起始（offset）或仅传单参时的长度（limit）

##### b?

`number` = `0`

长度（limit）

#### Returns

`this`

***

### lock()

> **lock**(): `this`

Defined in: [lib/sql.ts:1420](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L1420)

追加消极锁，通常不建议使用

#### Returns

`this`

***

### near()

> **near**(`field`, `vec`, `opt?`): `this`

Defined in: [lib/sql.ts:1280](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L1280)

结构化 pgvector 向量相似度检索：自动追加距离列、可选距离阈值筛选及 ORDER BY 排序
仅支持 PGSQL，且多个子句复用同一个 $N::vector 占位符，避免重复传输大向量

#### Parameters

##### field

`string`

向量列名（支持表别名，如 c.embedding）

##### vec

`number`[]

查询向量（非空有限数值数组）

##### opt?

[`IVectorNearOptions`](../interfaces/IVectorNearOptions.md) = `{}`

检索选项（metric 默认 COSINE，as 默认 'distance'，order 默认 true）

#### Returns

`this`

当前 SQL 对象；参数非法时记录构建错误并失败关闭

***

### rightJoin()

> **rightJoin**(`f`, `s?`, `suf?`, `pre?`): `this`

Defined in: [lib/sql.ts:754](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L754)

right join 方法

#### Parameters

##### f

`string`

表名

##### s?

`any` = `[]`

ON 信息

##### suf?

`string` = `''`

表后缀

##### pre?

`string` = `''`

MySQL 时为表前缀，PostgreSQL 时为 Schema 名，仅在 join 非默认前缀时填写

#### Returns

`this`

***

### seek()

> **seek**(`c`, `values?`, `d?`): `this`

Defined in: [lib/sql.ts:1222](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L1222)

按非空、同向排序字段定位游标并设置排序；字段组合须唯一且有匹配索引
使用行比较，让 PostgreSQL 可以从复合索引边界开始扫描

#### Parameters

##### c

`string` \| `string`[]

排序字段，支持表别名；不支持表达式、GROUP BY 或 UNION

##### values?

[`TCursorValue`](../type-aliases/TCursorValue.md)[]

上一页末行的字段值，省略时读取首批

##### d?

`"ASC"` \| `"DESC"` = `'DESC'`

扫描方向；读取前一批时反转方向并在取回后反转列表

#### Returns

`this`

当前 SQL 对象；参数非法时记录构建错误并失败关闭

***

### select()

> **select**(`c`, `f`): `this`

Defined in: [lib/sql.ts:528](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L528)

'*', 'xx'

#### Parameters

##### c

`string` \| (`string` \| [`IRawValue`](../interfaces/IRawValue.md))[]

字段字符串或字段数组

##### f

`string` \| `string`[]

表，允许多张表

#### Returns

`this`

***

### setError()

> **setError**(`msg`): `void`

Defined in: [lib/sql.ts:304](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L304)

由模型层记录构建错误（保持首个错误不被覆盖）

#### Parameters

##### msg

`string`

错误描述

#### Returns

`void`

***

### union()

> **union**(`lsql`, `type?`): `this`

Defined in: [lib/sql.ts:665](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L665)

联查另一个 sql 对象

#### Parameters

##### lsql

`Sql`

sql 对象

##### type?

`string` = `''`

类型

#### Returns

`this`

***

### unionAll()

> **unionAll**(`lsql`): `this`

Defined in: [lib/sql.ts:696](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L696)

所有联查另一个 sql 对象

#### Parameters

##### lsql

`Sql`

sql 对象

#### Returns

`this`

***

### update()

> **update**(`f`, `s`): `this`

Defined in: [lib/sql.ts:574](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L574)

UPDATE SQL 方法

#### Parameters

##### f

`string`

表名

##### s

`any`

设定 update 的值

#### Returns

`this`

***

### updateByValues()

> **updateByValues**(`table`, `key`, `cols`, `rows`): `this`

Defined in: [lib/sql.ts:469](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L469)

批量 UPDATE，以子查询作为数据源，纯更新语义（不会插入新行）
MySQL: UPDATE t INNER JOIN (SELECT col AS alias ... UNION ALL SELECT ...) AS tmp ON t.key=tmp.key SET t.c=tmp.c
PostgreSQL: UPDATE t SET c=tmp.c FROM (VALUES (typed nulls), ($1,...)) AS tmp(cols) WHERE t.key=tmp.key

#### Parameters

##### table

`string`

表名

##### key

`string`

用于定位待更新记录的字段名，通常为主键或唯一键，至少必须建立索引；
        该参数是字段名而不是索引名，仅参与 ON / WHERE 匹配，不会被更新

##### cols

`string`[]

要更新的列名数组（不含 key）

##### rows

`any`[][]

数据行数组，每行顺序为 [keyVal, col1Val, col2Val, ...]（与 [key, ...cols] 对应）

#### Returns

`this`

***

### upsert()

> **upsert**(`data`, `conflict?`): `this`

Defined in: [lib/sql.ts:430](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L430)

如果存在则更新不存在则插入（UPSERT）

#### Parameters

##### data

`any`

更新的数据

##### conflict?

`string` \| `string`[]

冲突字段，PostgreSQL 用于指定 ON CONFLICT 字段；MySQL 时忽略，因为会对所有唯一键冲突执行更新

#### Returns

`this`

***

### values()

> **values**(`cs`, `vs?`): `this`

Defined in: [lib/sql.ts:370](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L370)

实际插入数据的数据

#### Parameters

##### cs

`string`[] \| `Record`\<`string`, [`DbValue`](../../../index/type-aliases/DbValue.md)\>

[] 数据列或字段列

##### vs?

[`DbValue`](../../../index/type-aliases/DbValue.md)[] \| [`DbValue`](../../../index/type-aliases/DbValue.md)[][] = `[]`

[] | [][] 数据

#### Returns

`this`

***

### where()

> **where**(`s`): `this`

Defined in: [lib/sql.ts:830](https://github.com/maiyunnet/kebab/blob/master/lib/sql.ts#L830)

筛选器
等值条件：'city': 'bj'；字符串、数字、布尔值、bigint、Date 和 Buffer 均作为单个参数
null 生成 IS NULL。数组和 Set 生成 IN 条件
对象条件使用显式操作符：{ 'price': op('<', 0) }，与 [['price', '<', 0]] 等效
集合条件：{ 'type': op('not in', ['1', '2']) } 或 { 'type': new Set(['1', '2']) }
IN 和 NOT IN 均接受数组和 Set。空集合的 IN 不匹配任何行，NOT IN 匹配所有行。
逻辑分组：'$or': [{'city': 'bj'}, {'city': 'sh'}, [['age', '>', '10']]]
字段比较：'city_in': column('city_out')
原始条件：['JSON_CONTAINS(`uid`, ?)', ['hello']]
JSON 条件：['info', 'json', {'a': 1}]

#### Parameters

##### s

`any`

筛选数据

#### Returns

`this`
