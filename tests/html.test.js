// js/html.js：拼 HTML 的小工具
const test = require('node:test');
const assert = require('node:assert/strict');
const { html, raw } = require('../js/html.js');

test('${} 里的内容会转义', () => {
  assert.equal(String(html`<b>${'<i>A&B</i>'}</b>`), '<b>&lt;i&gt;A&amp;B&lt;/i&gt;</b>');
  assert.equal(String(html`<input value="${'say "hi"'}">`), '<input value="say &quot;hi&quot;">');
});
test('raw() 和嵌套的 html`` 不会再转义', () => {
  assert.equal(String(html`<p>${raw('<b>x</b>')}</p>`), '<p><b>x</b></p>');
  assert.equal(String(html`<ul>${['a', '<b>'].map(x => html`<li>${x}</li>`)}</ul>`), '<ul><li>a</li><li>&lt;b&gt;</li></ul>');
});
test('null、undefined、false 不输出；数字照常（所以条件要写成 !!数量 && ...）', () => {
  assert.equal(String(html`[${null}${undefined}${false}${0}${3}]`), '[03]');
  assert.equal(String(html`[${!!0 && 'x'}]`), '[]');
});
test('结果可以直接和字符串拼', () => {
  assert.equal('<div>' + html`<b>${1}</b>` + '</div>', '<div><b>1</b></div>');
});
