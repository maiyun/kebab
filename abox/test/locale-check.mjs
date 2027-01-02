import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { checkKebabLocale, extractKebabLocaleKeys } from '../../sys/cmd/locale.js';

test('extractKebabLocaleKeys 支持 .ts/.tsx/.ejs 直接调用与三元表达式并忽略注释', () => {
    const tsx = `
        // l('ignored_comment')
        /* _l('ignored_block') */
        export default function Page(props) {
            const a = l('hello');
            const b = props._l(ok ? 'save_ok' : 'save_fail');
            const c = this._l("nested.key");
            return <div>{a}{b}{c}</div>;
        }
    `;
    const keys = extractKebabLocaleKeys(tsx, '.tsx').sort();
    assert.deepEqual(keys, ['hello', 'nested.key', 'save_fail', 'save_ok']);

    const ejs = `
        <script>l('client_only_outside_ejs')</script>
        <%= l('ejs_title') %>
        <% /* l('ejs_comment') */ const x = _l(flag ? 'ejs_a' : 'ejs_b'); %>
    `;
    assert.deepEqual(extractKebabLocaleKeys(ejs, '.ejs').sort(), ['ejs_a', 'ejs_b', 'ejs_title']);
});

test('checkKebabLocale 同时检出少了、多了、多语种不一致、占位符不匹配并跳过 ClickGo stc/app', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'kebab-locale-'));
    try {
        await fs.mkdir(path.join(tmp, 'data/locale'), { 'recursive': true });
        await fs.mkdir(path.join(tmp, 'ctr'), { 'recursive': true });
        await fs.mkdir(path.join(tmp, 'stc/view'), { 'recursive': true });
        await fs.mkdir(path.join(tmp, 'stc/app'), { 'recursive': true });

        await fs.writeFile(path.join(tmp, 'data/locale/sc.default.json'), JSON.stringify({
            'used_ts': '已使用 ?',
            'used_ssr': '首页标题',
            'unused_key': '冗余文案',
        }));
        await fs.writeFile(path.join(tmp, 'data/locale/en.default.json'), JSON.stringify({
            'used_ts': 'Used without placeholder',
            'extra_in_en': 'Extra',
        }));

        await fs.writeFile(path.join(tmp, 'ctr/main.ts'), `
            export default class {
                run() { return this._l('used_ts') + this._l('missing_from_locale'); }
            }
        `);
        await fs.writeFile(path.join(tmp, 'stc/view/index.page.tsx'), `
            export default function Index() { return <h1>{l('used_ssr')}</h1>; }
        `);
        // ClickGo 前端目录应被自动跳过，不误报为 Kebab 缺失
        await fs.writeFile(path.join(tmp, 'stc/app/config.json'), JSON.stringify({ 'id': 'com.test.app' }));
        await fs.writeFile(path.join(tmp, 'stc/app/app.ts'), `const x = l('clickgo_only_key');`);

        const report = await checkKebabLocale(path.join(tmp, 'data/locale/sc'), tmp);
        assert.equal(report.ok, false);
        assert.equal(report.baseLang, 'sc');
        assert.equal(report.scannedFiles, 2);
        assert.deepEqual(report.less, ['missing_from_locale']);
        assert.deepEqual(report.more, ['unused_key']);
        assert.equal(report.inconsistent.length, 1);
        assert.equal(report.inconsistent[0].file, 'en.default.json');
        assert.deepEqual(report.inconsistent[0].missingKeys, ['unused_key', 'used_ssr']);
        assert.deepEqual(report.inconsistent[0].extraKeys, ['extra_in_en']);
        assert.deepEqual(report.inconsistent[0].placeholderMismatches, [
            { 'key': 'used_ts', 'expected': 1, 'actual': 0 },
        ]);
    }
    finally {
        await fs.rm(tmp, { 'recursive': true, 'force': true });
    }
});
