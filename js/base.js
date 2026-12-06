/* 抽卡银行 · base.js：基础：常量、全局状态、格式化、保存
   app 的各个文件按 index.html 里的顺序加载，共用同一个全局作用域（见 AGENTS.md「代码结构」）。 */
const APP_VERSION = '2.0.0-beta44'; // 每次发布都要改这里，并同步 sw.js 里的 VERSION
const APP_DATE = '2026-12-07';
const L = window.Logic;
const $ = s => document.querySelector(s);
const main = $('#main'),
  side = $('#side'),
  tabs = $('#tabs'),
  layer = $('#layer'),
  toasts = $('#toasts');
// iPad 等大屏：宽度 >= 700px 且高度 >= 600px（手机横过来高度很小，不算）。这时多显示一块常驻面板 #side
const bigMQ = window.matchMedia ? window.matchMedia('(min-width:700px) and (min-height:600px)') : { matches: false };
const esc = s =>
  String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const clone = o => JSON.parse(JSON.stringify(o));
const pad = n => String(n).padStart(2, '0');
// 专注计时超过 5 小时先问一下（可能忘了停），之后每多 1 小时再问；撤回最多记 1 + HIST_MAX 步
const NOTE_MAX = 60; // 流水备注最多多少字（改这里时，手动扣除弹窗里的 maxlength 也要改）
const LONG_SEC = 5 * 3600,
  LONG_STEP = 3600,
  HIST_MAX = 8;
// 导出、同步时不带撤回用的快照（快照只在这台设备上有用，而且很占地方）
const plainState = st => {
  const o = Object.assign({}, st);
  delete o.undo;
  delete o.hist;
  delete o.timerBase;
  return o;
};

let S = null,
  phase = 'loading';
let view = 'today',
  overlayOpen = false,
  modal = null;
let backTo = 'settings';
const logView = () => view === 'ledger' || view === 'stats' || (view === 'draw' && !(lastDraw && lastDraw.rolling));
let stat = { mode: 'week', off: 0, moff: 0, tip: '', tm: 'play', td: 30, ttip: '' };
let remind = { a: false, b: false, over: 0 },
  AC = null;
let todayPage = 'routine',
  pageAnim = '',
  spFilter = 'long',
  spOpen = new Set();
const PAGES = ['routine', 'special'];
try {
  spFilter = localStorage.getItem('bank-sp-filter') || 'long';
  if (spFilter === 'all') spFilter = 'long';
  spOpen = new Set(JSON.parse(localStorage.getItem('bank-sp-open') || '[]'));
} catch (e) {}
try {
  const p0 = localStorage.getItem('bank-today-page');
  if (PAGES.indexOf(p0) >= 0) todayPage = p0;
} catch (e) {}
function setTodayPage(p) {
  if (p === todayPage) return;
  pageAnim = PAGES.indexOf(p) > PAGES.indexOf(todayPage) ? 'from-right' : 'from-left';
  todayPage = p;
  try {
    localStorage.setItem('bank-today-page', p);
  } catch (e) {}
  renderMain();
}
// 在任务区左右滑动切换两页（横向移动明显大于纵向时才算滑动，不影响上下滚动）
let swipe0 = null;
document.addEventListener(
  'touchstart',
  e => {
    const p = e.target.closest && e.target.closest('#pager');
    swipe0 = p && e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  },
  { passive: true }
);
document.addEventListener(
  'touchend',
  e => {
    if (!swipe0 || view !== 'today') return;
    const t0 = swipe0;
    swipe0 = null;
    const c = e.changedTouches[0],
      dx = c.clientX - t0.x,
      dy = c.clientY - t0.y;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5)
      setTodayPage(PAGES[Math.max(0, Math.min(1, PAGES.indexOf(todayPage) + (dx < 0 ? 1 : -1)))]);
  },
  { passive: true }
);
let collapsed = {},
  lastDraw = null,
  ledgerKeys = null,
  lastCheckMin = -1,
  lastMin = -1;
const logCache = {};
let logChain = Promise.resolve();

let DEVICE = 'd' + Math.random().toString(36).slice(2, 10);
try {
  DEVICE = localStorage.getItem('bank-device') || DEVICE;
  localStorage.setItem('bank-device', DEVICE);
} catch (e) {}

/* ---------- 主题 ---------- */
const RAR = { S: '传说', A: '史诗', B: '稀有', C: '罕见', D: '普通' };
const rName = k => (RAR[k] ? tt(RAR[k]) : k);
const pageHead = t => '<div class="pagehead"><span class="gem"></span><h1>' + t + '</h1><span class="gem"></span></div>';
// 骰面点数只是表现：传说 20，史诗 19，稀有 15–18，罕见 9–14，普通 1–8
const dieNum = k =>
  k === 'S'
    ? 20
    : k === 'A'
      ? 19
      : k === 'B'
        ? 15 + Math.floor(Math.random() * 4)
        : k === 'C'
          ? 9 + Math.floor(Math.random() * 6)
          : 1 + Math.floor(Math.random() * 8);
const RUNES = (() => {
  let g =
    '<g class="runes"><circle cx="50" cy="50" r="48.5"/><circle cx="50" cy="50" r="44"/><circle cx="50" cy="50" r="38"/>' +
    '<polygon points="50,6.5 87.7,71.8 12.3,71.8"/><polygon points="50,93.5 12.3,28.2 87.7,28.2"/>';
  const glyphs = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ';
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2,
      x = 50 + Math.sin(a) * 46.3,
      y = 50 - Math.cos(a) * 46.3 + 1.7;
    g += '<text x="' + x.toFixed(2) + '" y="' + y.toFixed(2) + '">' + glyphs[i] + '</text>';
  }
  return g + '</g>';
})();

