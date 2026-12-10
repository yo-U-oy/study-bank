// 发布前检查：node --test tests/
// 版本号两处一致、CHANGELOG 写了这一版、离线缓存列表里的文件都在、英文词典没有用不到的词条
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
// index.html 里按顺序加载的 app 文件（js/ 文件夹）
const APP_FILES = [...read('index.html').matchAll(/<script src="(js\/[^"]+)"><\/script>/g)].map(m => m[1]);
const appSrc = () => APP_FILES.map(read).join('\n');

test('js/base.js 和 sw.js 的版本号一样（不一样的话主屏幕上的 App 不会更新）', () => {
  const a = read('js/base.js').match(/APP_VERSION = '([^']+)'/)[1];
  const s = read('sw.js').match(/const VERSION = '([^']+)'/)[1];
  assert.equal(a, s);
});

test('CHANGELOG 最上面写的是这一版', () => {
  const a = read('js/base.js').match(/APP_VERSION = '([^']+)'/)[1];
  const first = read('CHANGELOG.md').match(/^## (\S+)/m)[1];
  assert.equal(first, a);
});

test('离线缓存列表里的文件都存在', () => {
  const list = read('sw.js')
    .match(/const SHELL = \[([\s\S]*?)\]/)[1]
    .match(/'([^']+)'/g)
    .map(x => x.slice(1, -1));
  for (const f of list) if (f !== './') assert.ok(fs.existsSync(path.join(root, f)), f + ' 不存在');
  for (const f of ['index.html', 'logic.js', 'attendance.js', 'i18n.js', 'i18n-en.js', ...APP_FILES])
    assert.ok(list.includes('./' + f), f + ' 没有放进离线缓存');
});

test('英文词典：每一条都还在用', () => {
  global.window = {};
  eval(read('i18n-en.js'));
  const src = appSrc() + ['logic.js', 'attendance.js', 'index.html', 'i18n.js'].map(read).join('\n');
  const dead = Object.keys(window.I18N_EN).filter(k => !src.includes(k) && !src.includes(k.trim()));
  assert.deepEqual(dead, []);
});

test('app 的各个文件：顶层名字不重复（共用一个全局作用域，重复会让页面打不开）', () => {
  const seen = {};
  for (const f of APP_FILES)
    for (const m of read(f).matchAll(/^(?:async )?(?:function\s+([\w$]+)|(?:const|let|var)\s+([\w$]+))/gm)) {
      const n = m[1] || m[2];
      assert.ok(!seen[n], n + ' 在 ' + seen[n] + ' 和 ' + f + ' 里都有');
      seen[n] = f;
    }
});

test('英文词典：同一个中文没有写两次（写两次时后面的会悄悄盖掉前面的）', () => {
  const keys = [...read('i18n-en.js').matchAll(/('(?:[^'\\\n]|\\.)*')\s*:\s*['"]/g)].map(m => m[1]);
  const dup = keys.filter((k, i) => keys.indexOf(k) !== i);
  assert.deepEqual(dup, []);
});
