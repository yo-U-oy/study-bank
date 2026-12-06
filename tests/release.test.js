// 发布前检查：node --test tests/
// 版本号两处一致、CHANGELOG 写了这一版、离线缓存列表里的文件都在、英文词典没有用不到的词条
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

test('app.js 和 sw.js 的版本号一样（不一样的话主屏幕上的 App 不会更新）', () => {
  const a = read('app.js').match(/APP_VERSION = '([^']+)'/)[1];
  const s = read('sw.js').match(/const VERSION = '([^']+)'/)[1];
  assert.equal(a, s);
});

test('CHANGELOG 最上面写的是这一版', () => {
  const a = read('app.js').match(/APP_VERSION = '([^']+)'/)[1];
  const first = read('CHANGELOG.md').match(/^## (\S+)/m)[1];
  assert.equal(first, a);
});

test('离线缓存列表里的文件都存在', () => {
  const list = read('sw.js')
    .match(/const SHELL = \[([\s\S]*?)\]/)[1]
    .match(/'([^']+)'/g)
    .map(x => x.slice(1, -1));
  for (const f of list) if (f !== './') assert.ok(fs.existsSync(path.join(root, f)), f + ' 不存在');
  for (const f of ['index.html', 'app.js', 'logic.js', 'i18n.js', 'i18n-en.js'])
    assert.ok(list.includes('./' + f), f + ' 没有放进离线缓存');
});

test('英文词典：每一条都还在用', () => {
  global.window = {};
  eval(read('i18n-en.js'));
  const src = ['app.js', 'logic.js', 'index.html', 'i18n.js'].map(read).join('\n');
  const dead = Object.keys(window.I18N_EN).filter(k => !src.includes(k) && !src.includes(k.trim()));
  assert.deepEqual(dead, []);
});
