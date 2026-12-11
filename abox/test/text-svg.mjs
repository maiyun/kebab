import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitizeSvg } from '../../lib/text.js';

test('保留合法 SVG 与内部 #id 引用', () => {
    const svg = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g1"></linearGradient></defs><path d="M2 2h20" fill="url(#g1)" /><use href="#g1" /></svg>';
    const out = sanitizeSvg(svg);
    assert.ok(out);
    assert.ok(out.includes('url(#g1)'));
    assert.ok(out.includes('href="#g1"'));
});

test('剥离 script、事件属性、外链、DOCTYPE 与嵌套绕过', () => {
    const dirty = '<!DOCTYPE svg [<!ENTITY xxe "bad">]><svg onload="alert(1)" onclick=\'x()\'><script>alert(1)</script><scr<script>ipt>alert(2)</scr</script>ipt><foreignObject><div>hi</div></foreignObject><image href="https://evil.test/x.png" /><rect style="background:url(https://evil.test/a.png)" width="10" height="10" /></svg>';
    const out = sanitizeSvg(dirty);
    assert.ok(out);
    assert.ok(!/script/i.test(out));
    assert.ok(!/onload|onclick/i.test(out));
    assert.ok(!/foreignObject/i.test(out));
    assert.ok(!/evil\.test/i.test(out));
    assert.ok(!/DOCTYPE/i.test(out));
    assert.ok(out.includes('<rect'));
});

test('拒绝非 SVG 输入与残留伪协议', () => {
    assert.equal(sanitizeSvg('<html><body>hi</body></html>'), null);
    assert.equal(sanitizeSvg(''), null);
    assert.equal(sanitizeSvg('<svg><a xlink:href="javascript:alert(1)">x</a></svg>')?.includes('javascript:'), false);
    assert.equal(sanitizeSvg('<svg>javascript:alert(1)</svg>'), null);
});
