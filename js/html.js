/* 抽卡银行 · html.js：拼 HTML 的小工具（最先加载，不依赖页面，可以在 Node 里测试）
   用法：html`<b>${名字}</b>` —— ${} 里的内容会自动转义（防止名字里的 < > & 弄坏页面）。
   已经是 HTML 的内容（另一个 html`...` 的结果、含标签的 tt('<p>…</p>')）用 raw(...) 包起来就不会再转义。
   数组会直接拼起来（每一项照同样的规则处理）；null / undefined / false 什么都不输出。
   注意：${数量 && ...} 在数量是 0 时会显示「0」，要写成 ${!!数量 && ...} 或 ${数量 ? ... : ''}。
   以前的代码是用 '...' + esc(x) + '...' 拼的，新代码用 html``，旧代码改到哪里顺手换。 */
class SafeHtml {
  constructor(s) {
    this.s = s;
  }
  toString() {
    return this.s;
  }
}
const raw = s => (s instanceof SafeHtml ? s : new SafeHtml(String(s == null ? '' : s)));
const htmlPart = v =>
  v == null || v === false
    ? ''
    : v instanceof SafeHtml
      ? v.s
      : Array.isArray(v)
        ? v.map(htmlPart).join('')
        : String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function html(strings, ...vals) {
  let out = strings[0];
  vals.forEach((v, i) => (out += htmlPart(v) + strings[i + 1]));
  return new SafeHtml(out);
}
if (typeof module !== 'undefined' && module.exports) module.exports = { html, raw, SafeHtml };