// 系统自带的名字（游戏时间、自由计时、默认任务）按界面语言显示；用户自己起的名字不翻译
const creditName = sc =>
  ({ great: tt('优秀'), good: tt('良好'), watch: tt('注意'), paused: tt('暂停借款') })[L.creditTier(sc, L.creditCfg(S))];
const nm = n => (n === '游戏时间' || n === '自由计时' || n === '自由学习' ? tt(n === '自由学习' ? '自由计时' : n) : n);
function localizeDefaults(st) {
  st.tasks.forEach(x => {
    x.name = tt(x.name);
  });
  (st.specials || []).forEach(g =>
    g.items.forEach(i => {
      i.name = tt(i.name);
    })
  );
  return st;
}
/* ---------- 格式 ---------- */
function fmtClock(sec) {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600),
    m = Math.floor((sec % 3600) / 60),
    s = sec % 60;
  return h ? h + ':' + pad(m) + ':' + pad(s) : pad(m) + ':' + pad(s);
}
function fmtMin(min) {
  min = Math.round(min);
  if (min < 0) return tt('欠 ') + fmtMin(-min);
  const h = Math.floor(min / 60),
    m = min % 60;
  return h ? h + tt(' 小时') + (m ? ' ' + m + tt(' 分钟') : '') : m + tt(' 分钟');
}
function fmtTime(ms) {
  const d = new Date(ms + 9 * 3600e3);
  return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
}
const yen = n => '\u00a5' + Math.round(n).toLocaleString('en-US');
function amount(e) {
  const parts = [];
  if (e.min)
    parts.push('<span class="' + (e.min > 0 ? 'plus' : 'minus') + '">' + (e.min > 0 ? '+' : '−') + Math.abs(e.min) + tt(' 分钟</span>'));
  if (e.yen)
    parts.push('<span class="' + (e.yen > 0 ? 'plus' : 'minus') + '">' + (e.yen > 0 ? '+' : '\u2212') + yen(Math.abs(e.yen)) + '</span>');
  if (e.tix)
    parts.push('<span class="' + (e.tix > 0 ? 'plus' : 'minus') + '">' + (e.tix > 0 ? '+' : '−') + Math.abs(e.tix) + tt(' 券</span>'));
  return parts.join(' ');
}

// 自定义叫法：i18n.js 的 tt() 每次都来问（中文界面才用）
window.currentTerms = () => (S && S.settings && S.settings.terms) || null;
// 复制一段文字（先用系统剪贴板，不行就用临时输入框），成功、失败都提示
function copyText(text) {
  const done = () => toast(tt('已复制。')),
    fallback = () => {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch (e) {}
      ta.remove();
      toast(ok ? tt('已复制。') : tt('没能自动复制，请截图发给 AI。'));
    };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done).catch(fallback);
  else fallback();
}
// 读进来的数据（打开、导入、下载后）：先升级旧格式，再自检。修过东西就记一条（不弹「出错」提示），并告诉作者修了什么
function prepareState(now) {
  const up = L.migrate(S),
    fixed = L.repairState(S, now);
  if (fixed.length) {
    if (window.reportError) window.reportError('数据自检修好了：' + fixed.join(', '), 'repairState', true);
    setTimeout(() => toast(tt('数据里有 ') + fixed.length + tt(' 处数字不对（可能是以前的问题留下的），已经自动修好。'), 9000), 0);
  }
  return up || fixed.length > 0;
}
/* ---------- 保存 ---------- */
function save() {
  try {
    localStorage.setItem('bank-local-state', JSON.stringify(S));
  } catch (e) {
    saveFailed();
  }
  ghSchedule();
}
// 存不进去（多半是这台设备给网页的空间满了）：每次打开页面只提醒一次，不再悄悄失败
let saveFailShown = false;
function saveFailed() {
  if (saveFailShown) return;
  saveFailShown = true;
  setTimeout(() => toast(tt('没能保存到这台设备（存储空间可能满了）。请先到设置里导出备份。'), 15000), 0);
}
// 这台设备上本 App 用了多少本地空间。Safari 按 UTF-16 算（每个字 2 个字节），上限约 5 MB，所以按「字数 × 2」估，宁可估多一点
const STORE_WARN = 3.5 * 1024 * 1024;
function storeUsed() {
  let n = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      n += k.length + (localStorage.getItem(k) || '').length;
    }
  } catch (e) {}
  return n * 2;
}
const fmtSize = n => (n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1024 / 1024).toFixed(1) + ' MB');
function localLogs() {
  try {
    return JSON.parse(localStorage.getItem('bank-local-logs')) || {};
  } catch (e) {
    return {};
  }
}
// 一天的流水放进缓存（补上缺的 entries / sessions）
function cacheLog(k, d) {
  d = d || {};
  d.entries = d.entries || [];
  d.sessions = d.sessions || [];
  logCache[k] = d;
  return d;
}
async function loadLog(k) {
  if (logCache[k]) return logCache[k];
  return cacheLog(k, localLogs()[k] || null);
}
async function writeLog(k) {
  const all = localLogs();
  all[k] = logCache[k];
  try {
    localStorage.setItem('bank-local-logs', JSON.stringify(all));
  } catch (e) {
    saveFailed();
  }
  ghSchedule();
}
