/* 抽卡银行：界面、计时、存储、GitHub 同步 */
(function () {
  const APP_VERSION = '2.0.0-beta34'; // 每次发布都要改这里，并同步 sw.js 里的 VERSION
  const APP_DATE = '2026-12-06';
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

  /* ---------- 保存 ---------- */
  function save() {
    try {
      localStorage.setItem('bank-local-state', JSON.stringify(S));
    } catch (e) {}
    ghSchedule();
  }
  function localLogs() {
    try {
      return JSON.parse(localStorage.getItem('bank-local-logs')) || {};
    } catch (e) {
      return {};
    }
  }
  async function loadLog(k) {
    if (logCache[k]) return logCache[k];
    let d = null;
    d = localLogs()[k] || null;
    d = d || {};
    d.entries = d.entries || [];
    d.sessions = d.sessions || [];
    logCache[k] = d;
    return d;
  }
  async function writeLog(k) {
    const all = localLogs();
    all[k] = logCache[k];
    try {
      localStorage.setItem('bank-local-logs', JSON.stringify(all));
    } catch (e) {}
    ghSchedule();
  }
  /* ---------- 同步到 GitHub（只在独立版）：把数据存一份到作者自己的私有仓库，方便备份和让 AI 读取 ---------- */
  // 设置存在 localStorage 的 bank-gh-sync 里（不放进 state，所以不会进导出的备份）
  const GH_KEY = 'bank-gh-sync',
    GH_DRAFT = 'bank-gh-draft',
    GH_UNDO = 'bank-gh-undo',
    GH_FILE = 'data.json';
  // 填到一半的仓库名和令牌先记在本机，离开页面再回来也还在；连接成功后清掉
  function ghDraft() {
    try {
      return JSON.parse(localStorage.getItem(GH_DRAFT)) || {};
    } catch (e) {
      return {};
    }
  }
  document.addEventListener('input', e => {
    if (e.target.id !== 'gh-repo' && e.target.id !== 'gh-token') return;
    try {
      localStorage.setItem(
        GH_DRAFT,
        JSON.stringify({ repo: ($('#gh-repo') || {}).value || '', token: ($('#gh-token') || {}).value || '' })
      );
    } catch (er) {}
  });
  /* ---------- 同步到 GitHub（1.19.0 起双向）----------
     原则：永远不去覆盖更新的数据。每次同步先看远端的 data.json：
       - 远端和这台内容一样：什么都不用做
       - 远端没变（sha 和上次同步时一样）、这台有新记录：上传（带上 sha，别人在中间改过，GitHub 会拒绝，不会盖掉）
       - 远端变了、这台没有新记录：下载，替换这台的数据（替换前存一份 bank-gh-undo）
       - 远端变了、这台也有新记录：冲突。弹窗让用户选，不自动合并
     计时只留在开始它的那台设备里：不上传 timer，下载时也不要远端的 timer，这台正在计时就先不下载。
     什么时候检查：打开 App、从后台切回来、记账后约 30 秒（上传之前一定先看远端）。 */
  let ghTimer = null,
    ghBusy = false,
    ghAgain = false,
    ghLastCheck = 0,
    ghConflict = null;
  function ghCfg() {
    try {
      return JSON.parse(localStorage.getItem(GH_KEY)) || null;
    } catch (e) {
      return null;
    }
  }
  function ghSetCfg(c) {
    try {
      if (c) localStorage.setItem(GH_KEY, JSON.stringify(c));
      else localStorage.removeItem(GH_KEY);
    } catch (e) {}
  }
  function ghNote(patch) {
    const c = ghCfg();
    if (!c) return;
    ghSetCfg(Object.assign(c, patch));
    if (view === 'settings' && !modal) renderMain();
  }
  function ghSchedule(ms) {
    if (!ghCfg()) return;
    clearTimeout(ghTimer);
    ghTimer = setTimeout(
      () => {
        ghTimer = null;
        ghSync();
      },
      ms == null ? 30000 : ms
    );
  }
  function ghKick() {
    if (ghCfg() && S && phase === 'ready' && Date.now() - ghLastCheck > 15000) ghSync();
  }
  const GH_API = 'https://api.github.com/repos/';
  function ghReq(c, method, body, path) {
    const h = { Authorization: 'Bearer ' + c.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (body) h['Content-Type'] = 'application/json';
    return fetch(GH_API + c.repo + (path || '/contents/' + GH_FILE), {
      method,
      headers: h,
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  }
  const ghB64 = s => {
    const u = new TextEncoder().encode(s);
    let b = '';
    for (let i = 0; i < u.length; i += 0x8000) b += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(b);
  };
  const ghUnB64 = s => new TextDecoder().decode(Uint8Array.from(atob(String(s).replace(/\s/g, '')), ch => ch.charCodeAt(0)));
  // 比较两份数据是不是一样：去掉只属于这台设备的东西（计时、撤回用的快照），键按字母顺序排好再算一个短指纹
  const GH_LOCAL_ONLY = ['timer', 'undo', 'hist', 'timerBase'];
  const canon = v =>
    Array.isArray(v)
      ? '[' + v.map(canon).join(',') + ']'
      : v && typeof v === 'object'
        ? '{' +
          Object.keys(v)
            .sort()
            .map(k => JSON.stringify(k) + ':' + canon(v[k]))
            .join(',') +
          '}'
        : JSON.stringify(v);
  function hashStr(str) {
    let h1 = 0xdeadbeef,
      h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }
  function syncState(st) {
    const o = Object.assign({}, st);
    GH_LOCAL_ONLY.forEach(k => delete o[k]);
    return o;
  }
  // act 只是撤回用的操作编号：开始一次计时就会加 1，但数据并没有变，所以不算「有新记录」
  const syncHash = (st, logs) => {
    const o = syncState(st);
    delete o.act;
    return hashStr(canon({ state: o, logs: logs || {} }));
  };
  const localHash = () => syncHash(S, localLogs());
  async function ghRemote(c) {
    const r = await ghReq(c, 'GET');
    if (r.status === 404) return { sha: null };
    if (!r.ok) throw r;
    const j = await r.json();
    let raw = j.content && j.encoding !== 'none' ? ghUnB64(j.content) : null;
    if (raw == null) {
      // 文件超过 1MB 时目录接口不给内容，改用 blob 接口取
      const rb = await ghReq(c, 'GET', null, '/git/blobs/' + j.sha);
      if (!rb.ok) throw rb;
      raw = ghUnB64((await rb.json()).content);
    }
    let b = null;
    try {
      b = JSON.parse(raw);
    } catch (e) {}
    if (!b || b.app !== 'study-gacha-bank' || !b.state || !b.logs) throw { bad: true }; // 读不懂的文件，绝对不去覆盖它
    return { sha: j.sha, b, hash: syncHash(b.state, b.logs) };
  }
  function ghErrText(e) {
    const st = e && e.status;
    if (e && e.bad) return tt('GitHub 上的 data.json 不是这个 App 的数据格式。为了不覆盖它，没有同步。');
    if (st === 401) return tt('令牌无效或已经过期。请在 GitHub 上重新生成令牌，再填进来。');
    if (st === 403) return tt('这个令牌没有写入权限。生成令牌时 Contents 要选 Read and write。');
    if (st === 404) return tt('找不到这个仓库。检查仓库名，以及生成令牌时是不是选了这个仓库。');
    if (st) return tt('GitHub 返回了错误（') + st + tt('），稍后会再试。');
    return tt('现在连不上网络，联网后会自动再试。');
  }
  // 设备名称（只用来在冲突窗口里告诉你是哪台改的）：从浏览器信息里猜，不用填
  function deviceName() {
    const ua = navigator.userAgent || '';
    if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
    if (/iPhone/.test(ua)) return 'iPhone';
    if (/Android/.test(ua)) return 'Android';
    if (/Macintosh/.test(ua)) return 'Mac';
    if (/Windows/.test(ua)) return 'Windows';
    return tt('电脑');
  }
  // 流水里最新的一笔（冲突窗口里用来对比两边最后记了什么）
  function lastEntry(logs) {
    let best = null;
    Object.keys(logs || {}).forEach(k =>
      ((logs[k] && logs[k].entries) || []).forEach(e => {
        if (!best || e.t > best.t) best = e;
      })
    );
    return best;
  }
  // 上传到 GitHub 的内容（data.json 和每周快照共用）
  function syncPayload(now, logs) {
    return {
      app: 'study-gacha-bank',
      v: 1,
      exported: (now || new Date()).toISOString(),
      device: deviceName(),
      state: syncState(S),
      logs: logs || localLogs(),
    };
  }
  // 上传这台的数据。sha 是我们看到的远端版本；别人在中间改过的话 GitHub 会拒绝（409 / 422），返回 retry
  async function ghPut(c, sha, why) {
    const now = new Date(),
      stamp = L.dayKey(now.getTime()) + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes());
    const logs = localLogs(),
      hash = syncHash(S, logs); // 内容和指纹取自同一刻
    const full = JSON.stringify(syncPayload(now, logs), null, 1);
    const r = await ghReq(
      c,
      'PUT',
      Object.assign({ message: (why === 'force' ? '同步（用这台的覆盖） ' : '同步 ') + stamp, content: ghB64(full) }, sha ? { sha } : {})
    );
    if (r.status === 409 || r.status === 422) return { retry: true };
    if (!r.ok) throw r;
    Object.assign(c, { baseSha: (await r.json()).content.sha, baseHash: hash });
    return { ok: true, state: 'pushed' };
  }
  // 用远端的数据替换这台的。替换前把这台的存一份（bank-gh-undo），选错了还能拿回来
  function ghApply(c, rm, kind) {
    const b = rm.b,
      st = b.state;
    try {
      localStorage.setItem(GH_UNDO, JSON.stringify({ at: Date.now(), state: plainState(S), logs: localLogs() }));
    } catch (e) {}
    localStorage.setItem('bank-local-logs', JSON.stringify(b.logs || {})); // 先写流水；写不进去就抛错，这台的状态还没动
    GH_LOCAL_ONLY.forEach(k => delete st[k]);
    S = st;
    S.undo = null;
    S.hist = [];
    S.timerBase = null;
    S.timer = null;
    Object.keys(logCache).forEach(k => delete logCache[k]);
    ledgerKeys = null;
    sideLoading = false;
    lastCheckMin = -1;
    Object.assign(c, { baseSha: rm.sha, baseHash: rm.hash });
    ghSetCfg(c); // 指纹记的是远端原样的内容；下面升级、换日造成的改动之后会被当作新记录上传
    L.migrate(S);
    checkRollover(Date.now());
    try {
      localStorage.setItem('bank-local-state', JSON.stringify(S));
    } catch (e) {}
    ghSchedule();
    overlayOpen = false;
    render();
    toast(kind === 'first' ? tt('已从 GitHub 下载了数据。这台原来的数据另存了一份。') : tt('已从 GitHub 更新到最新数据。'), 6000);
  }
  async function ghSyncOnce(c, round) {
    const rm = await ghRemote(c),
      lh = localHash();
    if (!rm.sha) {
      const p = await ghPut(c, null);
      if (p.retry && round < 2) return ghSyncOnce(c, round + 1);
      if (p.retry) throw { status: 409 };
      return p;
    } // 远端还没有文件：第一次上传
    if (rm.hash === lh) {
      Object.assign(c, { baseSha: rm.sha, baseHash: lh });
      return { ok: true, state: 'same' };
    } // 内容一样（首次连接、两台各自换日得到同样的结果）
    if (c.baseSha === rm.sha) {
      // 远端没变
      if (lh === c.baseHash) return { ok: true, state: 'same' };
      const p = await ghPut(c, rm.sha);
      if (p.retry && round < 2) return ghSyncOnce(c, round + 1);
      if (p.retry) throw { status: 409 };
      return p;
    }
    // 升级前就在同步的设备（旧设置里没有 baseSha）：如果远端是这台自己最后一次上传的（上传时间不晚于上次同步成功的时间），
    // 就把它当作对照的起点，这台新记的账照常上传；远端比这更新，说明别的设备写过，下面按冲突处理
    if (!c.baseSha && c.lastOk && Date.parse(rm.b.exported) <= c.lastOk + 1000) {
      Object.assign(c, { baseSha: rm.sha, baseHash: rm.hash });
      const p = await ghPut(c, rm.sha);
      if (p.retry && round < 2) return ghSyncOnce(c, round + 1);
      if (p.retry) throw { status: 409 };
      return p;
    }
    // 远端变了（或者这台从没和 GitHub 对过）
    const clean = !!c.baseHash && lh === c.baseHash,
      fresh = !c.baseSha && (S.act || 0) === 0 && !S.timer; // fresh：新设备第一次连接，这台还什么都没记过
    if (clean || fresh) {
      if (S.timer) return { ok: true, state: 'deferred' }; // 正在计时，先不下载
      ghApply(c, rm, fresh ? 'first' : 'update');
      return { ok: true, state: 'pulled' };
    }
    ghConflict = { c, rm };
    if (!modal && !overlayOpen && !S.timer) {
      modal = { type: 'syncc' };
      renderLayer();
    } // 正在计时就不打断，计时结束后下一次同步再问
    return { ok: true, state: 'conflict' };
  }
  // 同步一次：返回 { ok, state }，state 是 pushed / pulled / same / deferred / conflict
  async function ghSync(cfgOverride) {
    const c = cfgOverride || ghCfg();
    if (!c || !S) return { ok: false };
    if (ghBusy) {
      ghAgain = true;
      return { ok: false, busy: true };
    }
    ghBusy = true;
    ghLastCheck = Date.now();
    let out = { ok: false };
    try {
      out = await ghSyncOnce(c, 0);
      if (!cfgOverride) {
        const f = ghCfg();
        if (f) ghSetCfg(Object.assign(f, { baseSha: c.baseSha, baseHash: c.baseHash, lastOk: Date.now(), lastErr: '' }));
        if (view === 'settings' && !modal) renderMain();
        if (['pushed', 'same', 'pulled'].includes(out.state)) ghSnapshot().catch(() => {});
      }
    } catch (e) {
      if (!cfgOverride) {
        ghNote({ lastErr: ghErrText(e) });
        if (!(e && e.status) || e.status >= 500) ghSchedule(5 * 60000);
      } else ghSync.lastErr = ghErrText(e);
    }
    ghBusy = false;
    if (ghAgain) {
      ghAgain = false;
      ghSchedule(2000);
    }
    return out;
  }
  // 每周快照：两边一致之后，如果这一周还没有存过，就把同样的内容另存一份 snapshots/<周一的日期>.json。
  // 只新建、从不覆盖（文件已经在了 GitHub 会拒绝，当作已经存过）。存过的周记在 bank-gh-sync 的 snapWeek 里，避免每次都去问
  async function ghSnapshot() {
    const c = ghCfg();
    if (!c || !S) return;
    const wk = L.weekKey(Date.now());
    if (c.snapWeek === wk) return;
    const r = await ghReq(
      c,
      'PUT',
      { message: '每周快照 ' + wk, content: ghB64(JSON.stringify(syncPayload(), null, 1)) },
      '/contents/snapshots/' + wk + '.json'
    );
    if (r.ok || r.status === 422) ghNote({ snapWeek: wk });
  }
  // 冲突时选「用这台的」：覆盖 GitHub 上的（GitHub 会保留以前的版本）
  async function ghForceLocal() {
    const g = ghConflict;
    if (!g) return;
    ghConflict = null;
    const c = ghCfg() || g.c;
    ghSetCfg(c);
    if (ghBusy) {
      toast(tt('正在同步，请稍后再试。'));
      return;
    }
    ghBusy = true;
    try {
      const rm = await ghRemote(c),
        p = await ghPut(c, rm.sha, 'force');
      if (p.retry) {
        toast(tt('GitHub 上的数据刚刚又变了，请再同步一次。'));
      } else {
        ghNote({ baseSha: c.baseSha, baseHash: c.baseHash, lastOk: Date.now(), lastErr: '' });
        toast(tt('已用这台的数据覆盖 GitHub 上的。'));
      }
    } catch (e) {
      ghNote({ lastErr: ghErrText(e) });
      toast(ghErrText(e));
    }
    ghBusy = false;
  }
  function syncConflictHtml() {
    const g = ghConflict;
    if (!g) return '';
    const rs = g.rm.b.state || {},
      c = ghCfg() || g.c;
    const when = ts => {
      const d = new Date(ts);
      return ts && !isNaN(d) ? d.getMonth() + 1 + '/' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) : '-';
    };
    const row = (a, b, c2) => '<tr><td>' + a + '</td><td class="n">' + b + '</td><td class="n">' + c2 + '</td></tr>';
    const lastText = e =>
      e
        ? when(e.t) + '<span class="small muted" style="display:block;line-height:1.35;margin-top:2px">' + esc(ttLabel(e.label)) + '</span>'
        : '-';
    return (
      tt(
        '<h3>这台设备和 GitHub 上的数据都有新记录</h3><p class="small muted" style="margin:0">我没有自动合并。请选保留哪一边，没选的那一边会先存一份备份，不会直接丢掉。</p>'
      ) +
      '<div class="tablewrap"><table><thead><tr><th></th><th class="n">' +
      tt('这台设备') +
      '</th><th class="n">' +
      tt('GitHub 上的') +
      '</th></tr></thead><tbody>' +
      row(tt('剩余游戏时间'), fmtMin(S.bank), fmtMin(rs.bank || 0)) +
      row(tt('抽奖券'), S.tickets, rs.tickets || 0) +
      row(tt('设备'), esc(deviceName()), esc(g.rm.b.device || tt('不知道'))) +
      row(tt('上次同步 / 更新'), when(c.lastOk), when(Date.parse(g.rm.b.exported))) +
      row(tt('最新一笔记录'), lastText(lastEntry(localLogs())), lastText(lastEntry(g.rm.b.logs))) +
      '</tbody></table></div>' +
      '<p class="small muted" style="margin:0">' +
      tt('一般来说，选你最近在用的那台。') +
      '</p>' +
      '<div class="syncopt"><button class="btn" data-act="sync-remote">' +
      tt('用 GitHub 上的') +
      '</button><p class="small muted" style="margin:6px 0 0">' +
      tt('这台还没上传的新记录会被替换。替换前会存一份备份，可以在设置里下载。') +
      '</p></div>' +
      '<div class="syncopt"><button class="btn" data-act="sync-local">' +
      tt('用这台的') +
      '</button><p class="small muted" style="margin:6px 0 0">' +
      tt('GitHub 上现在的数据会被覆盖，但 GitHub 会保留以前的版本。') +
      '</p></div>' +
      '<div class="row"><button class="btn ghost" data-act="m-close">' +
      tt('先不处理') +
      '</button></div>'
    );
  }
  // 下载时被替换掉的这台数据（只留最近一份）
  function ghUndoHtml() {
    let u = null;
    try {
      u = JSON.parse(localStorage.getItem(GH_UNDO));
    } catch (e) {}
    if (!u) return '';
    const d = new Date(u.at);
    return (
      '<p class="small muted" style="margin:0">' +
      tt('上次从 GitHub 下载时（') +
      (d.getMonth() + 1) +
      '/' +
      d.getDate() +
      ' ' +
      pad(d.getHours()) +
      ':' +
      pad(d.getMinutes()) +
      tt('），这台原来的数据存了一份。<button class="btn sm ghost" data-act="gh-undo-dl">下载那份数据</button>') +
      '</p>'
    );
  }
  function ghSettingsHtml() {
    const c = ghCfg();
    let h = tt(
      '<section class="sec"><h2>同步到 GitHub</h2><p class="small muted" style="margin:0">把数据存到你自己的私有 GitHub 仓库，手机、iPad 填同一个仓库就能共用同一份数据，也是一份自动备份。每次同步前会先看 GitHub 上有没有更新的数据：有就先下载，不会盖掉；两边都有新记录时会让你选。打开 App、切回来、记账后约半分钟会自动同步。计时只留在开始它的那台设备上。令牌只保存在这台设备里，不会放进导出的备份。</p>'
    );
    if (c) {
      const t = c.lastOk ? new Date(c.lastOk) : null;
      h +=
        tt('<p class="small" style="margin:0">仓库：<b>') +
        esc(c.repo) +
        '</b><br>' +
        (t
          ? tt('上次同步：') + (t.getMonth() + 1) + '/' + t.getDate() + ' ' + pad(t.getHours()) + ':' + pad(t.getMinutes())
          : tt('还没有同步过')) +
        '</p>' +
        (c.lastErr ? '<p class="small" style="margin:0;color:var(--warn)">' + esc(c.lastErr) + '</p>' : '') +
        '<p class="small muted" style="margin:0">' +
        tt(
          '每周还会在仓库的 snapshots 文件夹里另存一份快照（只新建，不覆盖）。哪天数据弄错了，可以在 GitHub 上下载那一周的文件，用「导入备份」恢复。'
        ) +
        '</p>' +
        tt(
          '<div class="row"><button class="btn" data-act="gh-now">立即同步</button><button class="btn ghost" data-act="gh-off">关闭同步</button></div>'
        ) +
        ghUndoHtml();
    } else {
      const dr = ghDraft();
      h +=
        tt(
          '<label class="field">仓库（用户名/仓库名）<input type="text" id="gh-repo" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="比如：你的用户名/study-bank-data" value="'
        ) +
        esc(dr.repo || '') +
        '"></label>' +
        tt(
          '<label class="field">令牌（以 github_pat_ 开头）<input type="password" id="gh-token" autocomplete="off" autocapitalize="off" spellcheck="false" value="'
        ) +
        esc(dr.token || '') +
        '"></label>' +
        tt(
          '<p class="small muted" style="margin:0">填到一半离开也没关系，回来时还在。令牌只存在这台设备上，能读写你的数据仓库，不要在别人的设备或公用电脑上填。</p>'
        ) +
        tt(
          '<p class="small" id="gherr" style="margin:0;color:var(--warn)"></p><div class="row"><button class="btn primary" data-act="gh-save">保存并测试</button></div>'
        );
    }
    return h + '</section>';
  }
  async function ghSave() {
    const repo = $('#gh-repo')
        .value.trim()
        .replace(/^https?:\/\/github\.com\//, '')
        .replace(/\.git$/, '')
        .replace(/\/+$/, ''),
      token = $('#gh-token').value.trim(),
      err = $('#gherr');
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) {
      err.textContent = tt('仓库要写成"用户名/仓库名"的样子。');
      return;
    }
    if (!token) {
      err.textContent = tt('请把令牌粘贴进来。');
      return;
    }
    err.style.color = 'var(--muted)';
    err.textContent = tt('正在测试……');
    const c = { repo, token };
    ghSync.lastErr = '';
    const out = await ghSync(c);
    if (out.ok) {
      ghSetCfg(Object.assign(c, { lastOk: Date.now(), lastErr: '' }));
      try {
        localStorage.removeItem(GH_DRAFT);
      } catch (e) {}
      if (out.state === 'pushed' || out.state === 'same') toast(tt('已连接，数据已经和 GitHub 对上了。'));
      if (out.state !== 'pulled') renderMain();
    } else {
      err.style.color = 'var(--warn)';
      err.textContent = ghSync.lastErr || tt('没能连上。');
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (ghTimer) {
        clearTimeout(ghTimer);
        ghTimer = null;
        ghSync();
      }
    } else ghKick();
  });

  function logAppend(entries, session) {
    const now = Date.now(),
      k = L.dayKey(now),
      aid = S ? S.act || 0 : 0;
    if (!(entries && entries.length) && !session) return;
    logChain = logChain
      .then(async () => {
        const d = await loadLog(k);
        (entries || []).forEach(e => {
          const o = { t: now, a: aid, label: e.label, min: e.min || 0, tix: e.tix || 0 };
          if (e.yen) o.yen = e.yen;
          if (e.note) o.note = e.note;
          if (e.fix) o.fix = e.fix;
          d.entries.push(o);
        });
        if (session) d.sessions.push(Object.assign({ a: aid }, session));
        await writeLog(k);
        if (ledgerKeys && !ledgerKeys.includes(k)) ledgerKeys.unshift(k);
        if (logView()) renderMain();
        else renderSide();
      })
      .catch(() => {
        toast(tt('这一笔流水没能写入记录，但余额已经正确保存。'));
      });
  }

  /* ---------- 启动 ---------- */
  function boot() {
    startLocal();
  }
  function startLocal() {
    try {
      S = JSON.parse(localStorage.getItem('bank-local-state'));
    } catch (e) {
      S = null;
    }
    phase = S ? 'ready' : 'onboard';
    if (S) {
      if (L.migrate(S)) save();
      if (S.timer) overlayOpen = true;
      checkRollover(Date.now());
      ghSchedule(1500);
    }
    render();
  }
  function checkRollover(now) {
    if (S.today.key !== L.dayKey(now) || S.week.key !== L.weekKey(now)) {
      L.rollover(S, now);
      save(); // 换日不再清掉撤回记录：隔夜的计时结束后也能撤回
      return true;
    }
    return false;
  }

  /* ---------- 提示 ---------- */
  function toast(html, ms, live) {
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = ttPlural(html);
    if (live) el.style.pointerEvents = 'auto';
    toasts.appendChild(el);
    setTimeout(() => el.remove(), ms || 4200);
  }
  function toastUndo(text) {
    toast(esc(text) + tt(' <button class="btn sm" data-act="undo" style="margin-left:8px">撤销</button>'), 8000, true);
  }
  function celebrate(ev) {
    ev.forEach((e, i) => setTimeout(() => toast(esc(ttLabel(e.label)) + tt('　') + amount(e)), i * 350));
  }

  /* ---------- 计时 ---------- */
  function liveExtra(now) {
    const t = S.timer;
    return t && t.kind === 'study' ? Math.max(0, L.elapsedSec(t, now) - t.committed) : 0;
  }

  function startTimer(kind, task, borrowOk) {
    if (S.timer) {
      toast(tt('已经有一个计时在进行，先把它结束。'));
      overlayOpen = true;
      renderLayer();
      return;
    }
    const now = Date.now();
    // 余额用完或欠着时也可以玩（借着玩），先确认一次；玩的时间全部记成欠账
    if (kind === 'play' && S.bank <= 0 && !borrowOk) {
      const cb = L.canBorrow(S);
      if (!cb.ok) {
        modal = {
          type: 'info',
          title: tt('暂时不能借着玩'),
          html:
            (cb.why === 'off'
              ? tt('设置里关掉了「借着玩」，余额用完时不能开始游戏。')
              : cb.why === 'paused'
                ? tt('最近一段时间一直欠着，信用到了「暂停借款」。')
                : tt('信用在「注意」时，最多欠到 #，现在已经到了。').replace('#', fmtMin(L.creditCfg(S).watchLimit))) +
            '<br>' +
            (cb.why === 'off'
              ? tt('想借的话，可以在设置的「借着玩与信用」里打开。')
              : tt('专注、抽奖还一部分账就能再借。把欠账全部还清，信用会一下子回升很多。有余额的时候随时都能玩。')),
        };
        renderLayer();
        return;
      }
      confirmBox(
        tt('借着玩？'),
        (S.bank < 0 ? tt('现在的余额：') + fmtMin(S.bank) + tt('。') : tt('现在没有游戏时间了。')) +
          tt('这次玩的时间会记成欠账，之后专注和抽奖得到的时间会先用来还账。每玩 # 提醒你一次。').replace(
            '#',
            fmtMin(L.creditCfg(S).remindMin)
          ),
        tt('借着玩'),
        () => startTimer(kind, task, true)
      );
      return;
    }
    const borrow = kind === 'play' && S.bank <= 0;
    if (kind === 'play') remind = borrow ? { a: true, b: true, over: 0 } : { a: false, b: false, over: 0 };
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === 'suspended') AC.resume();
    } catch (e) {}
    const mode = task ? task.mode : 'up';
    S.timerBase = begin(tt('计时'));
    S.timer = {
      kind,
      taskId: task ? task.id : null,
      name: kind === 'play' ? '游戏时间' : task ? task.name : '自由计时',
      target: kind === 'study' && task ? (mode === 'down' ? task.downMin : mode === 'pomo' ? 25 : 0) : 0,
      began: now,
      startedAt: now,
      acc: 0,
      paused: false,
      committed: 0,
      device: DEVICE,
      borrow,
    };
    if (task && task.rec) {
      S.timer.rec = true;
      S.timer.pg = task.pg;
    } // 只记录时间的计时（长期任务）
    lastCheckMin = -1;
    overlayOpen = true;
    save();
    render();
  }
  function pauseTimer() {
    const t = S.timer,
      now = Date.now();
    if (!t) return;
    if (t.paused) {
      t.paused = false;
      t.startedAt = now;
      t.device = DEVICE;
    } else {
      t.acc += now - t.startedAt;
      t.paused = true;
    }
    save();
    render();
  }
  function stopTimer() {
    const t = S.timer;
    if (!t) return;
    const sec = L.elapsedSec(t, Date.now());
    if (sec > 3 * 3600) {
      modal = { type: 'adjust', sec, committed: t.kind === 'study' ? t.committed : 0 };
      renderLayer();
      return;
    }
    finishTimer(sec);
  }
  function finishTimer(sec) {
    const t = S.timer,
      now = Date.now();
    if (!t) return;
    alarmClose();
    checkRollover(now);
    const base = S.timerBase;
    S.timerBase = null;
    // "整段撤销"放进撤回栈最前面；计时期间做的操作（快照里带着计时）不能单独撤了，去掉
    const mkUndo = label => {
      const rest = undoList().filter(u => !u.prev.timer),
        w = base ? [{ label, t: now, aid: base.aid, prev: base.prev, whole: true }] : [];
      setStack(w.concat(rest));
    };
    if (t.kind === 'study') {
      sec = Math.max(sec, t.committed);
      if (sec < 60) {
        S.timer = null;
        setStack(undoList().filter(u => !u.prev.timer));
        overlayOpen = false;
        save();
        render();
        toast(tt('不到 1 分钟，这次没有记录。下次再来。'));
        return;
      }
      if (t.rec) {
        // 只记录时间：不发奖，也不算进今天的专注时间
        L.recordSec(S, t.taskId, sec);
        S.timer = null;
        overlayOpen = false;
        logAppend([], { name: t.name, taskId: t.taskId, start: t.began, sec });
        mkUndo(tt('结束计时：') + t.name + ' ' + Math.floor(sec / 60) + tt(' 分钟'));
        save();
        render();
        (base ? toastUndo : toast)(tt('记下了 ') + fmtMin(Math.floor(sec / 60)) + tt('。'));
        if (t.pg) {
          modal = { type: 'prog', gid: t.pg };
          renderLayer();
        }
        return;
      }
      L.addStudy(S, t.taskId, sec - t.committed);
      const ev = L.settle(S);
      S.timer = null;
      overlayOpen = false;
      logAppend(ev, { name: t.name, taskId: t.taskId, start: t.began, sec });
      mkUndo(tt('结束计时：') + t.name + ' ' + Math.floor(sec / 60) + tt(' 分钟'));
      save();
      render();
      (base ? toastUndo : toast)(tt('这次学了 ') + fmtMin(Math.floor(sec / 60)) + tt('，已经记下了。'));
      celebrate(ev);
    } else {
      const cost = L.playCost(sec, S.settings.roundTo),
        spent = L.spend(S, cost);
      S.timer = null;
      overlayOpen = false;
      if (spent) logAppend([{ label: '玩游戏 ' + Math.floor(sec / 60) + ' 分钟', min: -spent, tix: 0 }]);
      mkUndo(tt('玩游戏 ') + Math.floor(sec / 60) + tt(' 分钟，扣除 ') + spent + tt(' 分钟'));
      save();
      render();
      (base && spent ? toastUndo : toast)(
        spent
          ? tt('玩了 ') +
              Math.floor(sec / 60) +
              tt(' 分钟，从银行扣除 ') +
              spent +
              tt(' 分钟。') +
              (S.bank < 0 ? tt('现在') + fmtMin(S.bank) + tt('。') : '')
          : tt('不到 1 分钟，没有扣除。')
      );
    }
  }
  function abandonTimer() {
    const t = S.timer;
    if (!t) return;
    const base = S.timerBase,
      el = L.elapsedSec(t, Date.now());
    if (t.kind === 'play' && el > 120) {
      toast(tt('已经玩了超过 2 分钟，请用「结束」来结算。'));
      return;
    }
    const msg =
      t.kind === 'play'
        ? tt('这次游戏计时不会扣除时间。')
        : base
          ? tt('这次计时不会留下任何记录') +
            (t.committed ? tt('，途中已经发的奖励也会收回') : '') +
            tt('。<br><span class="small muted">如果只是想停下来并保留已学的时间，请点「结束」。</span>')
          : tt('已经结算的部分会保留，之后的时间不记录。');
    confirmBox(tt('放弃这次计时？'), msg, tt('放弃'), () => {
      overlayOpen = false;
      if (base)
        restoreTo(
          { label: tt('计时'), t: Date.now(), aid: base.aid, prev: base.prev, whole: true },
          undoList().filter(u => !u.prev.timer),
          false
        );
      else {
        S.timer = null;
        S.timerBase = null;
        setStack(undoList().filter(u => !u.prev.timer));
        save();
        render();
      }
      toast(tt('已放弃，这次计时没有记录。'));
    });
  }

  /* ---------- 撤销 ---------- */
  // 每个操作前留一份底；撤销就是回到那份底，并删掉之后产生的流水。抽奖不能撤销。
  // 撤回栈：S.undo 是最近一步，S.hist 是更早的（最近的在前），最多 HIST_MAX 条
  function begin(label) {
    const keep = { undo: S.undo, hist: S.hist, timerBase: S.timerBase };
    delete S.undo;
    delete S.hist;
    delete S.timerBase;
    const prev = clone(S); // 快照里不带撤回栈，免得一层套一层越来越大
    Object.assign(S, keep);
    if (S.undo) S.hist = [S.undo].concat(S.hist || []).slice(0, HIST_MAX);
    S.undo = null;
    S.act = (S.act || 0) + 1;
    return { label, t: Date.now(), aid: S.act, prev };
  }
  function undoList() {
    return [S.undo].concat(S.hist || []).filter(Boolean);
  }
  function setStack(list) {
    list = list.filter(Boolean);
    S.undo = list[0] || null;
    S.hist = list.slice(1, 1 + HIST_MAX);
  }
  // 从某个时刻到现在经过的所有日期（东京 4:00 换日），撤回时这些日期的流水都要清
  function dayKeysSince(t0, extra) {
    const now = Date.now(),
      set = new Set(extra || []);
    for (let x = Math.min(t0 || now, now); x < now; x += 6 * 3600e3) set.add(L.dayKey(x));
    set.add(L.dayKey(now));
    return Array.from(set);
  }
  function purgeLogs(keys, aid) {
    keys.forEach(k => {
      logChain = logChain
        .then(async () => {
          const d = await loadLog(k);
          const ne = d.entries.filter(e => !(e.a >= aid)),
            ns = d.sessions.filter(e => !(e.a >= aid));
          if (ne.length !== d.entries.length || ns.length !== d.sessions.length) {
            d.entries = ne;
            d.sessions = ns;
            await writeLog(k);
          }
          if (logView()) renderMain();
          else renderSide();
        })
        .catch(() => {});
    });
  }
  // 回到 u.prev；rest 是之后剩下的撤回栈；keepTimer 为真时保留正在进行的计时
  function restoreTo(u, rest, keepTimer) {
    const cur = S.timer,
      curBase = S.timerBase,
      act = S.act || 0;
    const keys = dayKeysSince(u.t, [u.prev.today.key, S.today.key]);
    S = clone(u.prev);
    S.act = Math.max(act, u.aid);
    if (keepTimer && cur) {
      S.timer = Object.assign({}, cur, { committed: u.prev.timer ? u.prev.timer.committed : 0 });
      S.timerBase = curBase || null;
    } else {
      S.timer = null;
      S.timerBase = null;
    }
    // 没有计时在跑时，栈里计时期间的条目不能留，否则撤回它会让计时"复活"
    setStack(S.timer ? rest : rest.filter(x => !x.prev.timer));
    checkRollover(Date.now());
    purgeLogs(keys, u.aid);
    lastCheckMin = -1;
    save();
    render();
  }
  // 撤回到第 i 步之前（0 是最近一步）；第 i 步之后的操作一起撤回
  function undoTo(i, quiet) {
    const list = undoList(),
      u = list[i];
    if (!u) return false;
    const cur = S.timer,
      curBase = S.timerBase;
    if (cur && !(curBase && u.aid > curBase.aid)) {
      toast(tt('正在计时，只能撤回这次计时开始之后的操作。更早的请先结束计时。'));
      return false;
    }
    restoreTo(u, list.slice(i + 1), !!cur);
    if (!quiet) toast(tt('已撤销：') + esc(u.label) + (i ? tt('（连同之后的 # 步）').replace('#', i) : ''));
    return true;
  }
  function askUndo() {
    const u = S.undo;
    if (!u) {
      toast(tt('现在没有可以撤销的操作。'));
      return;
    }
    if (u.whole)
      confirmBox(
        tt('撤销「') + esc(u.label) + tt('」？'),
        tt('会回到开始这次计时之前的状态：这次的时间、发的奖励和流水都会取消。'),
        tt('撤销'),
        () => undoTo(0)
      );
    else undoTo(0);
  }
  function undoWhen(t) {
    const k = L.dayKey(t);
    return (k === S.today.key ? '' : k.slice(5).replace('-', '/') + ' ') + fmtTime(t);
  }
  function histHtml() {
    const list = undoList(),
      cur = S.timer,
      base = S.timerBase;
    let h = '<h3>' + tt('撤回更早的操作') + '</h3>';
    if (!list.length)
      return (
        h +
        '<p style="margin:0">' +
        tt('现在没有可以撤销的操作。') +
        '</p><div class="row"><button class="btn ghost" data-act="m-close">' +
        tt('关闭') +
        '</button></div>'
      );
    h +=
      '<p class="small muted" style="margin:0">' +
      tt('撤回某一步时，它之后的操作会一起撤回。抽奖之前的操作不能撤回。') +
      (cur ? tt('正在计时，只能撤回这次计时开始之后的操作。') : '') +
      '</p><div class="hist">';
    list.forEach((u, i) => {
      const ok = !cur || (base && u.aid > base.aid);
      h +=
        '<div class="row spread"><span class="grow"><span class="small muted">' +
        undoWhen(u.t) +
        '</span> ' +
        esc(u.label) +
        '</span><button class="btn sm" data-act="hist-pick" data-i="' +
        i +
        '"' +
        (ok ? '' : ' disabled') +
        '>' +
        tt('撤回') +
        '</button></div>';
    });
    return h + '</div><div class="row"><button class="btn ghost" data-act="m-close">' + tt('关闭') + '</button></div>';
  }
  function pickHist(i) {
    const list = undoList(),
      u = list[i];
    if (!u) return;
    const steps = list
      .slice(0, i + 1)
      .map(x => '<li>' + undoWhen(x.t) + ' ' + esc(x.label) + '</li>')
      .join('');
    confirmBox(
      tt('撤回「') + esc(u.label) + tt('」？'),
      tt('下面这些操作会一起撤回，余额、抽奖券和流水回到那一步之前：') +
        '<ul style="margin:6px 0 0;padding-left:20px">' +
        steps +
        '</ul>' +
        (list.slice(0, i + 1).some(x => x.whole) ? tt('<span class="small muted">其中的计时会整段取消，包括它发的奖励。</span>') : ''),
      tt('撤回'),
      () => undoTo(i)
    );
  }
  function act(label, fn) {
    const u = begin(label);
    const r = fn();
    S.undo = u;
    return r;
  }

  // 专注途中达到奖励条件时，由开始计时的那台设备当场发奖
  function tryCheckpoint(now) {
    const t = S.timer;
    if (!t || t.kind !== 'study' || t.rec || t.paused || t.device !== DEVICE) return;
    const el = L.elapsedSec(t, now),
      m = Math.floor(el / 60);
    // 超过门槛（默认 5 小时）就先不发奖，等确认是不是忘了停；否则手机睡一夜再打开会一下子发十几张券
    if (el >= longGate(t)) return;
    if (m === lastCheckMin || el - t.committed < 60) return;
    lastCheckMin = m;
    const probe = clone(S);
    L.addStudy(probe, t.taskId, el - t.committed);
    const ev = L.settle(probe);
    if (!ev.length) return;
    probe.timer.committed = el;
    S = probe;
    logAppend(ev);
    save();
    celebrate(ev);
    renderMain();
  }
  // 每次计时单独记门槛（按 began 区分）；换了新的计时就回到 5 小时
  let longAt = { began: null, at: LONG_SEC };
  function longGate(t) {
    if (longAt.began !== t.began) longAt = { began: t.began, at: LONG_SEC };
    return longAt.at;
  }
  function checkLong(now) {
    const t = S && S.timer;
    if (!t || t.kind !== 'study' || t.paused) return;
    if (modal) return; // 有窗口开着时先不打断，关掉后再问
    const el = L.elapsedSec(t, now);
    if (el < longGate(t)) return;
    overlayOpen = true;
    modal = { type: 'adjust', sec: el, long: true, committed: t.committed };
    renderLayer();
    beep(2);
  }
  // 选"继续计时"或关掉窗口：再过 1 小时再问
  function longSnooze() {
    const t = S && S.timer;
    if (t) {
      longGate(t);
      longAt.at = L.elapsedSec(t, Date.now()) + LONG_STEP;
    }
  }
  // 改成实际分钟数后结束。比途中已发的奖励还少时，先回到开始计时之前，再按填的分钟数结算
  function finishAdjusted(sec) {
    const t = S.timer;
    if (!t) return;
    if (t.kind === 'study' && sec < t.committed) {
      const base = S.timerBase;
      if (base) {
        const rest = undoList().filter(u => !u.prev.timer),
          keys = dayKeysSince(base.t, [base.prev.today.key, S.today.key]),
          act = S.act || 0;
        S = clone(base.prev);
        S.act = Math.max(act, base.aid);
        S.timer = Object.assign({}, t, { committed: 0 });
        S.timerBase = base;
        setStack(rest);
        checkRollover(Date.now());
        purgeLogs(keys, base.aid);
        lastCheckMin = -1;
      } else {
        toast(tt('这次计时不是在这台设备上开始的，已经发的奖励没办法收回，按已发奖励对应的时间结算。'), 7000);
        sec = t.committed;
      }
    }
    finishTimer(sec);
  }
  function beep(n) {
    try {
      if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
    } catch (e) {}
    try {
      if (!AC) return;
      if (AC.state === 'suspended') AC.resume();
      for (let i = 0; i < n; i++) {
        const o = AC.createOscillator(),
          g = AC.createGain();
        o.frequency.value = 880;
        o.connect(g);
        g.connect(AC.destination);
        const t0 = AC.currentTime + i * 0.35;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.25, t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.28);
        o.start(t0);
        o.stop(t0 + 0.3);
      }
    } catch (e) {}
  }
  // 系统通知（只存本机：localStorage 的 bank-notify）。只在 App 切到后台、但还没被系统关掉时有用；App 完全关掉就收不到
  const notifyOn = () => {
    try {
      return localStorage.getItem('bank-notify') === '1' && 'Notification' in window && Notification.permission === 'granted';
    } catch (e) {
      return false;
    }
  };
  function notify(title, body) {
    if (!notifyOn() || !document.hidden) return; // 在前台时已经有声音和弹窗了
    const opt = { body: body || '', tag: 'study-bank', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png' };
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.controller)
        navigator.serviceWorker.ready.then(r => r.showNotification(title, opt)).catch(() => {});
      else new Notification(title, opt);
    } catch (e) {}
  }
  // 倒计时 / 番茄钟到点：响一下，提示一次（每次计时只提示一次）
  let targetDone = null;
  function checkTarget(now) {
    const t = S && S.timer;
    if (!t || t.kind !== 'study' || t.paused || !(t.target > 0) || targetDone === t.began) return;
    if (L.elapsedSec(t, now) < t.target * 60) return;
    targetDone = t.began;
    beep(2);
    toast(tt('时间到了。可以休息一下，也可以继续。'), 9000);
    notify(tt('时间到了'), (t.name || '') + tt(' · 可以休息一下，也可以继续。'));
  }
  function checkRemind(now) {
    const t = S && S.timer;
    if (!t || t.kind !== 'play' || t.paused) return;
    if (t.borrow) {
      const rm = L.creditCfg(S).remindMin,
        k = Math.floor(L.elapsedSec(t, now) / (rm * 60));
      if (k > remind.over) {
        remind.over = k;
        alarmOpen(tt('已经借着玩了 #').replace('#', fmtMin(k * rm)), tt('这些时间都会记成欠账。想停的话就点结束。'));
      }
      return;
    }
    const leftSec = S.bank * 60 - L.elapsedSec(t, now);
    if (leftSec <= 600 && !remind.a) {
      remind.a = true;
      if (leftSec > 0) {
        beep(2);
        toast(tt('游戏时间只剩 ') + Math.max(1, Math.ceil(leftSec / 60)) + tt(' 分钟了。'), 9000);
        notify(tt('游戏时间只剩 ') + Math.max(1, Math.ceil(leftSec / 60)) + tt(' 分钟了。'));
      }
    }
    if (leftSec <= 0 && !remind.b) {
      remind.b = true;
      remind.a = true;
      remind.over = Math.floor(-leftSec / 300);
      alarmOpen(tt('游戏时间用完了'), tt('继续玩的部分会记成欠账。'));
    }
    if (leftSec <= -300) {
      const k = Math.floor(-leftSec / 300);
      if (k > remind.over) {
        remind.over = k;
        alarmOpen(tt('已经超出 ') + k * 5 + tt(' 分钟'), tt('超出的时间会记成欠账，可以停下来了。'));
      }
    }
  }
  // 全屏闹铃：一直响到点按钮为止（只在页面开着、在前台时有效）
  let alarmLoop = null;
  function alarmOpen(title, sub) {
    alarmClose(true);
    notify(title, sub);
    const el = document.createElement('div');
    el.className = 'alarm';
    el.id = 'alarm';
    el.setAttribute('role', 'alertdialog');
    el.setAttribute('aria-live', 'assertive');
    el.innerHTML =
      '<div class="alarm-box"><div class="alarm-bell" aria-hidden="true"><svg viewBox="0 0 24 24" width="64" height="64" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg></div>' +
      '<h2>' +
      esc(title) +
      '</h2><p>' +
      esc(sub) +
      '</p><div class="alarm-clock" id="alarmClock"></div>' +
      tt(
        '<button class="btn primary" data-act="alarm-stop">结束游戏计时</button><button class="btn ghost" data-act="alarm-snooze">知道了，再玩一会</button></div>'
      );
    document.body.appendChild(el);
    const tick = () => {
      beep(3);
      const t = S && S.timer,
        c = $('#alarmClock');
      if (t && c) {
        const over = Math.ceil(L.elapsedSec(t, Date.now()) / 60) - S.bank;
        c.textContent = over > 0 ? tt('已超出 ') + over + tt(' 分钟') : '';
      }
    };
    tick();
    alarmLoop = setInterval(tick, 2200);
  }
  function alarmClose() {
    if (alarmLoop) {
      clearInterval(alarmLoop);
      alarmLoop = null;
    }
    const el = $('#alarm');
    if (el) el.remove();
  }
  function updateClock(now) {
    const t = S && S.timer,
      clock = $('#clock'),
      hint = $('#hint'),
      run = $('#runT'),
      runS = $('#runS');
    if (!t) return;
    const el = L.elapsedSec(t, now);
    let text = fmtClock(el),
      tip = '',
      frac = 0;
    if (t.kind === 'study') {
      if (t.target > 0) {
        const remain = t.target * 60 - el;
        text = remain > 0 ? fmtClock(remain) : '+' + fmtClock(-remain);
        frac = Math.min(1, el / (t.target * 60));
        tip = remain > 0 ? tt('奖励按实际专注的时间计算') : tt('时间到了。可以休息一下，也可以继续。');
      } else {
        const s = S.settings,
          total = S.today.totalSec + Math.max(0, el - t.committed);
        frac = (total % (s.segMin * 60)) / (s.segMin * 60);
        if (!S.today.start) tip = tt('再专注 ') + Math.max(1, Math.ceil((s.startMin * 60 - total) / 60)) + tt(' 分钟，拿到今天的启动奖');
        else if (!(s.segCap > 0) || S.today.segs < s.segCap)
          tip = tt('距离下一张抽奖券还差 ') + Math.max(1, Math.ceil(((S.today.segs + 1) * s.segMin * 60 - total) / 60)) + tt(' 分钟');
        else tip = tt('今天的时长奖励已经领满，继续专注仍会记录');
      }
    } else {
      const left = S.bank - Math.ceil(el / 60);
      frac = S.bank > 0 ? Math.min(1, el / 60 / S.bank) : 1;
      tip =
        left > 0
          ? tt('余额还可以玩 ') + fmtMin(left)
          : left === 0
            ? tt('余额刚好用完，该停下来了')
            : tt('已经超出 ') + fmtMin(-left) + tt('，超出的会记成欠账');
    }
    if (t.paused) tip = tt('已暂停');
    if (clock) clock.textContent = text;
    const arc = $('#arc');
    if (arc) arc.setAttribute('stroke-dashoffset', (100 - frac * 100).toFixed(2));
    if (hint) hint.textContent = tip;
    if (run) run.textContent = text;
    if (runS) runS.textContent = text;
  }

  /* ---------- 页面：今天 ---------- */
  function banners() {
    let h = '';
    return h;
  }
  // 心愿单：只在打开零花钱时显示。做完的（买了的）只留最近 3 个
  function wishHtml() {
    if (!L.moneyCfg(S).on) return '';
    const list = S.wishes || [],
      open = list.filter(w => !w.doneAt),
      done = list
        .filter(w => w.doneAt)
        .slice(-3)
        .reverse(),
      have = S.money || 0;
    let h =
      '<section class="sec wishes"><div class="row spread"><h2>' +
      tt('心愿单') +
      '</h2><button class="btn sm" data-act="wish-open">' +
      tt('+ 加一个') +
      '</button></div>';
    if (!open.length && !done.length)
      h += '<p class="small muted" style="margin:0">' + tt('写下想买的东西和价格，零花钱攒够了会告诉你。') + '</p>';
    open.forEach(w => {
      const pct = Math.min(100, Math.floor((have / w.price) * 100)),
        ok = have >= w.price;
      h +=
        '<div class="wish' +
        (ok ? ' ok' : '') +
        '"><div class="row spread"><b>' +
        esc(w.name) +
        '</b><span class="num small">' +
        yen(w.price) +
        '</span></div><div class="progbar"><span style="width:' +
        pct +
        '%"></span></div><div class="row spread small"><span class="muted">' +
        (ok ? tt('攒够了') : tt('已经攒了 ') + pct + '%') +
        '</span><span class="row" style="gap:6px">' +
        (ok ? '<button class="btn sm primary" data-act="wish-buy" data-id="' + w.id + '">' + tt('买了') + '</button>' : '') +
        '<button class="btn sm ghost" data-act="wish-del" data-id="' +
        w.id +
        '">' +
        tt('删除') +
        '</button></span></div></div>';
    });
    if (done.length)
      h += '<p class="small muted" style="margin:0">' + tt('已经买了：') + done.map(w => esc(w.name)).join(tt('、')) + '</p>';
    return h + '</section>';
  }
  function bankHtml() {
    const t = S.timer,
      mc = L.moneyCfg(S),
      moneyOnly = mc.on && mc.show === 'money';
    const head =
      tt('<div class="row spread"><span class="label">') +
      (moneyOnly
        ? tt('零花钱')
        : tt('剩余游戏时间') + (S.settings.bankCapMin > 0 ? tt('（最多存 ') + fmtMin(S.settings.bankCapMin) + tt('）') : '')) +
      tt('</span><span class="small muted">抽奖券 <strong class="num" style="color:var(--brass-hi);font-size:18px">') +
      S.tickets +
      tt('</strong> 张</span></div>');
    const capNote =
      mc.on && mc.cap > 0
        ? '<p class="small muted" style="margin:0">' +
          tt('本月还能抽到 ') +
          yen(L.moneyRoom(S)) +
          tt('（上限 ') +
          yen(mc.cap) +
          tt('）') +
          '</p>'
        : '';
    if (moneyOnly)
      return (
        '<section class="bank">' +
        head +
        '<div class="amount">' +
        yen(S.money || 0) +
        '</div>' +
        capNote +
        '<div class="row"><button class="btn primary" data-act="spend">' +
        tt('花掉') +
        '</button></div></section>'
      );
    return (
      '<section class="bank' +
      (S.bank <= 0 ? ' empty' : '') +
      '">' +
      head +
      '<div class="amount">' +
      (S.bank < 0 ? tt('<small style="margin-left:0">欠</small>') : '') +
      Math.floor(Math.abs(S.bank) / 60) +
      tt('<small>小时</small>') +
      (Math.abs(S.bank) % 60) +
      tt('<small>分钟</small></div>') +
      (S.bank < 0 ? tt('<p class="small muted" style="margin:0">之后抽到的游戏时间会先用来还账。</p>') : '') +
      (mc.on
        ? '<div class="row spread"><span class="label">' +
          tt('零花钱') +
          '</span><strong class="num" style="font-size:22px">' +
          yen(S.money || 0) +
          '</strong></div>' +
          capNote
        : '') +
      '<div class="row">' +
      '<button class="btn primary" data-act="play"' +
      (t ? ' disabled' : '') +
      tt('>开始游戏计时</button>') +
      tt('<button class="btn ghost" data-act="deduct">手动扣除</button>') +
      (mc.on ? '<button class="btn ghost" data-act="spend">' + tt('花掉') + '</button>' : '') +
      '</div></section>'
    );
  }
  function runningHtml(id) {
    const t = S.timer;
    if (!t) return '';
    return (
      '<button class="running' +
      (t.kind === 'play' ? ' play' : '') +
      '" data-act="ov-open"><span class="grow">' +
      (t.paused ? tt('已暂停：') : tt('正在计时：')) +
      esc(nm(t.name)) +
      '</span><span class="t" id="' +
      (id || 'runT') +
      '"></span></button>'
    );
  }
  // 今天拿到了什么（只算拿到的，不写还差多少）
  function todayGainHtml(d) {
    let tix = 0,
      min = 0,
      yenN = 0;
    (d ? d.entries : []).forEach(e => {
      if (e.tix > 0) tix += e.tix;
      if (e.min > 0) min += e.min;
      if (e.yen > 0) yenN += e.yen;
    });
    if (!tix && !min && !yenN) return '';
    const parts = [];
    if (tix) parts.push(tix + tt(' 张券'));
    if (min) parts.push(fmtMin(min));
    if (yenN) parts.push(yen(yenN));
    return '<p class="small" style="margin:0;color:var(--brass-hi)">' + tt('今天拿到：') + parts.join(tt('、')) + '</p>';
  }
  function recentHtml() {
    const d = logCache[L.dayKey(Date.now())],
      list = d ? d.entries.slice(-8).reverse() : [];
    return (
      tt(
        '<section class="sec recent"><div class="row spread"><h2>今天的流水</h2><button class="btn sm" data-act="tab" data-tab="ledger" data-back="draw">全部流水</button></div>'
      ) +
      todayGainHtml(d) +
      (list.length
        ? '<div>' +
          list
            .map(
              e =>
                '<div class="entry"><span class="time">' +
                fmtTime(e.t) +
                '</span><span class="grow">' +
                esc(e.label) +
                '</span><span class="amt">' +
                amount(e) +
                '</span></div>'
            )
            .join('') +
          '</div>'
        : '<p class="muted small" style="margin:0">' + (ledgerKeys ? tt('今天还没有收入和支出。') : tt('正在读取')) + '</p>') +
      '</section>'
    );
  }
  // 今天的专注进度条（今天页和大屏的右侧面板都用它）
  function daylineHtml(now) {
    const s = S.settings,
      d = S.today;
    const live = d.totalSec + liveExtra(now),
      segSec = s.segMin * 60;
    let segs = '',
      nextTip,
      head;
    if (s.segCap > 0) {
      for (let i = 0; i < s.segCap; i++) {
        const f = Math.max(0, Math.min(1, (live - i * segSec) / segSec));
        segs += '<i class="' + (i < d.segs ? 'done' : '') + '"><b style="transform:scaleX(' + f.toFixed(3) + ')"></b></i>';
      }
      head = tt('时长券 ') + d.segs + '/' + s.segCap + tt(' 张');
      nextTip =
        d.segs < s.segCap
          ? tt('再专注 ') + Math.max(1, Math.ceil(((d.segs + 1) * segSec - live) / 60)) + tt(' 分钟得 1 张抽奖券')
          : tt('今天的时长券已领满');
    } else {
      segs = '<i><b style="transform:scaleX(' + ((live % segSec) / segSec).toFixed(3) + ')"></b></i>';
      head = tt('时长券 ') + d.segs + tt(' 张');
      nextTip = tt('再专注 ') + Math.max(1, Math.ceil((segSec - (live % segSec)) / 60)) + tt(' 分钟得 1 张抽奖券');
    }
    return (
      tt('<section class="dayline"><div class="row spread small"><span>今日经验 · 已专注 <strong>') +
      Math.floor(live / 60) +
      tt('</strong> 分钟 · ') +
      head +
      '</span><span class="muted">' +
      nextTip +
      '</span></div><div class="segs">' +
      segs +
      '</div></section>'
    );
  }
  function viewToday() {
    const s = S.settings,
      d = S.today,
      now = Date.now(),
      t = S.timer;
    let h = banners();
    h += runningHtml();
    h += daylineHtml(now);
    h += reviewCardHtml(now);

    // 今天页分三页：日历、日常任务（每日、每周、非必要）、特别任务。点上方切换，或在任务区左右滑动
    const today0 = L.dayKey(now),
      spLeft = (S.specials || []).reduce(
        (a, g) =>
          a +
          (L.isProgress(g)
            ? g.due === today0 && !L.progDone(g)
              ? 1
              : 0
            : !g.repeat && g.date === today0
              ? g.items.filter(x => !x.done).length
              : 0),
        0
      ); // 只数今天截止、还没做的
    h +=
      '<div class="segctl pagetabs" role="tablist">' +
      '<button role="tab" data-act="tpage" data-p="routine" aria-pressed="' +
      (todayPage === 'routine') +
      '">' +
      tt('日常任务') +
      '</button>' +
      '<button role="tab" data-act="tpage" data-p="special" aria-pressed="' +
      (todayPage === 'special') +
      '">' +
      tt('特别任务') +
      (spLeft ? ' <span class="badge num">' + spLeft + '</span>' : '') +
      '</button></div>';
    h += '<div class="pager' + (pageAnim ? ' ' + pageAnim : '') + '" id="pager">';
    pageAnim = '';
    if (todayPage === 'special') h += specialsHtml(now);
    else {
      L.GROUPS.forEach(g => {
        const list = S.tasks.filter(x => x.group === g.id && !L.isEnded(S, x)),
          open = !collapsed[g.id];
        const adds = (S.scheduled || []).filter(q => q.type === 'task-add' && q.data.group === g.id);
        let meta = '';
        if (g.id === 'daily' || g.id === 'weekly') {
          const act = list.filter(x => L.isActive(S, x));
          meta = tt('完成 ') + act.filter(x => L.taskDone(S, x)).length + '/' + act.length;
        }
        h +=
          '<section class="group" data-g="' +
          g.id +
          '"><div class="ghead"><h2>' +
          tt(g.name) +
          '</h2><span class="meta">' +
          meta +
          '</span>' +
          '<button class="icon" data-act="collapse" data-g="' +
          g.id +
          '" aria-label="' +
          (open ? tt('收起') : tt('展开')) +
          tt(g.name) +
          '">' +
          (open ? '&#8964;' : '&#8250;') +
          '</button>' +
          '<button class="icon" data-act="add" data-g="' +
          g.id +
          tt('" aria-label="在') +
          tt(g.name) +
          tt('里添加任务">+</button></div>');
        if (open)
          h +=
            (list.length
              ? list.map(x => card(x, g, now)).join('')
              : adds.length
                ? ''
                : tt('<p class="muted small" style="margin:0 0 0 16px">这里还没有任务。</p>')) +
            adds.map(q => '<p class="small muted qadd">' + tt('# 加入：').replace('#', mdLabel(q.at)) + esc(q.data.name) + '</p>').join('');
        h += '</section>';
      });
    }
    h += '</div>';
    h += '<button class="btn" data-act="free"' + (t ? ' disabled' : '') + tt('>自由计时（不选任务）</button>');
    return h;
  }
  /* ---------- 生效时间：每次修改都问一下（默认立即），以后的日子先排队 ---------- */
  const mdLabel = k => Number(k.slice(5, 7)) + '/' + Number(k.slice(8, 10));
  function whenHtml(sel, date, pre) {
    pre = pre || '';
    const now = Date.now(),
      mon = L.nextWeekKey(now),
      tmr = L.nextDayKey(now),
      r = v => ((sel || 'now') === v ? ' checked' : ''),
      nm = pre + 'when';
    return (
      '<fieldset class="when"><legend>' +
      tt('什么时候生效？') +
      '</legend><div class="whenopts">' +
      '<label class="check"><input type="radio" name="' +
      nm +
      '" value="now"' +
      r('now') +
      '>' +
      tt('立即') +
      '</label>' +
      '<label class="check"><input type="radio" name="' +
      nm +
      '" value="mon"' +
      r('mon') +
      '>' +
      tt('下周一') +
      tt('（') +
      mdLabel(mon) +
      tt('）') +
      '</label>' +
      '<label class="check"><input type="radio" name="' +
      nm +
      '" value="date"' +
      r('date') +
      '>' +
      tt('选日期') +
      '</label>' +
      '<input type="date" id="' +
      pre +
      'when-date" data-when="' +
      nm +
      '" min="' +
      tmr +
      '" value="' +
      esc(date || '') +
      '" aria-label="' +
      tt('生效日期') +
      '"></div>' +
      '<p class="small muted" style="margin:0">' +
      tt('选以后的日子，修改会先排队，到那天凌晨 4:00 自动生效。') +
      '</p></fieldset>'
    );
  }
  function whenRaw(pre) {
    pre = pre || '';
    const r = document.querySelector('input[name="' + pre + 'when"]:checked');
    return { sel: r ? r.value : 'now', date: ($('#' + pre + 'when-date') || {}).value || '' };
  }
  // 返回 { at: null }（立即）或 { at: '日期' }；日期不对时在 errEl 里提示并返回 null
  function readWhen(errEl, pre) {
    const w = whenRaw(pre);
    if (w.sel === 'now') return { at: null };
    if (w.sel === 'mon') return { at: L.nextWeekKey(Date.now()) };
    if (!w.date || w.date <= L.dayKey(Date.now())) {
      if (errEl) errEl.textContent = tt('请选一个明天或以后的日期。');
      return null;
    }
    return { at: w.date };
  }
  document.addEventListener('input', e => {
    const nm = e.target.dataset && e.target.dataset.when;
    if (nm) {
      const r = document.querySelector('input[name="' + nm + '"][value="date"]');
      if (r) r.checked = true;
    }
  });
  const queued = (type, key, id) => (S.scheduled || []).filter(q => q.type === type && q.data[key] === id);
  function qDesc(q) {
    const d = q.data,
      tname = id => {
        const t = S.tasks.find(x => x.id === id);
        return t ? t.name : tt('已删除的任务');
      };
    const spName = sp => sp.name || sp.items.map(i => i.name).join(tt('、'));
    const sname = gid => {
      const g = (S.specials || []).find(x => x.id === gid);
      return g ? spName(g) : tt('已删除的特别任务');
    };
    if (q.type === 'settings') return d.patch && d.patch.credit ? tt('修改借着玩与信用的规则') : tt('修改奖励数值和奖池');
    if (q.type === 'task-add') {
      const g = L.GROUPS.find(x => x.id === d.group);
      return tt('添加任务：') + d.name + (g ? tt('（') + tt(g.name).trim() + tt('）') : '');
    }
    if (q.type === 'task-edit') return tt('修改任务：') + tname(d.id);
    if (q.type === 'task-del') return tt('删除任务：') + tname(d.id);
    if (q.type === 'sp-add') return tt('新建特别任务：') + spName(d.spec);
    if (q.type === 'sp-edit') return tt('修改特别任务：') + sname(d.gid);
    if (q.type === 'sp-del') return tt('删除特别任务：') + sname(d.gid);
    return q.type;
  }
  function queueHtml() {
    const list = (S.scheduled || []).slice().sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    if (!list.length) return '';
    return (
      '<section class="sec"><h2>' +
      tt('准备生效的修改') +
      '</h2><p class="small muted" style="margin:0">' +
      tt('到了日期的凌晨 4:00 自动生效。不想要了可以取消。') +
      '</p>' +
      list
        .map(
          q =>
            '<div class="qrow"><span class="tag">' +
            mdLabel(q.at) +
            '</span><span class="grow">' +
            esc(qDesc(q)) +
            '</span><button class="btn sm ghost" data-act="q-cancel" data-id="' +
            q.id +
            '">' +
            tt('取消') +
            '</button></div>'
        )
        .join('') +
      '</section>'
    );
  }
  const queuedNote = at => tt('已排好，#凌晨 4:00 生效。').replace('#', mdLabel(at));

  /* ---------- 特别任务 ---------- */
  const rewardText = (min, tix, yenN) =>
    [min ? '+' + min + tt(' 分钟') : '', tix ? '+' + tix + tt(' 张券') : '', yenN ? '+' + yen(yenN) : ''].filter(Boolean).join(' ');
  /* ---------- 今日限时任务：当天要赶在几点前做完的事，放在今天页最上面的专区 ---------- */
  const limText = (ms, now) => {
    const left = Math.ceil((ms - now) / 1000);
    if (left <= 0) return '';
    if (left >= 3600) return Math.floor(left / 3600) + tt(' 小时 ') + Math.floor((left % 3600) / 60) + tt(' 分');
    if (left >= 600) return Math.ceil(left / 60) + tt(' 分钟');
    return Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
  };
  function limTag(g, now, allDone) {
    const ms = L.dueMs(g),
      late = now > ms;
    return (
      ' <span class="tag lim' +
      (allDone ? ' ok' : late ? ' late' : '') +
      '" data-due="' +
      ms +
      '" data-lim="' +
      (allDone ? 'done' : '') +
      '">' +
      limLabel(g, ms, now, allDone) +
      '</span>'
    );
  }
  function limLabel(g, ms, now, allDone) {
    if (allDone) return g.dueTime + tt(' 前');
    return now > ms ? g.dueTime + tt(' 前（已过时，仍可完成）') : g.dueTime + tt(' 前，还剩 ') + limText(ms, now);
  }
  // 每秒更新倒计时；过了截止时间的，换成「已过时」的样子
  function updateLimited(now) {
    document.querySelectorAll('[data-due]').forEach(el => {
      if (el.dataset.lim === 'done') return;
      const ms = Number(el.dataset.due),
        g = (S.specials || []).find(x => x.dueTime && L.dueMs(x) === ms);
      if (!g) return;
      const late = now > ms,
        was = el.classList.contains('late');
      el.textContent = limLabel(g, ms, now, false);
      el.classList.toggle('late', late);
      if (late && !was) renderMain(); // 刚过时：整块重画一次，去掉「准时完成再多 1 张券」那行
    });
  }
  function spCard(g, now) {
    let h = '';
    if (L.isProgress(g)) return progCardHtml(g, now);
    const today = L.dayKey(now),
      multi = g.items.length > 1,
      started = L.specialStarted(g, now),
      allDone = started && g.items.every(x => L.specialDone(g, x, now));
    const title = g.name || (multi ? tt('特别任务') : '');
    const folded = multi && !spOpen.has(g.id);
    let tags = '';
    if (g.repeat === 'daily')
      tags +=
        tt(' <span class="tag">每天</span>') +
        (started
          ? ''
          : ' <span class="tag">' +
            tt('从#开始').replace('#', g.date === L.nextDayKey(now) ? tt('明天') : g.date.slice(5).replace('-', '/')) +
            '</span>');
    else if (g.repeat === 'gap') tags += tt(' <span class="tag">按间隔</span>');
    else if (L.isLimited(g)) tags += limTag(g, now, allDone);
    else if (g.date) tags += ' <span class="tag">' + (g.date === today ? tt('今天') : g.date.slice(5).replace('-', '/')) + '</span>';
    if (allDone) tags += tt(' <span class="tag ok">已完成</span>');
    queued('sp-edit', 'gid', g.id).forEach(q => {
      tags += ' <span class="tag">' + tt('# 修改').replace('#', mdLabel(q.at)) + '</span>';
    });
    queued('sp-del', 'gid', g.id).forEach(q => {
      tags += ' <span class="tag">' + tt('# 删除').replace('#', mdLabel(q.at)) + '</span>';
    });
    if (folded) {
      const nx = started ? g.items.find(x => !L.specialDone(g, x, now)) : null,
        nd = g.items.filter(x => L.specialDone(g, x, now)).length,
        rw = nx ? L.specialReward(g, nx, now) : null;
      return (
        '<article class="spcard compact' +
        (allDone ? ' done' : '') +
        '"><button class="spfold" data-act="sp-fold" data-id="' +
        g.id +
        '" aria-expanded="false"><b>' +
        esc(title) +
        '</b>' +
        tags +
        '<span class="grow"></span><span class="small muted num">' +
        nd +
        ' / ' +
        g.items.length +
        '</span><span class="chev" aria-hidden="true">&#8250;</span></button>' +
        (nx ? '<div class="small muted">' + tt('下一个：') + esc(nx.name) + ' · ' + rewardText(rw.min, rw.tix, rw.yen) + '</div>' : '') +
        '</article>'
      );
    }
    h += '<article class="spcard' + (allDone ? ' done' : '') + '">';
    if (title || tags)
      h +=
        '<div class="sphead"><b>' +
        esc(title) +
        '</b>' +
        tags +
        '<span class="grow"></span>' +
        (multi
          ? '<button class="icon sm" data-act="sp-fold" data-id="' +
            g.id +
            '" aria-expanded="true" aria-label="' +
            tt('收起') +
            '">&#8964;</button>'
          : '') +
        '<button class="btn sm ghost" data-act="sp-edit" data-id="' +
        g.id +
        tt('" aria-label="修改这组特别任务">修改</button><button class="icon sm" data-act="sp-del" data-id="') +
        g.id +
        tt('" aria-label="删除这组特别任务">&times;</button></div>');
    g.items.forEach(x => {
      const running = S.timer && S.timer.taskId === x.id,
        sec = (x.sec || 0) + (running ? liveExtra(now) : 0);
      const xd = L.specialDone(g, x, now),
        rw = L.specialReward(g, x, now);
      let gapNote = '';
      if (L.isLimited(g) && !xd && started && now <= L.dueMs(g))
        gapNote += '<div class="small muted">' + tt('准时完成再多 ') + L.ONTIME_TIX + tt(' 张券') + '</div>';
      if (g.repeat === 'gap' && !xd) {
        const gd = L.specialGap(g, now);
        gapNote =
          '<div class="small muted">' +
          (gd === null
            ? tt('还没有完成记录，这次按较多的奖励')
            : tt('距上次完成 ') + gd + tt(' 天') + (gd <= g.gapDays ? tt('，在 ') + g.gapDays + tt(' 天之内，奖励更多') : '')) +
          '</div>';
      }
      h +=
        '<div class="spitem' +
        (xd ? ' done' : '') +
        '"><div class="grow"><div class="spname">' +
        esc(x.name) +
        '</div>' +
        (x.cond ? tt('<div class="small muted">条件：') + esc(x.cond) + '</div>' : '') +
        gapNote +
        (x.steps && x.steps.length
          ? '<div class="spsteps">' +
            x.steps
              .map((st, si) => {
                const sd = L.stepDone(g, st, now);
                return (
                  '<button class="spstep' +
                  (sd ? ' on' : '') +
                  '" data-act="sp-step" data-g="' +
                  g.id +
                  '" data-i="' +
                  x.id +
                  '" data-s="' +
                  si +
                  '"' +
                  (xd || !started ? ' disabled' : '') +
                  ' aria-pressed="' +
                  sd +
                  '"><span class="box">' +
                  (sd ? '&#10003;' : '') +
                  '</span>' +
                  esc(st.name) +
                  '</button>'
                );
              })
              .join('') +
            '</div>'
          : '') +
        (sec >= 60 ? tt('<div class="small muted">已学 <strong class="num">') + Math.floor(sec / 60) + tt('</strong> 分钟</div>') : '') +
        '</div><span class="spreward num">' +
        (g.repeat === 'gap' && xd ? '' : rewardText(rw.min, rw.tix, rw.yen)) +
        '</span>' +
        (xd
          ? '<span class="tag ok">' + (g.repeat ? tt('今天已完成') : tt('已完成')) + '</span>'
          : !started
            ? ''
            : (running
                ? tt('<button class="btn sm" data-act="ov-open">计时中</button>')
                : '<button class="btn sm ghost" data-act="sp-start" data-i="' +
                  x.id +
                  '"' +
                  (S.timer ? ' disabled' : '') +
                  tt('>开始</button>')) +
              '<button class="btn sm primary" data-act="sp-done" data-g="' +
              g.id +
              '" data-i="' +
              x.id +
              '"' +
              (L.stepsLeft(g, x, now) ? ' disabled' : '') +
              tt('>完成</button>')) +
        (!title && !tags
          ? '<button class="btn sm ghost" data-act="sp-edit" data-id="' +
            g.id +
            tt('" aria-label="修改这个特别任务">修改</button><button class="icon sm" data-act="sp-del" data-id="') +
            g.id +
            tt('" aria-label="删除这个特别任务">&times;</button>')
          : '') +
        '</div>';
    });
    const bGot = g.repeat === 'daily' ? g.bonusDay === today : g.bonusDone;
    if (multi && (g.bonusMin || g.bonusTix))
      h +=
        '<div class="spbonus small' +
        (bGot ? ' got' : '') +
        '">' +
        (g.repeat ? tt('每天') : '') +
        tt('全部完成再 <b class="num">') +
        rewardText(g.bonusMin, g.bonusTix, g.bonusYen) +
        '</b>' +
        (bGot ? tt('　已领取') : '') +
        '</div>';
    h += '</article>';
    return h;
  }
  function specialsHtml(now) {
    const list = (S.specials || []).filter(g => L.specialVisible(g, now)),
      open = !collapsed.special;
    let h =
      tt('<section class="group" data-g="special"><div class="ghead"><h2>特别任务</h2><span class="meta">') +
      '</span>' +
      '<button class="icon" data-act="collapse" data-g="special" aria-label="' +
      (open ? tt('收起') : tt('展开')) +
      tt('特别任务">') +
      (open ? '&#8964;' : '&#8250;') +
      '</button>' +
      tt('<button class="icon" data-act="sp-add" aria-label="新建特别任务">+</button></div>');
    if (open) {
      const spAdds = (S.scheduled || []).filter(q => q.type === 'sp-add');
      if (!list.length && !spAdds.length)
        h += tt('<p class="muted small" style="margin:0 0 0 16px">想给自己定一件额外的事？点右边的 + 新建，完成后直接拿奖励。</p>');
      h += spAdds
        .map(
          q =>
            '<p class="small muted qadd">' +
            tt('# 加入：').replace('#', mdLabel(q.at)) +
            esc(q.data.spec.name || q.data.spec.items.map(i => i.name).join(tt('、'))) +
            '</p>'
        )
        .join('');
      const cardFor = g => spCard(g, now);
      // 分类：每天（每天重复、按间隔）/ 待办（一次性）/ 长期（进度任务）；没做完的在上面、按日期排，今天做完的收在最下面
      const cat = g => (L.isProgress(g) ? 'long' : g.repeat ? 'daily' : 'todo');
      const doneNow = g => (L.isProgress(g) ? L.progDone(g) : L.specialStarted(g, now) && g.items.every(x => L.specialDone(g, x, now)));
      const dkey = g => (L.isProgress(g) ? g.due : !g.repeat && g.date) || '9999-99-99';
      const shown = list.map((g, i) => ({ g, i })).filter(o => cat(o.g) === spFilter);
      const todo = shown
        .filter(o => !doneNow(o.g))
        .sort((a, b) => (spFilter === 'long' ? a.i - b.i : dkey(a.g) < dkey(b.g) ? -1 : dkey(a.g) > dkey(b.g) ? 1 : a.i - b.i));
      const fin = shown.filter(o => doneNow(o.g));
      if (list.length)
        h +=
          '<div class="segctl spfilter" role="tablist">' +
          [
            ['daily', '每天'],
            ['todo', '待办'],
            ['long', '长期'],
          ]
            .map(
              ([k, l]) =>
                '<button role="tab" data-act="sp-filter" data-f="' +
                k +
                '" aria-pressed="' +
                (spFilter === k) +
                '">' +
                tt(l).trim() +
                '</button>'
            )
            .join('') +
          '</div>';
      todo.forEach(o => {
        h += cardFor(o.g);
      });
      if (list.length && !todo.length && !(spFilter === 'long' && fin.length))
        h += '<p class="muted small" style="margin:0 0 0 16px">' + tt('这一类现在没有要做的。') + '</p>';
      if (fin.length && spFilter === 'long')
        h += fin.map(o => cardFor(o.g)).join(''); // 做完的长期任务继续留在列表里
      else if (fin.length)
        h +=
          '<details class="spfin" data-fold="spfin"' +
          (foldOpen.spfin ? ' open' : '') +
          '><summary class="small muted">' +
          tt('今天完成了 # 项').replace('#', fin.length) +
          '</summary>' +
          fin.map(o => cardFor(o.g)).join('') +
          '</details>';
    }
    return h + '</section>';
  }
  /* ---------- 进度型特别任务：列表卡片、详细页 ---------- */
  const daysTo = (k, now) => Math.round((Date.parse(k) - Date.parse(L.dayKey(now))) / 86400000);
  function progLeftText(g) {
    return g.mode === 'count' ? g.total - g.cur : g.items.filter(x => !x.done).length;
  }
  // 截止日期一行：还剩几天、每天大概多少；过了只写"慢慢来"
  function dueLine(g, now) {
    if (!g.due || L.progDone(g)) return '';
    const d = daysTo(g.due, now);
    if (d < 0) return tt('截止日期 # 已过，慢慢来就好。').replace('#', mdLabel(g.due));
    const left = progLeftText(g),
      per = Math.ceil(left / (d + 1)),
      unit = g.mode === 'count' ? g.unit : g.unit || tt('条');
    return (
      tt('截止 #').replace('#', mdLabel(g.due)) +
      ' · ' +
      (d === 0 ? tt('今天截止') : tt('还剩 # 天').replace('#', d)) +
      (left > 0 ? ' · ' + tt('每天约 # 就能完成').replace('#', per + ' ' + unit) : '')
    );
  }
  function progSummary(g) {
    if (g.mode === 'count') {
      const cm = g.marks.find(m => !m.doneAt);
      return g.cur + ' / ' + g.total + ' ' + esc(g.unit) + (cm && g.cur > 0 ? ' · ' + tt('正在读 #').replace('#', esc(cm.name)) : '');
    }
    const n = g.items.filter(x => x.done).length,
      nx = g.items.find(x => !x.done);
    return n + ' / ' + g.items.length + (nx ? ' · ' + tt('下一个：') + esc(nx.name) : '');
  }
  const progPct = g =>
    Math.round(100 * (g.mode === 'count' ? g.cur / g.total : g.items.filter(x => x.done).length / Math.max(1, g.items.length)));
  function progCardHtml(g, now) {
    const started = L.specialStarted(g, now),
      done = L.progDone(g);
    let tags = ' <span class="tag">' + tt('进度') + '</span>';
    if (!started) tags += ' <span class="tag">' + tt('从#开始').replace('#', mdLabel(g.date)) + '</span>';
    if (done) tags += tt(' <span class="tag ok">已完成</span>');
    queued('sp-edit', 'gid', g.id).forEach(q => {
      tags += ' <span class="tag">' + tt('# 修改').replace('#', mdLabel(q.at)) + '</span>';
    });
    queued('sp-del', 'gid', g.id).forEach(q => {
      tags += ' <span class="tag">' + tt('# 删除').replace('#', mdLabel(q.at)) + '</span>';
    });
    const due = dueLine(g, now),
      canGo = started && !done;
    return (
      '<article class="spcard prog' +
      (done ? ' done' : '') +
      '"' +
      (!done && spFilter === 'long' ? ' data-sort="sp" data-id="' + g.id + '" data-sg="sp-long"' : '') +
      '><div class="sphead"><b>' +
      esc(g.name) +
      '</b>' +
      tags +
      '<span class="grow"></span>' +
      '<button class="icon sm" data-act="pg-open" data-id="' +
      g.id +
      '" aria-label="' +
      tt('更多') +
      '">&#8943;</button></div>' +
      '<div class="progbar"><span style="width:' +
      progPct(g) +
      '%"></span></div>' +
      '<div class="row spread"><span class="num small">' +
      progSummary(g) +
      (due ? ' <span class="muted">· ' + due + '</span>' : '') +
      '</span>' +
      (canGo
        ? '<button class="btn primary sm" data-act="pg-next" data-id="' +
          g.id +
          '"' +
          (S.timer ? '' : '') +
          '>' +
          tt('推进一格') +
          '</button>'
        : '') +
      '</div>' +
      (done && g.doneAt
        ? '<div class="small" style="color:var(--ok)">' + tt('# 全部完成').replace('#', mdLabel(L.dayKey(g.doneAt))) + '</div>'
        : '') +
      '</article>'
    );
  }
  const timeNote = sec => (sec >= 60 ? tt('已用 ') + fmtMin(Math.floor(sec / 60)) : '');
  // 进度记录：每天推进了多少（最近 30 天有记录的日子，新的在上面）
  function progTimelineHtml(g) {
    const list = L.progTimeline(g);
    if (!list.length) return '';
    const max = Math.max(...list.map(x => x.n)),
      unit = g.mode === 'count' ? esc(g.unit) : tt(' 项');
    return (
      '<details class="progtl"><summary class="small">' +
      tt('进度记录') +
      tt('（') +
      list.length +
      tt(' 天）') +
      '</summary>' +
      list
        .slice(-30)
        .reverse()
        .map(
          x =>
            '<div class="tlrow small"><span class="num muted">' +
            +x.day.slice(5, 7) +
            '/' +
            +x.day.slice(8, 10) +
            '</span><span class="tlbar"><span style="width:' +
            Math.max(4, Math.round((x.n / max) * 100)) +
            '%"></span></span><span class="num">+' +
            x.n +
            unit +
            '</span></div>'
        )
        .join('') +
      '</details>'
    );
  }
  function progDetailHtml(m) {
    const g = (S.specials || []).find(x => x.id === m.gid);
    if (!g) return '';
    const now = Date.now(),
      started = L.specialStarted(g, now),
      done = L.progDone(g),
      due = dueLine(g, now),
      off = !started || done;
    let b =
      '<h3>' +
      esc(g.name) +
      '</h3><div class="progbar"><span style="width:' +
      progPct(g) +
      '%"></span></div>' +
      '<div class="row spread small"><span class="num">' +
      progSummary(g) +
      '</span><span class="num muted">' +
      progPct(g) +
      '%</span></div>' +
      (due ? '<p class="small muted" style="margin:0">' + due + '</p>' : '') +
      (L.progSec(g) >= 60
        ? '<p class="small muted" style="margin:0">' + tt('一共用了 ') + fmtMin(Math.floor(L.progSec(g) / 60)) + '</p>'
        : '') +
      (!started
        ? '<p class="small" style="margin:0;color:var(--brass-hi)">' +
          tt('从 # 开始，到时候才能记进度。').replace('#', mdLabel(g.date)) +
          '</p>'
        : '') +
      (done && g.doneAt
        ? '<p class="small" style="margin:0;color:var(--ok)">' + tt('# 全部完成').replace('#', mdLabel(L.dayKey(g.doneAt))) + '</p>'
        : '');
    if (g.mode === 'count') {
      const cells = L.progCells(g),
        run = S.timer && S.timer.taskId === g.id;
      if (!done)
        b +=
          '<div class="row"><span class="grow small muted">' +
          tt('想记下用了多久，可以点计时。') +
          '</span>' +
          (run
            ? '<button class="btn sm" data-act="ov-open">' + tt('计时中') + '</button>'
            : '<button class="btn ghost sm" data-act="pg-time" data-id="' +
              g.id +
              '"' +
              (off || S.timer ? ' disabled' : '') +
              '>' +
              tt('计时') +
              '</button>') +
          '</div>';
      b +=
        '<p class="small muted" style="margin:0">' +
        (g.stepMin || g.stepTix
          ? tt('每 # 一格，每格 ').replace('#', g.step + ' ' + esc(g.unit)) + rewardText(g.stepMin, g.stepTix, g.stepYen) + tt('。')
          : '') +
        tt('点一格表示读到这里，前面的格子会一起算。') +
        '</p><div class="cells">';
      for (let k = 1; k <= cells; k++) {
        const end = Math.min(k * g.step, g.total),
          ok = end <= g.cur,
          nextCell = !ok && k === g.paid + 1;
        b +=
          '<button class="cell' +
          (ok ? ' done' : '') +
          (nextCell ? ' next' : '') +
          '" data-act="pg-cell" data-id="' +
          g.id +
          '" data-to="' +
          end +
          '"' +
          (ok || off ? ' disabled' : '') +
          ' aria-label="' +
          tt('读到 #').replace('#', end + ' ' + esc(g.unit)) +
          '">' +
          (ok ? '&#10003;' : end) +
          '</button>';
      }
      b += '</div>';
      if (!off)
        b +=
          '<div class="row"><label class="field grow" style="margin:0">' +
          tt('或者直接填：读到第几') +
          esc(g.unit) +
          '<input type="number" inputmode="numeric" id="pg-to" min="' +
          (g.cur + 1) +
          '" max="' +
          g.total +
          '" placeholder="' +
          Math.min(g.total, g.cur + g.step) +
          '"></label><button class="btn" data-act="pg-jump" data-id="' +
          g.id +
          '" style="align-self:flex-end">' +
          tt('记下') +
          '</button></div><p class="small" id="merr" style="margin:0;color:var(--warn)"></p>';
      if (g.marks.length) {
        const cur = g.marks.find(x => !x.doneAt);
        b +=
          '<h3 style="font-size:15px;margin:4px 0 0">' +
          tt('章节') +
          '</h3>' +
          g.marks
            .map(
              x =>
                '<div class="progrow' +
                (x.doneAt ? ' done' : '') +
                (x === cur ? ' now' : '') +
                '"><span class="pmark">' +
                (x.doneAt ? '&#10003;' : x === cur ? '&#9656;' : '') +
                '</span><span class="grow">' +
                esc(x.name) +
                ' <span class="small muted">' +
                tt('到 #').replace('#', x.at + ' ' + esc(g.unit)) +
                '</span></span>' +
                '<span class="small num">' +
                (x.doneAt
                  ? mdLabel(L.dayKey(x.doneAt)) + tt(' 完成')
                  : x === cur && g.cur > 0
                    ? tt('正在读')
                    : rewardText(x.min, x.tix, x.yen)) +
                '</span></div>'
            )
            .join('');
      }
    } else {
      const nx = g.items.find(x => !x.done),
        tmr = S.timer;
      b += g.items
        .map(x => {
          const run = tmr && tmr.taskId === x.id,
            tm = timeNote(x.sec || 0);
          return (
            '<div class="progrow' +
            (x.done ? ' done' : '') +
            (x === nx ? ' now' : '') +
            '"><span class="pmark">' +
            (x.done ? '&#10003;' : x === nx ? '&#9656;' : '') +
            '</span><span class="grow">' +
            esc(x.name) +
            (x.note ? '<div class="small muted">' + esc(x.note) + '</div>' : '') +
            (tm ? '<div class="small muted">' + tm + '</div>' : '') +
            '</span>' +
            (x.done
              ? '<span class="small num">' + mdLabel(L.dayKey(x.doneAt)) + tt(' 完成') + '</span>'
              : '<span class="small num spreward">' +
                rewardText(x.min, x.tix, x.yen) +
                '</span>' +
                (run
                  ? '<button class="btn sm" data-act="ov-open">' + tt('计时中') + '</button>'
                  : '<button class="btn ghost sm" data-act="pg-time" data-id="' +
                    g.id +
                    '" data-i="' +
                    x.id +
                    '"' +
                    (off || tmr ? ' disabled' : '') +
                    '>' +
                    tt('计时') +
                    '</button>') +
                '<button class="btn sm" data-act="pg-tick" data-id="' +
                g.id +
                '" data-i="' +
                x.id +
                '"' +
                (off ? ' disabled' : '') +
                '>' +
                tt('完成') +
                '</button>') +
            '</div>'
          );
        })
        .join('');
    }
    if (g.bonusMin || g.bonusTix || g.bonusYen)
      b +=
        '<div class="spbonus small' +
        (g.bonusDone ? ' got' : '') +
        '">' +
        tt('全部完成再 <b class="num">') +
        rewardText(g.bonusMin, g.bonusTix, g.bonusYen) +
        '</b>' +
        (g.bonusDone ? tt('　已领取') : '') +
        '</div>';
    b += progTimelineHtml(g);
    return (
      b +
      '<div class="row"><button class="btn ghost" data-act="m-close">' +
      tt('关闭') +
      '</button><span class="grow"></span><button class="btn ghost sm" data-act="sp-edit" data-id="' +
      g.id +
      '">' +
      tt('修改') +
      '</button><button class="btn ghost sm" data-act="sp-del" data-id="' +
      g.id +
      '">' +
      tt('删除') +
      '</button></div>'
    );
  }
  // 进度更新前的预览：在一份拷贝上算一遍，看会拿到多少
  function progPreview(prog) {
    const c = JSON.parse(JSON.stringify(S)),
      now = Date.now();
    const ev = prog.to != null ? L.progressAdvance(c, prog.gid, prog.to, now) : L.progressTick(c, prog.gid, prog.iid, now);
    return ev.reduce((a, e) => ({ min: a.min + e.min, tix: a.tix + e.tix, yen: a.yen + (e.yen || 0) }), { min: 0, tix: 0, yen: 0 });
  }

  /* ---------- 进度型特别任务：新建 / 修改表单 ---------- */
  const PG_FORMATS = ['第 # 章', '第 # 节课', '第 # 课', '第 # 单元'];
  function progFormHtml(d, typeSel) {
    const p = d.p,
      cnt = p.mode !== 'items';
    let b =
      '<label class="field">' +
      tt('名称') +
      '<input type="text" id="pg-name" maxlength="40" placeholder="' +
      tt('比如：基本情报教材') +
      '" value="' +
      esc(p.name) +
      '"></label>' +
      '<div class="segctl"' +
      (d.lockMode ? ' style="display:none"' : '') +
      '><button data-act="sp-pmode" data-m="count" aria-pressed="' +
      cnt +
      '">' +
      tt('按数量（页、题）') +
      '</button><button data-act="sp-pmode" data-m="items" aria-pressed="' +
      !cnt +
      '">' +
      tt('按条目（章、课）') +
      '</button></div>';
    if (cnt) {
      b +=
        '<div class="grid2"><label class="field">' +
        tt('单位') +
        '<input type="text" id="pg-unit" maxlength="6" value="' +
        esc(p.unit) +
        '"></label><label class="field">' +
        tt('一共多少') +
        '<input type="number" inputmode="numeric" min="1" id="pg-total" placeholder="300" value="' +
        esc(p.total) +
        '"></label></div>' +
        '<div class="grid2"><label class="field">' +
        tt('每多少算一格') +
        '<input type="number" inputmode="numeric" min="1" id="pg-step" placeholder="10" value="' +
        esc(p.step) +
        '"></label><label class="field">' +
        tt('每格奖励（可不填）') +
        '<input type="number" inputmode="numeric" min="0" id="pg-sa" placeholder="1" value="' +
        esc(p.sa) +
        '"></label></div>' +
        '<div class="inline2"><label class="field">' +
        tt('每格奖励单位') +
        typeSel('pg-st', p.st, true) +
        '</label></div>' +
        '<h3 style="font-size:15px;margin:4px 0 0">' +
        tt('章节奖励（可不填）') +
        '</h3><p class="small muted" style="margin:-6px 0 0">' +
        tt('读到这一章的最后一页时，额外给奖励。') +
        '</p>';
      p.marks.forEach((x, i) => {
        b +=
          '<div class="spedit"><div class="row spread"><b class="small">' +
          tt('第 # 项').replace('#', i + 1) +
          '</b><button class="btn ghost sm" data-act="pg-mrm" data-i="' +
          i +
          '">' +
          tt('删掉这一项') +
          '</button></div>' +
          '<div class="grid2"><label class="field">' +
          tt('章节名') +
          '<input type="text" id="pg-mn' +
          i +
          '" maxlength="30" placeholder="' +
          tt('第 1 章') +
          '" value="' +
          esc(x.name) +
          '"></label><label class="field">' +
          tt('到第几结束') +
          '<input type="number" inputmode="numeric" min="1" id="pg-ma' +
          i +
          '" placeholder="30" value="' +
          esc(x.at) +
          '"></label></div>' +
          '<div class="inline2"><label class="field">' +
          tt('奖励') +
          '<input type="number" inputmode="numeric" min="1" id="pg-mr' +
          i +
          '" placeholder="20" value="' +
          esc(x.amt) +
          '"></label><label class="field">' +
          tt('单位') +
          typeSel('pg-mt' + i, x.type) +
          '</label></div></div>';
      });
      b += '<button class="btn" data-act="pg-madd">' + tt('+ 加一个章节') + '</button>';
    } else {
      b +=
        '<div class="spedit"><b class="small">' +
        tt('快速生成') +
        '</b><div class="grid2"><label class="field">' +
        tt('一共几条') +
        '<input type="number" inputmode="numeric" min="1" max="200" id="pg-gn" placeholder="10" value="' +
        esc(p.gn) +
        '"></label><label class="field">' +
        tt('名称格式') +
        '<select id="pg-gf">' +
        PG_FORMATS.map(
          f => '<option value="' + f + '"' + (p.gf === f ? ' selected' : '') + '>' + tt(f).replace('#', 'N') + '</option>'
        ).join('') +
        '</select></label></div>' +
        '<div class="inline2"><label class="field">' +
        tt('每条奖励') +
        '<input type="number" inputmode="numeric" min="1" id="pg-ga" placeholder="20" value="' +
        esc(p.ga) +
        '"></label><label class="field">' +
        tt('单位') +
        typeSel('pg-gt', p.gt, true) +
        '</label></div>' +
        '<button class="btn sm" data-act="pg-gen">' +
        tt('生成') +
        '</button></div>';
      p.items.forEach((x, i) => {
        b +=
          '<div class="spedit"><div class="row spread"><b class="small">' +
          tt('第 # 项').replace('#', i + 1) +
          '</b>' +
          (x.done
            ? '<span class="tag ok">' + tt('已完成') + '</span>'
            : '<button class="btn ghost sm" data-act="pg-irm" data-i="' + i + '">' + tt('删掉这一项') + '</button>') +
          '</div>' +
          '<label class="field">' +
          tt('名称') +
          '<input type="text" id="pg-in' +
          i +
          '" maxlength="30" value="' +
          esc(x.name) +
          '"></label>' +
          '<label class="field">' +
          tt('子标题 / 备注（可不填）') +
          '<input type="text" id="pg-inote' +
          i +
          '" maxlength="40" placeholder="' +
          tt('比如：国民所得の概念') +
          '" value="' +
          esc(x.note || '') +
          '"></label>' +
          '<div class="inline2"><label class="field">' +
          tt('奖励') +
          '<input type="number" inputmode="numeric" min="1" id="pg-ir' +
          i +
          '" value="' +
          esc(x.amt) +
          '"></label><label class="field">' +
          tt('单位') +
          typeSel('pg-it' + i, x.type, true) +
          '</label></div></div>';
      });
      b += '<button class="btn" data-act="pg-iadd">' + tt('+ 再加一项') + '</button>';
    }
    b +=
      '<div class="inline2"><label class="field">' +
      tt('全部完成的额外奖励（可不填）') +
      '<input type="number" inputmode="numeric" min="0" id="pg-bonus" placeholder="60" value="' +
      esc(p.bonus) +
      '"></label><label class="field">' +
      tt('单位') +
      typeSel('pg-btype', p.btype, true) +
      '</label></div>' +
      '<div class="grid2"><label class="field">' +
      tt('开始日期（可不填）') +
      '<input type="date" id="pg-start" value="' +
      esc(p.start) +
      '"></label><label class="field">' +
      tt('截止日期（可不填）') +
      '<input type="date" id="pg-due" value="' +
      esc(p.due) +
      '"></label></div>' +
      '<p class="small muted" style="margin:-4px 0 0">' +
      tt('截止日期只用来提醒进度：会显示还剩几天、每天大概要做多少。过了也不扣东西，任务也不会消失。') +
      '</p>';
    return b;
  }
  function progDraftRead(d) {
    const p = d.p,
      v = id => {
        const e = $('#' + id);
        return e ? e.value : '';
      };
    p.name = v('pg-name');
    p.bonus = v('pg-bonus');
    p.btype = v('pg-btype') || 'min';
    p.start = v('pg-start');
    p.due = v('pg-due');
    if (p.mode !== 'items') {
      p.unit = v('pg-unit');
      p.total = v('pg-total');
      p.step = v('pg-step');
      p.sa = v('pg-sa');
      p.st = v('pg-st') || 'tix';
      p.marks = p.marks.map((x, i) => ({
        id: x.id,
        name: v('pg-mn' + i),
        at: v('pg-ma' + i),
        amt: v('pg-mr' + i),
        type: v('pg-mt' + i) || 'min',
      }));
    } else {
      p.gn = v('pg-gn');
      p.gf = v('pg-gf') || PG_FORMATS[0];
      p.ga = v('pg-ga');
      p.gt = v('pg-gt') || 'min';
      p.items = p.items.map((x, i) => ({
        id: x.id,
        done: x.done,
        name: v('pg-in' + i),
        note: v('pg-inote' + i),
        amt: v('pg-ir' + i),
        type: v('pg-it' + i) || 'min',
      }));
    }
  }
  // 检查并整理成规则用的格式；有问题返回 null 并在 err 里提示
  function progSpec(d, err) {
    const p = d.p,
      num = x => Math.round(Number(x)),
      rw = (amt, type) => ({
        min: type === 'tix' || type === 'yen' ? 0 : amt,
        tix: type === 'tix' ? amt : 0,
        yen: type === 'yen' ? amt : 0,
      });
    const name = p.name.trim();
    if (!name) {
      err.textContent = tt('请给这个任务起个名字。');
      return null;
    }
    if (p.start && p.due && p.due < p.start) {
      err.textContent = tt('截止日期不能早于开始日期。');
      return null;
    }
    const bonus = Math.max(0, num(p.bonus) || 0);
    const spec = {
      kind: 'progress',
      mode: p.mode === 'items' ? 'items' : 'count',
      name,
      date: p.start || null,
      due: p.due || null,
      bonusMin: rw(bonus, p.btype).min,
      bonusTix: rw(bonus, p.btype).tix,
      bonusYen: rw(bonus, p.btype).yen,
      marks: [],
      items: [],
    };
    if (spec.mode === 'count') {
      const total = num(p.total),
        step = num(p.step),
        sa = Math.max(0, num(p.sa) || 0);
      if (!(total > 0)) {
        err.textContent = tt('"一共多少"要填大于 0 的数字。');
        return null;
      }
      if (!(step > 0)) {
        err.textContent = tt('"每多少算一格"要填大于 0 的数字。');
        return null;
      }
      if (Math.ceil(total / step) > 300) {
        err.textContent = tt('格子太多了（超过 300 格），把"每多少算一格"填大一点。');
        return null;
      }
      Object.assign(spec, {
        unit: p.unit.trim() || tt('页'),
        total,
        step,
        stepMin: rw(sa, p.st).min,
        stepTix: rw(sa, p.st).tix,
        stepYen: rw(sa, p.st).yen,
      });
      for (let i = 0; i < p.marks.length; i++) {
        const x = p.marks[i],
          at = num(x.at),
          amt = num(x.amt);
        if (!x.name.trim()) {
          err.textContent = tt('第 # 个章节还没写名字。').replace('#', i + 1);
          return null;
        }
        if (!(at > 0 && at <= total)) {
          err.textContent = tt('第 # 个章节的结束位置要在 1 到总数之间。').replace('#', i + 1);
          return null;
        }
        if (!(amt > 0)) {
          err.textContent = tt('第 # 个章节的奖励要填大于 0 的数字。').replace('#', i + 1);
          return null;
        }
        spec.marks.push(Object.assign({ id: x.id, name: x.name.trim(), at }, rw(amt, x.type)));
      }
      if (!sa && !spec.marks.length && !bonus) {
        err.textContent = tt('至少填一种奖励：每格奖励、章节奖励或全部完成的奖励。');
        return null;
      }
    } else {
      if (!p.items.length) {
        err.textContent = tt('至少要有一条。可以用上面的"快速生成"。');
        return null;
      }
      for (let i = 0; i < p.items.length; i++) {
        const x = p.items[i],
          amt = num(x.amt);
        if (!x.name.trim()) {
          err.textContent = tt('第 ') + (i + 1) + tt(' 项还没写要做的事。');
          return null;
        }
        if (!(amt > 0)) {
          err.textContent = tt('第 ') + (i + 1) + tt(' 项的奖励要填大于 0 的数字。');
          return null;
        }
        spec.items.push(Object.assign({ id: x.id, name: x.name.trim(), note: (x.note || '').trim() }, rw(amt, x.type)));
      }
      spec.unit = '';
    }
    return spec;
  }
  const newProgDraft = () => ({
    name: '',
    mode: 'count',
    unit: tt('页'),
    total: '',
    step: '10',
    sa: '',
    st: 'tix',
    marks: [],
    items: [],
    gn: '',
    gf: PG_FORMATS[0],
    ga: '',
    gt: 'min',
    bonus: '',
    btype: 'min',
    start: '',
    due: '',
  });
  function progDraftFrom(g) {
    const amt = (min, tix, y) => String(y || tix || min || ''),
      typ = (min, tix, y) => (y ? 'yen' : tix ? 'tix' : 'min');
    return {
      name: g.name,
      mode: g.mode,
      unit: g.unit || tt('页'),
      total: String(g.total || ''),
      step: String(g.step || ''),
      sa: amt(g.stepMin, g.stepTix, g.stepYen),
      st: g.stepYen ? 'yen' : g.stepMin ? 'min' : 'tix',
      marks: g.marks.map(x => ({ id: x.id, name: x.name, at: String(x.at), amt: amt(x.min, x.tix), type: typ(x.min, x.tix) })),
      items: g.items.map(x => ({
        id: x.id,
        done: x.done,
        name: x.name,
        note: x.note || '',
        amt: amt(x.min, x.tix, x.yen),
        type: typ(x.min, x.tix, x.yen),
      })),
      gn: '',
      gf: PG_FORMATS[0],
      ga: '',
      gt: 'min',
      bonus: amt(g.bonusMin, g.bonusTix, g.bonusYen),
      btype: typ(g.bonusMin, g.bonusTix, g.bonusYen),
      start: g.date || '',
      due: g.due || '',
    };
  }

  function progIt(g, prog) {
    if (prog.to != null) return { name: g.name + ' · ' + tt('读到 #').replace('#', prog.to + ' ' + g.unit), cond: '' };
    const it = g.items.find(x => x.id === prog.iid);
    return it ? { name: g.name + ' · ' + it.name, cond: '' } : null;
  }
  function progSave() {
    const d = modal.draft,
      err = $('#merr'),
      spec = progSpec(d, err);
    if (!spec) return;
    const eg = modal.editId ? (S.specials || []).find(x => x.id === modal.editId) : null;
    if (modal.editId && !eg) {
      closeModal();
      return;
    }
    const w = readWhen(err);
    if (!w) return;
    if (w.at) {
      if (eg) act(tt('修改特别任务：') + spec.name, () => L.schedule(S, w.at, 'sp-edit', { gid: eg.id, spec }, Date.now()));
      else act(tt('新建特别任务') + tt('：') + spec.name, () => L.schedule(S, w.at, 'sp-add', { spec }, Date.now()));
      collapsed.special = false;
      save();
      closeModal();
      toastUndo(queuedNote(w.at));
      return;
    }
    if (eg) {
      act(tt('修改特别任务：') + spec.name, () => L.updateSpecial(S, eg.id, spec, Date.now()));
      save();
      closeModal();
      toastUndo(tt('已保存修改。'));
      return;
    }
    act(tt('新建特别任务') + tt('：') + spec.name, () => L.newSpecial(S, spec, Date.now()));
    collapsed.special = false;
    save();
    closeModal();
    toastUndo(tt('特别任务建好了。'));
  }
  const kindSeg = m =>
    m.editId
      ? ''
      : '<div class="segctl"><button data-act="sp-kind" data-k="normal" aria-pressed="' +
        (m.draft.kind !== 'progress') +
        '">' +
        tt('普通任务') +
        '</button><button data-act="sp-kind" data-k="progress" aria-pressed="' +
        (m.draft.kind === 'progress') +
        '">' +
        tt('进度（书、课程）') +
        '</button></div>';

  function spDraftRead() {
    const m = modal;
    if (!m || m.type !== 'sp-new') return;
    if (m.draft.kind === 'progress') {
      progDraftRead(m.draft);
      const wr0 = whenRaw();
      m.draft.when = wr0.sel;
      m.draft.whenDate = wr0.date;
      return;
    }
    m.draft.name = $('#sp-name').value;
    m.draft.date = $('#sp-date').value;
    m.draft.dueTime = ($('#sp-due') || {}).value || '';
    m.draft.repeat = $('#sp-rep').checked;
    const wr = whenRaw();
    m.draft.when = wr.sel;
    m.draft.whenDate = wr.date;
    m.draft.gap = $('#sp-gap').checked;
    m.draft.gapDays = $('#sp-gd').value;
    m.draft.gapAmt = $('#sp-ga').value;
    m.draft.gapType = $('#sp-gt').value;
    m.draft.bonus = $('#sp-bonus').value;
    m.draft.bonusType = $('#sp-btype').value;
    m.draft.items = m.draft.items.map((it, i) => ({
      name: $('#sp-n' + i).value,
      amt: $('#sp-a' + i).value,
      type: $('#sp-t' + i).value,
      cond: $('#sp-c' + i).value,
      showCond: it.showCond || !!$('#sp-c' + i).value,
      steps: ($('#sp-s' + i) || {}).value || '',
      id: it.id,
    }));
  }
  function spNewHtml(m) {
    const d = m.draft,
      typeSel = (id, v, yenOk) =>
        '<select id="' +
        id +
        '"><option value="min"' +
        (v !== 'tix' && v !== 'yen' ? ' selected' : '') +
        tt('>分钟</option><option value="tix"') +
        (v === 'tix' ? ' selected' : '') +
        tt('>抽奖券</option>') +
        (yenOk && (L.moneyCfg(S).on || v === 'yen')
          ? '<option value="yen"' + (v === 'yen' ? ' selected' : '') + tt('>日元</option>')
          : '') +
        '</select>';
    if (d.kind === 'progress')
      return (
        '<h3>' +
        (m.editId ? tt('修改特别任务') : tt('新建特别任务')) +
        '</h3>' +
        kindSeg(m) +
        progFormHtml(d, typeSel) +
        whenHtml(d.when, d.whenDate) +
        '<p class="small" id="merr" style="margin:0;color:var(--warn)"></p><div class="row"><button class="btn primary" data-act="sp-save">' +
        (m.editId ? tt('保存修改') : tt('建好了')) +
        '</button><button class="btn ghost" data-act="m-close">' +
        tt('取消') +
        '</button></div>'
      );
    let b =
      '<h3>' +
      (m.editId ? tt('修改特别任务') : tt('新建特别任务')) +
      '</h3>' +
      kindSeg(m) +
      '<p class="small muted" style="margin:0">' +
      (m.editId
        ? tt('改完点"保存修改"。已经完成的状态和领到的奖励不会变。')
        : tt('自己定一件或几件想做的事，完成后直接拿奖励。奖励多少由你决定。')) +
      '</p>' +
      tt(
        '<div class="grid2"><label class="field">组名（可不填）<input type="text" id="sp-name" maxlength="30" placeholder="比如：11/19 特别任务" value="'
      ) +
      esc(d.name) +
      '"></label>' +
      tt('<label class="field">日期（可不填）<input type="date" id="sp-date" value="') +
      esc(d.date) +
      '"></label></div>' +
      tt('<label class="field">限时：几点前完成（可不填，要配合今天的日期）<input type="time" id="sp-due" value="') +
      esc(d.dueTime || '') +
      tt(
        '"></label><p class="small muted" style="margin:-4px 0 0">填了会显示倒计时，准时完成多拿 1 张券。不能和「每天重复」「按间隔天数」一起用。</p>'
      ) +
      '<label class="check"><input type="checkbox" id="sp-rep"' +
      (d.repeat ? ' checked' : '') +
      tt('>每天重复（比如整理书桌，每天都能完成一次）</label>') +
      tt(
        '<p class="small muted" style="margin:-4px 0 0">不重复时：填了日期，只在那一天显示，过了自动收起，不扣任何东西；不填就一直留到完成。<br>每天重复时：日期表示从哪天开始，不填就从今天开始。</p>'
      ) +
      '<label class="check"><input type="checkbox" id="sp-gap"' +
      (d.gap ? ' checked' : '') +
      tt('>按间隔天数给奖励（比如定期整理房间：越及时，奖励越多）</label>') +
      tt(
        '<div class="inline2"><label class="field">几天之内完成算"及时"<input type="number" inputmode="numeric" min="1" id="sp-gd" placeholder="3" value="'
      ) +
      esc(d.gapDays || '') +
      tt(
        '"></label><label class="field">及时完成的奖励<input type="number" inputmode="numeric" min="1" id="sp-ga" placeholder="60" value="'
      ) +
      esc(d.gapAmt || '') +
      '"></label></div>' +
      tt('<div class="inline2"><label class="field">单位') +
      typeSel('sp-gt', d.gapType) +
      '</label></div>' +
      tt(
        '<p class="small muted" style="margin:-4px 0 0">选了这一项：只能有一项任务，每天最多完成一次。下面第 1 项的奖励是"超过这个天数"时拿的，在天数之内完成拿这里填的。第一次完成按"及时"算。不管隔多久，都不会扣东西。</p>'
      );
    d.items.forEach((it, i) => {
      b +=
        '<div class="spedit"><div class="row spread"><b class="small">' +
        tt('第 # 项').replace('#', i + 1) +
        '</b>' +
        (d.items.length > 1 ? '<button class="btn ghost sm" data-act="sp-rm" data-i="' + i + tt('">删掉这一项</button>') : '') +
        '</div>' +
        tt('<label class="field">要做的事<input type="text" id="sp-n') +
        i +
        tt('" maxlength="40" placeholder="比如：完成一份作业" value="') +
        esc(it.name) +
        '"></label>' +
        tt('<div class="inline2"><label class="field">奖励<input type="number" inputmode="numeric" min="1" id="sp-a') +
        i +
        '" placeholder="40" value="' +
        esc(it.amt) +
        tt('"></label><label class="field">单位') +
        typeSel('sp-t' + i, it.type, true) +
        '</label></div>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap;align-items:center"><span class="small muted">' +
        tt('档位') +
        '</span>' +
        Object.keys(L.TIERS)
          .map(
            k =>
              '<button class="btn ghost sm" data-act="sp-tier" data-i="' +
              i +
              '" data-k="' +
              k +
              '">' +
              (k === 'BOSS' ? 'BOSS' : tt(k)) +
              ' ' +
              L.TIERS[k] +
              tt('张券') +
              '</button>'
          )
          .join('') +
        '</div>' +
        tt('<label class="field">步骤（可不填，每行一个，全部勾完才能点完成）<textarea id="sp-s') +
        i +
        '" rows="3" maxlength="500" placeholder="查资料&#10;写初稿&#10;改稿" style="width:100%">' +
        esc(it.steps || '') +
        '</textarea></label>' +
        (it.showCond
          ? tt('<label class="field">领取条件（确认完成时会提醒你）<input type="text" id="sp-c') +
            i +
            tt('" maxlength="60" placeholder="比如：完成后收拾好桌面" value="') +
            esc(it.cond) +
            '"></label>'
          : '<input type="hidden" id="sp-c' +
            i +
            '" value=""><button class="btn ghost sm" data-act="sp-cond" data-i="' +
            i +
            tt('">+ 加一个领取条件（可选）</button>')) +
        '</div>';
    });
    b += tt('<button class="btn" data-act="sp-more">+ 再加一项</button>');
    if (d.items.length > 1)
      b +=
        tt(
          '<div class="inline2"><label class="field">全部完成的额外奖励（可不填）<input type="number" inputmode="numeric" min="0" id="sp-bonus" placeholder="20" value="'
        ) +
        esc(d.bonus) +
        tt('"></label><label class="field">单位') +
        typeSel('sp-btype', d.bonusType, true) +
        '</label></div>';
    else
      b +=
        '<input type="hidden" id="sp-bonus" value="' +
        esc(d.bonus) +
        '"><input type="hidden" id="sp-btype" value="' +
        esc(d.bonusType || 'min') +
        '">';
    b += whenHtml(d.when, d.whenDate);
    b +=
      '<p class="small" id="merr" style="margin:0;color:var(--warn)"></p><div class="row"><button class="btn primary" data-act="sp-save">' +
      (m.editId ? tt('保存修改') : tt('建好了')) +
      tt('</button><button class="btn ghost" data-act="m-close">取消</button></div>');
    return b;
  }
  function spSave() {
    spDraftRead();
    if (modal.draft.kind === 'progress') return progSave();
    const d = modal.draft,
      err = $('#merr'),
      items = [];
    for (let i = 0; i < d.items.length; i++) {
      const it = d.items[i],
        name = it.name.trim(),
        amt = Math.round(Number(it.amt));
      if (!name) {
        err.textContent = tt('第 ') + (i + 1) + tt(' 项还没写要做的事。');
        return;
      }
      if (!(amt > 0)) {
        err.textContent = tt('第 ') + (i + 1) + tt(' 项的奖励要填大于 0 的数字。');
        return;
      }
      const steps = String(it.steps || '')
        .split(/\r?\n/)
        .map(x => x.trim())
        .filter(Boolean);
      if (steps.length > 12) {
        err.textContent = tt('第 ') + (i + 1) + tt(' 项的步骤最多 12 个。');
        return;
      }
      items.push({
        id: it.id,
        name,
        min: it.type === 'tix' || it.type === 'yen' ? 0 : amt,
        tix: it.type === 'tix' ? amt : 0,
        yen: it.type === 'yen' ? amt : 0,
        cond: (it.cond || '').trim(),
        steps,
      });
    }
    const bonus = Math.max(0, Math.round(Number(d.bonus) || 0));
    let gapDays = 0,
      gapAmt = 0;
    if (d.gap) {
      gapDays = Math.round(Number(d.gapDays));
      gapAmt = Math.round(Number(d.gapAmt));
      if (items.length > 1) {
        err.textContent = tt('按间隔天数给奖励，只能用在一项任务上。');
        return;
      }
      if (!(gapDays > 0)) {
        err.textContent = tt('"几天之内"要填大于 0 的数字。');
        return;
      }
      if (!(gapAmt > 0)) {
        err.textContent = tt('"及时完成的奖励"要填大于 0 的数字。');
        return;
      }
    }
    if (d.dueTime && (d.repeat || d.gap)) {
      err.textContent = tt('限时不能和「每天重复」「按间隔天数」一起用。');
      return;
    }
    const spec = {
      dueTime: d.dueTime || null,
      name: d.name.trim(),
      date: d.date || null,
      repeat: d.gap ? 'gap' : d.repeat ? 'daily' : null,
      gapDays,
      gapMin: d.gapType === 'tix' ? 0 : gapAmt,
      gapTix: d.gapType === 'tix' ? gapAmt : 0,
      items,
      bonusMin: d.bonusType === 'tix' || d.bonusType === 'yen' ? 0 : bonus,
      bonusTix: d.bonusType === 'tix' ? bonus : 0,
      bonusYen: d.bonusType === 'yen' ? bonus : 0,
    };
    const eg = modal.editId ? (S.specials || []).find(x => x.id === modal.editId) : null;
    if (modal.editId && !eg) {
      closeModal();
      return;
    }
    const w = readWhen(err);
    if (!w) return;
    if (w.at) {
      if (eg)
        act(tt('修改特别任务：') + (spec.name || items[0].name), () => L.schedule(S, w.at, 'sp-edit', { gid: eg.id, spec }, Date.now()));
      else act(tt('新建特别任务') + tt('：') + (spec.name || items[0].name), () => L.schedule(S, w.at, 'sp-add', { spec }, Date.now()));
      collapsed.special = false;
      save();
      closeModal();
      toastUndo(queuedNote(w.at));
      return;
    }
    if (spec.date && spec.date < L.dayKey(Date.now()) && !(eg && eg.date === spec.date)) {
      err.textContent = tt('这个日期已经过去了，选今天或以后的日子。');
      return;
    }
    if (eg) {
      const keep = items.map(x => x.id).filter(Boolean),
        gone = eg.items.filter(x => !keep.includes(x.id));
      if (S.timer && gone.some(x => x.id === S.timer.taskId)) {
        err.textContent = tt('「') + (S.timer.name || tt('这一项')) + tt('」正在计时，先结束计时再删掉它。');
        return;
      }
      act(tt('修改特别任务：') + (spec.name || items[0].name), () => L.updateSpecial(S, eg.id, spec, Date.now()));
      save();
      closeModal();
      toastUndo(tt('已保存修改。'));
      return;
    }
    act(tt('新建特别任务') + (spec.name ? tt('：') + spec.name : tt('：') + items[0].name), () => L.newSpecial(S, spec, Date.now()));
    collapsed.special = false;
    save();
    closeModal();
    toastUndo(tt('特别任务建好了。'));
  }
  // 第二步确认：再问一句，滑动到底才算完成
  function spConfirmHtml(m) {
    const g = S.specials.find(x => x.id === m.gid),
      it = g && (m.prog ? progIt(g, m.prog) : g.items.find(x => x.id === m.iid));
    if (!it) return '';
    if (m.step === 'done') {
      return (
        tt(
          '<div class="scrim legend" data-act="m-scrim"><div class="cheer spdone" role="dialog" aria-modal="true" aria-label="特别任务完成">'
        ) +
        '<div class="rays" aria-hidden="true"></div>' +
        tt('<div class="ctier tA">完成了</div><div class="cmin">') +
        m.reward +
        tt('</div><button class="btn primary" data-act="m-close">收下</button></div></div>')
      );
    }
    return (
      tt('<div class="scrim" data-act="m-scrim"><div class="sheet spask" role="dialog" aria-modal="true" aria-label="确认完成特别任务">') +
      tt('<div class="spwho"><p>「') +
      esc(it.name) +
      tt('」真的完成了吗？</p></div>') +
      (it.cond
        ? tt('<div class="spcond"><b>领取条件</b>') + esc(it.cond) + tt('<div class="small muted">滑到底表示这个条件也做到了。</div></div>')
        : '') +
      '<div class="spreward big num">' +
      (r => rewardText(r.min, r.tix, r.yen))(m.prog ? progPreview(m.prog) : L.specialReward(g, it, Date.now())) +
      '</div>' +
      tt(
        '<div class="slide" id="spTrack"><div class="slide-fill" id="spFill"></div><span class="slide-text">向右滑动，确认完成</span><span class="slide-done" id="spDoneText"></span><button class="slide-knob" id="spKnob" aria-label="确认完成（也可以按回车）"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></button>'
      ) +
      '<div class="slide-burst" aria-hidden="true">' +
      '<i></i>'.repeat(12) +
      '</div></div>' +
      tt('<button class="btn ghost" data-act="m-close">还没完成</button></div></div>')
    );
  }
  let spDrag = null;
  function spSet(x) {
    const k = $('#spKnob'),
      f = $('#spFill');
    if (!k) return;
    k.style.transform = 'translateX(' + x + 'px)';
    f.style.width = x + k.offsetWidth / 2 + 6 + 'px';
    const tr = $('#spTrack');
    if (tr) tr.style.setProperty('--p', Math.min(1, x / Math.max(1, spDrag ? spDrag.max : 1)).toFixed(3));
  }
  function spMax() {
    const tr = $('#spTrack'),
      k = $('#spKnob');
    return tr && k ? tr.clientWidth - k.offsetWidth - 8 : 200;
  }
  function spFinish() {
    const m = modal;
    if (!m || m.type !== 'sp-confirm' || m.step !== 'ask') return;
    m.step = 'busy';
    const tr = $('#spTrack');
    if (tr) tr.classList.add('ok');
    try {
      navigator.vibrate && navigator.vibrate([20, 40, 60]);
    } catch (e) {}
    const g = S.specials.find(x => x.id === m.gid),
      it = g && (m.prog ? progIt(g, m.prog) : g.items.find(x => x.id === m.iid));
    const r0 = m.prog ? progPreview(m.prog) : g && it ? L.specialReward(g, it, Date.now()) : { min: 0, tix: 0 };
    const ev = act(tt('完成特别任务：') + (it ? it.name : ''), () =>
      m.prog
        ? m.prog.to != null
          ? L.progressAdvance(S, m.gid, m.prog.to, Date.now())
          : L.progressTick(S, m.gid, m.prog.iid, Date.now())
        : L.completeSpecial(S, m.gid, m.iid, Date.now())
    );
    if (ev.length) logAppend(ev);
    save();
    renderMain();
    const total = ev.reduce((a, e) => ({ min: a.min + e.min, tix: a.tix + e.tix, yen: a.yen + (e.yen || 0) }), { min: 0, tix: 0, yen: 0 });
    const hasBonus = ev.some(e => e.label.indexOf('特别任务全部完成') === 0);
    const capped = it && r0.min && total.min < r0.min + (!m.prog && ev.length > 1 ? g.bonusMin : 0);
    const reward =
      (rewardText(total.min, total.tix, total.yen) || '') +
      (hasBonus ? tt('（含全部完成奖励）') : '') +
      (capped ? tt('　余额已到上限') : '');
    const dt = $('#spDoneText');
    if (dt) dt.textContent = tt('完成了') + (reward ? tt('　') + reward : '');
    const back = document.querySelector('.spask [data-act="m-close"]');
    if (back) back.style.visibility = 'hidden';
    setTimeout(
      () => {
        if (!modal || modal.type !== 'sp-confirm') return;
        closeModal();
        if (S.undo) toastUndo(tt('特别任务完成') + (reward ? tt('：') + reward : '') + tt('。'));
        if (m.prog) {
          modal = { type: 'prog', gid: m.gid };
          renderLayer();
        }
      },
      calmOn() ? 400 : 1500
    );
  }
  document.addEventListener('pointerdown', e => {
    const k = e.target.closest && e.target.closest('#spKnob');
    if (!k || !modal || modal.step !== 'ask') return;
    e.preventDefault();
    spDrag = { x0: e.clientX, x: 0, max: spMax() };
    k.setPointerCapture && k.setPointerCapture(e.pointerId);
    $('#spTrack').classList.add('drag');
  });
  document.addEventListener('pointermove', e => {
    if (!spDrag) return;
    spDrag.x = Math.max(0, Math.min(spDrag.max, e.clientX - spDrag.x0));
    spSet(spDrag.x);
  });
  function spEnd() {
    if (!spDrag) return;
    const d = spDrag;
    spDrag = null;
    const tr = $('#spTrack');
    if (tr) tr.classList.remove('drag');
    if (d.x >= d.max * 0.92) {
      spSet(d.max);
      spFinish();
      return;
    }
    const t0 = performance.now(),
      from = d.x;
    (function step(now) {
      const k = Math.min(1, (now - t0) / 240),
        x = from * (1 - (1 - Math.pow(1 - k, 3)));
      spSet(x);
      if (k < 1) requestAnimationFrame(step);
    })(t0);
  }
  document.addEventListener('pointerup', spEnd);
  document.addEventListener('pointercancel', spEnd);
  document.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.id === 'spKnob') {
      e.preventDefault();
      spSet(spMax());
      spFinish();
    }
  });

  function card(x, g, now) {
    const active = L.isActive(S, x),
      cnt = L.taskCount(S, x),
      tgt = Math.max(1, x.target),
      running = S.timer && S.timer.taskId === x.id;
    const sec = L.taskSec(S, x) + (running ? liveExtra(now) : 0);
    const done = g.period !== 'once' && cnt >= tgt;
    const modeLabel =
      x.manual && g.period !== 'once'
        ? tt('手动勾选')
        : { up: tt('正计时'), down: tt('倒计时 ') + x.downMin + tt(' 分钟'), pomo: tt('番茄钟 25 分钟') }[x.mode] || tt('正计时');
    let tags = '';
    if (!active && x.startDate) tags += ' <span class="tag">' + tt('从#开始').replace('#', mdLabel(x.startDate)) + '</span>';
    else if (x.endDate) tags += ' <span class="tag">' + tt('到#结束').replace('#', mdLabel(x.endDate)) + '</span>';
    queued('task-edit', 'id', x.id).forEach(q => {
      tags += ' <span class="tag">' + tt('# 修改').replace('#', mdLabel(q.at)) + '</span>';
    });
    queued('task-del', 'id', x.id).forEach(q => {
      tags += ' <span class="tag">' + tt('# 删除').replace('#', mdLabel(q.at)) + '</span>';
    });
    if (done) tags += tt(' <span class="tag ok">已完成</span>');
    let bar = '',
      right = '';
    if (g.period === 'once') right = tt('已专注 <strong>') + Math.floor(sec / 60) + tt('</strong> 分钟');
    else {
      const pct = x.manual ? cnt / tgt : Math.min(1, sec / (Math.max(1, x.threshold) * 60 * tgt));
      bar = '<div class="bar"><b style="width:' + Math.round(pct * 100) + '%"></b></div>';
      right = (g.period === 'day' ? tt('今日 ') : tt('本周 ')) + '<strong>' + cnt + '/' + tgt + tt('</strong> 次');
    }
    let acts = '';
    if (x.manual && g.period !== 'once')
      acts =
        '<button class="btn" data-act="check" data-id="' +
        x.id +
        '"' +
        (done ? ' disabled' : '') +
        '>' +
        (done ? tt('已勾选') : tt('勾选')) +
        '</button>';
    else
      acts =
        '<button class="btn" data-act="start" data-id="' +
        x.id +
        '"' +
        (S.timer ? ' disabled' : '') +
        '>' +
        (running ? tt('计时中') : tt('开始')) +
        '</button>';
    if (g.period === 'once') acts += '<button class="btn sm ghost" data-act="temp-done" data-id="' + x.id + tt('">完成</button>');
    return (
      '<article class="card' +
      (active ? '' : ' inactive') +
      (done ? ' done' : '') +
      '" data-sort="task" data-id="' +
      x.id +
      '" data-sg="t-' +
      g.id +
      '"><div class="grow">' +
      '<button class="name" data-act="edit" data-id="' +
      x.id +
      '">' +
      esc(x.name) +
      '</button>' +
      tags +
      bar +
      '<div class="sub"><span>' +
      modeLabel +
      '</span><span>' +
      right +
      '</span></div></div><div class="acts">' +
      acts +
      '</div></article>'
    );
  }

  /* ---------- 页面：抽奖 ---------- */
  function dieSvg(n, rolling) {
    return (
      '<svg class="die' +
      (rolling ? ' roll' : '') +
      tt('" viewBox="0 0 100 100" role="img" aria-label="二十面骰，点数 ') +
      n +
      '">' +
      '<defs><linearGradient id="dieGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1f3f6b"/><stop offset=".55" stop-color="#10213a"/><stop offset="1" stop-color="#0a131f"/></linearGradient></defs>' +
      '<polygon class="body" points="50,3 91,26.5 91,73.5 50,97 9,73.5 9,26.5"/>' +
      '<path class="edge" d="M50 3L50 25M50 25L91 26.5M50 25L9 26.5M77 70L91 26.5M77 70L91 73.5M77 70L50 97M23 70L9 26.5M23 70L9 73.5M23 70L50 97"/>' +
      '<polygon class="face" points="50,25 77,70 23,70"/><text id="dieNum" x="50" y="60">' +
      n +
      '</text></svg>'
    );
  }
  function pouchSvg(open, dim) {
    return (
      '<svg class="pouch' +
      (open ? ' open' : '') +
      (dim ? ' dim' : '') +
      '" viewBox="0 0 120 134" aria-hidden="true">' +
      '<defs><linearGradient id="bagG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2e4e7a"/><stop offset=".6" stop-color="#182d4a"/><stop offset="1" stop-color="#0e1a2a"/></linearGradient>' +
      '<radialGradient id="bagGlow"><stop offset="0" stop-color="#c9dcf6" stop-opacity=".95"/><stop offset="1" stop-color="#5892e2" stop-opacity="0"/></radialGradient></defs>' +
      '<ellipse class="glow" cx="60" cy="50" rx="46" ry="30" fill="url(#bagGlow)"/>' +
      '<path class="bag" d="M30 52 C6 78 12 124 60 126 C108 124 114 78 90 52 Z" fill="url(#bagG)" stroke="#5a88c9" stroke-width="1.6" stroke-linejoin="round"/>' +
      '<path class="mouth" d="M28 52 Q44 40 60 47 Q76 40 92 52 Q76 62 60 56 Q44 62 28 52 Z" fill="#091424" stroke="#5a88c9" stroke-width="1.6" stroke-linejoin="round"/>' +
      '<path d="M44 92 L52 80 L60 92 L68 80 L76 92" fill="none" stroke="#5a88c9" stroke-width="1.2" opacity=".55" stroke-linejoin="round"/>' +
      '<line id="pullRope" x1="60" y1="56" x2="60" y2="96" stroke="#7aa4e0" stroke-width="2.4" stroke-linecap="round"/>' +
      '<g id="pullRing" class="pull"><circle cx="60" cy="104" r="26" fill="transparent"/><circle cx="60" cy="102" r="7" fill="none" stroke="#92b8ec" stroke-width="3"/><path d="M52 112 L60 118 L68 112" fill="none" stroke="#92b8ec" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity=".8"/></g></svg>'
    );
  }
  const PULL_MAX = 34,
    PULL_GO = 22;
  let pullDrag = null;
  function pullSet(p) {
    const ring = $('#pullRing'),
      rope = $('#pullRope'),
      sv = ring && ring.ownerSVGElement;
    if (!ring) return;
    ring.setAttribute('transform', 'translate(0 ' + p + ')');
    rope.setAttribute('y2', 96 + p);
    if (sv) {
      const g = sv.querySelector('.glow');
      if (g) g.style.opacity = Math.min(1, p / PULL_GO) * 0.9;
    }
  }
  function pullSpringBack(from) {
    const t0 = performance.now();
    (function step(now) {
      const k = Math.min(1, (now - t0) / 260),
        e = 1 - Math.pow(1 - k, 3),
        over = Math.sin(k * Math.PI) * 4 * (1 - k);
      pullSet(Math.max(0, from * (1 - e) - over));
      if (k < 1) requestAnimationFrame(step);
      else pullSet(0);
    })(t0);
  }
  document.addEventListener('pointerdown', e => {
    const ring = e.target.closest && e.target.closest('#pullRing');
    if (!ring || !S || phase !== 'ready') return;
    const r = lastDraw,
      locked = (r && r.rolling) || S.tickets <= 0 || L.bankRoom(S) <= 0;
    if (locked) {
      toast(
        S.tickets <= 0 ? tt('没有券了，先去做点事攒一张。') : L.bankRoom(S) <= 0 ? tt('余额已经存满，先去玩一会儿。') : tt('骰子还在转。')
      );
      return;
    }
    e.preventDefault();
    pullDrag = { y: e.clientY, p: 0, tick: 0 };
  });
  document.addEventListener('pointermove', e => {
    if (!pullDrag) return;
    const sv = $('#pullRing') && $('#pullRing').ownerSVGElement,
      scale = sv ? sv.getBoundingClientRect().height / 134 : 1;
    const p = Math.max(0, Math.min(PULL_MAX, (e.clientY - pullDrag.y) / (scale || 1)));
    pullDrag.p = p;
    pullSet(p);
    const t = Math.floor(p / 8);
    if (t > pullDrag.tick) {
      pullDrag.tick = t;
      try {
        navigator.vibrate && navigator.vibrate(8);
      } catch (x) {}
    } else pullDrag.tick = t;
  });
  function pullEnd() {
    if (!pullDrag) return;
    const p = pullDrag.p;
    pullDrag = null;
    if (p >= PULL_GO) {
      try {
        navigator.vibrate && navigator.vibrate([20, 30, 40]);
      } catch (x) {}
      pullSet(0);
      doDraw(1);
    } else pullSpringBack(p);
  }
  document.addEventListener('pointerup', pullEnd);
  document.addEventListener('pointercancel', pullEnd);
  function viewDraw() {
    const s = S.settings,
      r = lastDraw;
    const lastMin = [...s.pool].reverse().find(x => x.u !== 'y'),
      mc = L.moneyCfg(S),
      prz = x => (x.unit === 'y' ? yen(x.got) : x.got + tt(' 分钟'));
    let prize = lastMin
        ? tt('<p class="muted">每一抽都有奖，最少 ') + lastMin.m + tt(' 分钟。</p>')
        : tt('<p class="muted">每一抽都有奖。</p>'),
      face = 20,
      flash = false,
      pulls = '';
    if (r && r.rolling) {
      prize = tt('<p class="muted">骰子在转</p>');
      face = 1 + Math.floor(Math.random() * 20);
    } else if (r) {
      const best = r.results.reduce((a, b) => (b.idx < a.idx ? b : a)),
        totMin = r.results.reduce((a, b) => a + (b.unit === 'y' ? 0 : b.got), 0),
        totYen = r.results.reduce((a, b) => a + (b.unit === 'y' ? b.got : 0), 0),
        lost = r.results.reduce((a, b) => a + (b.unit === 'y' ? 0 : b.min - b.got), 0),
        lostY = r.results.reduce((a, b) => a + (b.unit === 'y' ? b.min - b.got : 0), 0);
      face = best.n;
      flash = best.idx <= 1 || r.results.some(x => x.crit);
      if (r.results.length === 1) {
        prize =
          tt('<div class="reveal"><div class="grade">掷出 ') +
          best.n +
          ' · ' +
          best.k +
          tt(' 赏</div><div class="tier t') +
          best.k +
          '">' +
          rName(best.k) +
          '</div>' +
          (best.crit ? tt('<div class="crit">暴击 翻倍</div>') : '') +
          '<div class="mins">+' +
          prz(best) +
          (best.pity ? tt('（保底）') : '') +
          '</div>' +
          (lost ? tt('<div class="small muted">余额到上限了，有 ') + lost + tt(' 分钟没能存进去</div>') : '') +
          (lostY ? tt('<div class="small muted">本月零花钱到上限了，有 ') + yen(lostY) + tt(' 没能发出来</div>') : '') +
          '</div>';
      } else {
        prize =
          tt('<div class="reveal"><div class="grade">最高 ') +
          rName(best.k) +
          tt(' · 掷出 ') +
          best.n +
          '</div><div class="tier t' +
          best.k +
          '">' +
          [totMin ? '+' + totMin : '', totYen ? '+' + yen(totYen) : ''].filter(Boolean).join(' ') +
          '</div><div class="mins">' +
          r.results.length +
          tt(' 抽共获得 ') +
          [totMin ? fmtMin(totMin) : '', totYen ? yen(totYen) : ''].filter(Boolean).join(' + ') +
          '</div></div>';
        pulls =
          '<div class="pulls">' +
          r.results
            .map(
              x =>
                '<div><b class="t' +
                x.k +
                '">' +
                rName(x.k) +
                '</b>+' +
                (x.unit === 'y' ? yen(x.got) : x.got) +
                (x.crit ? tt(' 暴击') : '') +
                (x.pity ? tt(' 保底') : '') +
                '</div>'
            )
            .join('') +
          '</div>';
      }
    }
    const rolling = r && r.rolling,
      full = !L.canDraw(S);
    let h =
      banners() +
      pageHead(tt('营地')) +
      bankHtml() +
      runningHtml() +
      '<section class="altar' +
      (flash ? ' flash' : '') +
      tt('"><h1>命运之骰</h1>') +
      pouchSvg(rolling, !S.tickets || full) +
      '<p class="small muted pullhint" style="margin:-6px 0 0">' +
      (rolling ? '' : S.tickets && !full ? tt('向下拉开袋口') : '') +
      '</p>' +
      dieSvg(face, rolling) +
      '<div class="prize">' +
      prize +
      '</div>' +
      pulls +
      '<div class="row" style="justify-content:center"><button class="btn primary" data-act="draw1"' +
      (S.tickets && !rolling && !full ? '' : ' disabled') +
      tt('>直接掷骰</button>') +
      '<button class="btn" data-act="drawall"' +
      (S.tickets > 1 && !rolling && !full ? '' : ' disabled') +
      tt('>全部掷完（') +
      S.tickets +
      tt('）</button></div>') +
      tt('<p class="small muted" style="margin:0">持有 ') +
      S.tickets +
      tt(' 张券</p>') +
      (full && S.tickets
        ? L.bankRoom(S) <= 0
          ? tt('<p class="small" style="margin:0;color:var(--brass-hi)">余额已经存满 ') +
            fmtMin(S.settings.bankCapMin) +
            tt('。先去玩一会儿再来抽，抽奖券会一直留着。</p>')
          : tt('<p class="small" style="margin:0;color:var(--brass-hi)">本月零花钱已经发满了（上限 ') +
            yen(mc.cap) +
            tt('）。下个月再来，抽奖券会一直留着。</p>')
        : '') +
      (S.tickets ? '' : tt('<p class="small" style="margin:0">没有券了。开始专注 ') + s.startMin + tt(' 分钟就能拿到今天的第一张。</p>')) +
      '</section>';
    h += wishHtml();
    h += recentHtml();
    h +=
      tt(
        '<details class="sec pooldet"><summary><h2 style="display:inline">奖池与概率</h2><span class="small muted">　点开查看</span></summary><div class="tablewrap"><table><thead><tr><th>稀有度</th><th class="n">概率</th><th class="n">'
      ) +
      (s.pool.some(x => x.u === 'y') ? tt('奖励') : tt('游戏时间')) +
      tt('</th></tr></thead><tbody>') +
      s.pool
        .map(p => {
          const off = p.u === 'y' && !mc.on,
            sum = s.pool.reduce((a, x) => a + (x.u === 'y' && !mc.on ? 0 : Number(x.p) || 0), 0),
            pr = off ? 0 : mc.on || !sum ? p.p : Math.round((p.p * 1000) / sum) / 10;
          return (
            '<tr' +
            (off ? ' style="opacity:.5"' : '') +
            '><td><b class="t' +
            p.k +
            '" style="font-family:var(--display)">' +
            rName(p.k) +
            '</b> <span class="muted small num">' +
            p.k +
            '</span></td><td class="n">' +
            pr +
            '%</td><td class="n">' +
            (p.u === 'y' ? yen(p.m) + (mc.on ? '' : tt('（零花钱未开启，抽不到）')) : p.m + tt(' 分钟')) +
            '</td></tr>'
          );
        })
        .join('') +
      tt('</tbody></table></div><p class="small muted" style="margin:0">每一抽有 ') +
      s.critPct +
      tt('% 概率暴击，奖励翻倍。骰面点数只是表现，结果按上表的概率决定。</p></details>');
    return h;
  }
  function doDraw(n) {
    const results = [],
      ev = [];
    for (let i = 0; i < n; i++) {
      const r = L.draw(S, Math.random);
      if (!r) break;
      r.n = dieNum(r.k);
      results.push(r);
      ev.push({
        label: '抽奖 ' + (RAR[r.k] || r.k) + '（' + r.k + ' 赏）' + (r.crit ? '（暴击）' : '') + (r.pity ? '（保底）' : ''),
        min: r.unit === 'y' ? 0 : r.got,
        yen: r.unit === 'y' ? r.got : 0,
        tix: -1,
      });
    }
    if (!results.length) return;
    S.undo = null;
    S.hist = [];
    S.timerBase = null; // 抽奖不能撤回，也不能越过抽奖往前撤（否则可以靠撤回重抽）
    logAppend(ev);
    save();
    lastDraw = { results, rolling: true };
    renderMain();
    const reduce = calmOn() || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const flick = reduce
      ? null
      : setInterval(() => {
          const n = $('#dieNum');
          if (n) n.textContent = 1 + Math.floor(Math.random() * 20);
        }, 70);
    setTimeout(
      () => {
        if (flick) clearInterval(flick);
        if (lastDraw) lastDraw.rolling = false;
        if (view === 'draw') renderMain();
        const legends = results.filter(x => x.k === 'S');
        if (legends.length)
          setTimeout(
            () => {
              modal = {
                type: 'legend',
                count: legends.length,
                min: legends.reduce((a, b) => a + (b.unit === 'y' ? 0 : b.got), 0),
                yen: legends.reduce((a, b) => a + (b.unit === 'y' ? b.got : 0), 0),
              };
              renderLayer();
            },
            reduce ? 0 : 450
          );
      },
      reduce ? 50 : 1250
    );
  }

  /* ---------- 页面：流水 ---------- */
  function openLedger() {
    const today = L.dayKey(Date.now());
    logChain = logChain
      .then(async () => {
        if (!ledgerKeys) {
          let keys = [];
          const all = localLogs();
          keys = Object.keys(all);
          for (const k of keys) await loadLog(k);
          if (!keys.includes(today)) keys.push(today);
          ledgerKeys = keys.sort().reverse();
        }
        await loadLog(today);
        sideLoading = false;
        if (logView()) renderMain();
        else renderSide();
      })
      .catch(() => {
        sideLoading = false;
        ledgerKeys = ledgerKeys || [today];
        if (logView()) renderMain();
        else renderSide();
      });
  }
  function viewLedger() {
    if (!ledgerKeys) return tt('<div class="center"><p class="muted">正在读取流水</p></div>');
    const today = L.dayKey(Date.now());
    let h =
        '<button class="btn sm ghost" data-act="tab" data-tab="' +
        backTo +
        tt('" style="align-self:flex-start">&#8249; 返回</button>') +
        pageHead(tt('流水')) +
        '<div class="row spread"><span></span><span class="row" style="gap:8px"><button class="btn sm ghost" data-act="hist"' +
        (undoList().length > 1 ? '' : ' disabled') +
        tt('>更早的操作</button>') +
        '<button class="btn sm" data-act="undo"' +
        (S.undo ? '' : ' disabled') +
        tt('>撤销上一步</button></span></div>'),
      any = false;
    ledgerKeys.slice(0, 14).forEach(k => {
      const d = logCache[k];
      if (!d || (!d.entries.length && !d.sessions.length)) return;
      any = true;
      const studied = Math.floor(d.sessions.reduce((a, b) => a + (b.sec || 0), 0) / 60);
      h +=
        '<section class="sec"><div class="row spread"><h2>' +
        (k === today ? tt('今天') : k) +
        tt('</h2><span class="small muted">专注 ') +
        fmtMin(studied) +
        '</span></div><div>' +
        d.entries
          .map((e, i) => ({ e, i }))
          .reverse()
          .map(
            ({ e, i }) =>
              '<div class="entry' +
              (e.undone ? ' undone' : '') +
              '"><span class="time">' +
              fmtTime(e.t) +
              '</span><span class="grow">' +
              esc(e.label) +
              (e.note ? '<span class="enote">' + esc(e.note) + '</span>' : '') +
              (!e.fix && fixedSum(e).n ? '<span class="enote">' + tt('已修正') + '</span>' : '') +
              '</span><span class="amt">' +
              amount(e) +
              '</span><button class="notebtn" data-act="note-edit" data-k="' +
              k +
              '" data-i="' +
              i +
              '" aria-label="' +
              tt('改备注或数量') +
              '">' +
              tt('改') +
              '</button></div>'
          )
          .join('') +
        '</div></section>';
    });
    if (!any) h += tt('<p class="muted">还没有记录。完成第一次专注后，每一笔收入和支出都会出现在这里。</p>');
    return h + tt('<p class="small muted">这里显示最近 14 天。更早的记录仍然保存着，导出备份时会一起带上。</p>');
  }
  // 流水修正：一笔流水的「编号」用 时间:操作编号 表示；修正记录的 fix 字段指向它
  const entryKey = e => e.t + ':' + (e.a || 0);
  function fixedSum(e) {
    const key = entryKey(e),
      r = { min: 0, tix: 0, yen: 0, n: 0 };
    Object.keys(logCache).forEach(k =>
      ((logCache[k] && logCache[k].entries) || []).forEach(x => {
        if (x.fix === key && !x.undone) {
          r.min += x.min || 0;
          r.tix += x.tix || 0;
          r.yen += x.yen || 0;
          r.n++;
        }
      })
    );
    return r;
  }
  // 抽奖（不能靠修正重抽）、修正记录本身、已撤销的不能修正
  const canFix = e => !e.undone && !e.fix && !/^抽奖 /.test(e.label);
  function fixFormHtml(m) {
    const f = (id, label, v) =>
      '<label class="field" style="flex:1;min-width:90px">' +
      label +
      '<input type="number" inputmode="numeric" step="1" id="' +
      id +
      '" value="' +
      v +
      '"></label>';
    return (
      '<details class="fixbox"' +
      (m.openFix ? ' open' : '') +
      '><summary class="small">' +
      tt('数量记错了？修正') +
      '</summary><p class="small muted" style="margin:6px 0 0">' +
      tt('填上正确的数量（负数是扣掉）。原来那一笔不变，会另记一笔「修正」，余额按差值改。可以撤销。') +
      '</p><div class="row" style="flex-wrap:wrap">' +
      f('fix-min', tt('游戏时间（分钟）'), m.cur.min) +
      f('fix-tix', tt('抽奖券'), m.cur.tix) +
      (m.hasYen ? f('fix-yen', tt('日元'), m.cur.yen) : '') +
      '</div><p class="small" id="fixerr" style="margin:0;color:var(--warn)"></p><div class="row"><button class="btn" data-act="m-fix">' +
      tt('保存修正') +
      '</button></div></details>'
    );
  }
  /* ---------- 页面：统计 ---------- */
  const SERIES = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#0ca30c', '#9085e9', '#e66767'],
    OTHER = '#6b7084';
  const HEAT = ['#104281', '#1c5cab', '#3987e5', '#86b6ef'];
  const kms = k => Date.parse(k + 'T00:00:00Z'),
    kadd = (k, n) => new Date(kms(k) + n * 86400000).toISOString().slice(0, 10);
  /* ---------- 本周回顾：只写做到了什么，不和计划比，不写「少了」 ---------- */
  // 周日、周一在今天页上放一张小卡片；看过这一周的就不再显示（bank-review-seen 记周一的日期，只存本机）
  function reviewWeek(now) {
    const dow = (new Date(kms(L.dayKey(now))).getUTCDay() + 6) % 7; // 0 = 周一
    return dow === 6 ? L.weekKey(now) : dow === 0 ? kadd(L.weekKey(now), -7) : null;
  }
  function reviewCardHtml(now) {
    const wk = reviewWeek(now);
    let seen = '';
    try {
      seen = localStorage.getItem('bank-review-seen') || '';
    } catch (e) {}
    if (!wk || seen === wk) return '';
    return (
      '<section class="sec reviewcard"><div class="row spread"><span>' +
      tt('这一周的回顾准备好了。') +
      '</span><button class="btn sm" data-act="review" data-off="' +
      (wk === L.weekKey(now) ? 0 : -1) +
      '">' +
      tt('看看') +
      '</button></div></section>'
    );
  }
  function weekStats(wk) {
    const r = { sec: 0, n: 0, days: 0, tix: 0, min: 0, yen: 0, draws: 0, best: null, specials: 0, top: null, play: 0 };
    const by = {},
      order = ['S', 'A', 'B', 'C', 'D'];
    for (let i = 0; i < 7; i++) {
      const d = logCache[kadd(wk, i)];
      if (!d) continue;
      let daySec = 0;
      d.sessions.forEach(x => {
        r.sec += x.sec || 0;
        r.n++;
        daySec += x.sec || 0;
        const name = nm(x.name || '自由计时');
        by[name] = (by[name] || 0) + (x.sec || 0);
      });
      if (daySec >= 60) r.days++;
      d.entries.forEach(e => {
        if (e.tix > 0) r.tix += e.tix;
        if (e.min > 0) r.min += e.min;
        if (e.yen > 0) r.yen += e.yen;
        if (/^玩游戏 /.test(e.label)) r.play += -e.min || 0;
        if (/^特别任务：/.test(e.label)) r.specials++;
        const m = /^抽奖 .*（([SABCD]) 赏）/.exec(e.label);
        if (m) {
          r.draws++;
          if (!r.best || order.indexOf(m[1]) < order.indexOf(r.best)) r.best = m[1];
        }
      });
    }
    Object.keys(by).forEach(k => {
      if (!r.top || by[k] > by[r.top]) r.top = k;
    });
    return r;
  }
  function reviewHtml(off) {
    if (!ledgerKeys) return '<h3>' + tt('本周回顾') + '</h3><p class="muted">' + tt('正在读取') + '</p>';
    const wk = kadd(L.weekKey(Date.now()), off * 7),
      r = weekStats(wk),
      prev = weekStats(kadd(wk, -7)),
      md = k => +k.slice(5, 7) + '/' + +k.slice(8, 10);
    const line = (label, value) => '<div class="row spread"><span class="muted">' + label + '</span><b>' + value + '</b></div>';
    let h =
      '<h3>' +
      (off === 0 ? tt('本周回顾') : tt('回顾')) +
      ' <span class="small muted num">' +
      md(wk) +
      ' – ' +
      md(kadd(wk, 6)) +
      '</span></h3>';
    if (!r.n && !r.tix && !r.draws) h += '<p class="muted" style="margin:0">' + tt('这一周还没有记录。') + '</p>';
    else {
      h += '<div class="review">';
      if (r.n)
        h +=
          line(tt('专注'), fmtMin(Math.floor(r.sec / 60))) +
          line(tt('专注的次数 / 天数'), r.n + ' / ' + r.days) +
          (r.top ? line(tt('专注最多的'), esc(r.top)) : '');
      if (r.specials) h += line(tt('完成的特别任务'), r.specials);
      const got = [r.tix ? r.tix + tt(' 张券') : '', r.min ? fmtMin(r.min) : '', r.yen ? yen(r.yen) : ''].filter(Boolean).join(tt('、'));
      if (got) h += line(tt('拿到'), got);
      if (r.draws) h += line(tt('抽奖'), r.draws + tt(' 次') + (r.best ? tt('，最好的是') + rName(r.best) : ''));
      if (r.play) h += line(tt('玩了'), fmtMin(r.play));
      h += '</div>';
      const more = Math.floor((r.sec - prev.sec) / 60);
      if (prev.n && more > 0)
        h += '<p class="small" style="margin:0;color:var(--brass-hi)">' + tt('比上一周多专注了 ') + fmtMin(more) + tt('。') + '</p>';
      h += '<p class="small muted" style="margin:0">' + tt('这一周辛苦了。') + '</p>';
    }
    return (
      h +
      '<div class="row"><button class="btn sm ghost" data-act="review" data-off="' +
      (off - 1) +
      '">' +
      tt('上一周') +
      '</button>' +
      (off < 0 ? '<button class="btn sm ghost" data-act="review" data-off="' + (off + 1) + '">' + tt('下一周') + '</button>' : '') +
      '<span class="grow"></span><button class="btn" data-act="m-close">' +
      tt('关闭') +
      '</button></div>'
    );
  }
  function allSessions() {
    const out = [];
    (ledgerKeys || []).forEach(k => {
      const d = logCache[k];
      if (d) d.sessions.forEach(x => out.push({ day: k, name: nm(x.name || '自由计时'), start: x.start || kms(k), sec: x.sec || 0 }));
    });
    return out;
  }
  // 颜色跟着任务走：按第一次出现的先后固定分配，第 9 个起归入「其他」
  function colorMap(all) {
    const first = {};
    all.forEach(x => {
      if (!(x.name in first) || x.start < first[x.name]) first[x.name] = x.start;
    });
    const m = {};
    Object.keys(first)
      .sort((a, b) => first[a] - first[b])
      .forEach((n, i) => {
        m[n] = i < SERIES.length ? SERIES[i] : null;
      });
    return m;
  }
  function statRange(T) {
    if (stat.mode === 'day') {
      const k = kadd(T, stat.off);
      return { start: k, end: k, label: k };
    }
    if (stat.mode === 'week') {
      const mon = kadd(T, -((new Date(kms(T)).getUTCDay() + 6) % 7)),
        st = kadd(mon, 7 * stat.off);
      return { start: st, end: kadd(st, 6), label: st + ' ~ ' + kadd(st, 6) };
    }
    return monthRange(T, stat.off);
  }
  function monthRange(T, off) {
    const d = new Date(kms(T));
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + off);
    const st = d.toISOString().slice(0, 10);
    d.setUTCMonth(d.getUTCMonth() + 1);
    d.setUTCDate(0);
    return { start: st, end: d.toISOString().slice(0, 10), label: st.slice(0, 7) };
  }
  /* ---------- 每天的变化：只画图，不分析、不提醒 ---------- */
  // 某一天的数值：游戏分钟 / 专注分钟 / 完成的任务数（特别任务、临时任务，加上计时达标的每日任务）
  function dayMetric(k, metric) {
    const d = logCache[k];
    if (!d) return 0;
    if (metric === 'play')
      return d.entries.reduce((a, e) => a + ((/^玩游戏 /.test(e.label) || e.label === '手动扣除游戏时间') && e.min < 0 ? -e.min : 0), 0);
    if (metric === 'study') return Math.round(d.sessions.reduce((a, x) => a + (x.sec || 0), 0) / 60);
    let n = d.entries.filter(e => /^特别任务：|^临时任务完成：/.test(e.label)).length;
    const per = {};
    d.sessions.forEach(x => {
      if (x.taskId) per[x.taskId] = (per[x.taskId] || 0) + (x.sec || 0);
    });
    S.tasks.forEach(t => {
      if (t.group === 'daily' && !t.manual && per[t.id] >= t.threshold * 60) n++;
    });
    return n;
  }
  const trendFmt = (v, metric) => (metric === 'done' ? tt('# 个').replace('#', v) : fmtMin(Math.round(v)));
  function trendHtml(T) {
    const n = stat.td,
      metric = stat.tm,
      first = (ledgerKeys || []).reduce((a, k) => (k < a ? k : a), T);
    const days = [];
    for (let i = n - 1; i >= 0; i--) {
      const k = kadd(T, -i);
      days.push({ k, v: k < first ? null : dayMetric(k, metric) });
    }
    // 平均值只算已经过完的、有记录以来的日子（今天还没过完，不算进去）
    const base = days.filter(x => x.v !== null && x.k < T).map(x => x.v),
      mean = base.length ? base.reduce((a, b) => a + b, 0) / base.length : 0;
    const sd = base.length ? Math.sqrt(base.reduce((a, b) => a + (b - mean) * (b - mean), 0) / base.length) : 0,
      enough = base.length >= 7;
    // "明显多"：比平均值高出两个标准差以上，而且至少是平均值的 1.5 倍
    const high = x => enough && x.v !== null && x.v > 0 && x.v >= mean + 2 * sd && x.v >= mean * 1.5;
    const W = 336,
      H = 132,
      top = 14,
      bottom = 104,
      step = W / n,
      bw = Math.max(2, Math.min(14, step * 0.7));
    const maxV = Math.max(1, mean * 1.3, ...days.map(x => x.v || 0)),
      y = v => bottom - (v / maxV) * (bottom - top);
    let bars = '';
    days.forEach((x, i) => {
      if (x.v === null) return;
      const hgt = x.v ? Math.max(2, bottom - y(x.v)) : 0,
        bx = i * step + (step - bw) / 2;
      const tip =
        mdLabel(x.k) + tt('：') + trendFmt(x.v, metric) + (base.length ? tt('（平时约 #）').replace('#', trendFmt(mean, metric)) : '');
      bars +=
        '<rect class="tb' +
        (high(x) ? ' hi' : '') +
        (x.k === T ? ' today' : '') +
        '" x="' +
        bx.toFixed(1) +
        '" y="' +
        (bottom - hgt).toFixed(1) +
        '" width="' +
        bw.toFixed(1) +
        '" height="' +
        Math.max(hgt, 0).toFixed(1) +
        '" rx="1.5"><title>' +
        esc(tip) +
        '</title></rect>' +
        '<rect x="' +
        (i * step).toFixed(1) +
        '" y="0" width="' +
        step.toFixed(1) +
        '" height="' +
        bottom +
        '" fill="transparent" data-act="trend-tip" data-tip="' +
        esc(tip) +
        '"/>';
    });
    const lbl = [0, Math.floor((n - 1) / 2), n - 1]
      .map(
        i =>
          '<text x="' +
          (i * step + step / 2).toFixed(1) +
          '" y="' +
          (bottom + 16) +
          '" text-anchor="' +
          (i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle') +
          '">' +
          (days[i].k === T ? tt('今天') : mdLabel(days[i].k)) +
          '</text>'
      )
      .join('');
    const avg = base.length
      ? '<line class="tavg" x1="0" x2="' + W + '" y1="' + y(mean).toFixed(1) + '" y2="' + y(mean).toFixed(1) + '"/>'
      : '';
    const his = days.filter(high);
    let h =
      '<section class="sec"><h2>' +
      tt('每天的变化') +
      '</h2>' +
      '<div class="segctl trendm">' +
      [
        ['play', '游戏时间'],
        ['study', '专注时间'],
        ['done', '完成的任务'],
      ]
        .map(([k, l]) => '<button data-act="trend-m" data-m="' + k + '" aria-pressed="' + (metric === k) + '">' + tt(l) + '</button>')
        .join('') +
      '</div>' +
      '<div class="segctl">' +
      [14, 30, 90]
        .map(
          d => '<button data-act="trend-d" data-d="' + d + '" aria-pressed="' + (n === d) + '">' + tt('# 天').replace('#', d) + '</button>'
        )
        .join('') +
      '</div>' +
      '<div class="trend"><svg viewBox="0 0 ' +
      W +
      ' ' +
      H +
      '" role="img" aria-label="' +
      tt('每天的变化') +
      '"><line class="tbase" x1="0" x2="' +
      W +
      '" y1="' +
      (bottom + 0.5) +
      '" y2="' +
      (bottom + 0.5) +
      '"/>' +
      bars +
      avg +
      lbl +
      '<text x="0" y="10" class="tmax">' +
      trendFmt(maxV, metric) +
      '</text></svg></div>' +
      '<p class="small muted" id="trendtip" style="margin:0">' +
      (stat.ttip || tt('点一根柱子可以看那天的数值。')) +
      '</p>' +
      '<p class="small muted" style="margin:0"><i class="sw tswavg"></i>' +
      tt('虚线：这段时间的平均值（不算今天）') +
      (base.length ? tt('，约 #').replace('#', trendFmt(mean, metric)) : '') +
      tt('。') +
      ' <i class="sw tswhi"></i>' +
      tt('颜色亮的柱子：比平时明显多的日子。') +
      '</p>';
    if (!enough) h += '<p class="small muted" style="margin:0">' + tt('有 7 天以上的记录之后，才会标出明显多的日子。') + '</p>';
    else if (his.length)
      h +=
        '<div class="small">' +
        his
          .map(
            x =>
              '<div class="lrow"><i class="sw tswhi"></i><span class="grow">' +
              mdLabel(x.k) +
              '</span><span class="num">' +
              trendFmt(x.v, metric) +
              '</span><span class="muted num">' +
              tt('平时约 #').replace('#', trendFmt(mean, metric)) +
              '</span></div>'
          )
          .join('') +
        '</div>';
    if (metric === 'done')
      h +=
        '<p class="small muted" style="margin:0">' +
        tt('完成的任务：当天完成的特别任务，加上计时达标的每日任务（按现在的任务设置估算）。') +
        '</p>';
    return h + '</section>';
  }
  const tile = (label, value) => '<div><span>' + label + '</span><b class="num">' + value + '</b></div>';
  function viewStats() {
    if (!ledgerKeys) return tt('<div class="center"><p class="muted">正在读取计时记录</p></div>');
    const T = L.dayKey(Date.now()),
      all = allSessions(),
      cm = colorMap(all);
    const sum = list => list.reduce((a, b) => a + b.sec, 0),
      mins = sec => fmtMin(Math.floor(sec / 60));
    let h =
      '<button class="btn sm ghost" data-act="tab" data-tab="' +
      backTo +
      tt('" style="align-self:flex-start">&#8249; 返回</button>') +
      pageHead(tt('冒险记录')) +
      '<div class="row"><button class="btn sm" data-act="review" data-off="0">' +
      tt('本周回顾') +
      '</button></div>';
    if (!all.length)
      return (
        h +
        tt(
          '<section class="sec"><p style="margin:0">还没有计时记录。完成第一次计时后，这里会显示你的累计时长、各任务的时间分布和每月的日历。</p></section>'
        ) +
        drawStatsHtml()
      );
    const firstDay = all.reduce((a, b) => (b.day < a ? b.day : a), T),
      days = Math.max(1, Math.round((kms(T) - kms(firstDay)) / 86400000) + 1);
    const today = all.filter(x => x.day === T);
    h +=
      tt('<section class="sec"><h2>累计专注</h2><div class="tiles">') +
      tile(tt('次数'), all.length) +
      tile(tt('时长'), mins(sum(all))) +
      tile(tt('日均时长'), mins(sum(all) / days)) +
      '</div></section>';
    h +=
      tt('<section class="sec"><h2>今日专注</h2><div class="tiles two">') +
      tile(tt('次数'), today.length) +
      tile(tt('时长'), mins(sum(today))) +
      '</div></section>';
    h += trendHtml(T);

    // 时长分布：细分段条 + 带色块的列表
    const r = statRange(T),
      inR = all.filter(x => x.day >= r.start && x.day <= r.end),
      by = {};
    inR.forEach(x => {
      const key = cm[x.name] ? x.name : tt('其他');
      by[key] = (by[key] || 0) + x.sec;
    });
    const rows = Object.keys(by)
        .map(n => ({ n, sec: by[n], c: cm[n] || OTHER }))
        .sort((a, b) => b.sec - a.sec),
      tot = sum(inR);
    const lastDay = r.end < T ? r.end : T,
      elapsed = Math.max(1, Math.round((kms(lastDay) - kms(r.start)) / 86400000) + 1);
    h +=
      tt(
        '<section class="sec"><div class="row spread"><h2>专注时长分布</h2><div class="row" style="gap:4px"><button class="icon" data-act="stat-nav" data-d="-1" aria-label="上一段">&#8249;</button><button class="icon" data-act="stat-nav" data-d="1" aria-label="下一段"'
      ) +
      (stat.off >= 0 ? ' disabled style="opacity:.3"' : '') +
      '>&#8250;</button></div></div>' +
      '<div class="row spread"><div class="segctl">' +
      [
        ['day', tt('日')],
        ['week', tt('周')],
        ['month', tt('月')],
      ]
        .map(m => '<button data-act="stat-mode" data-m="' + m[0] + '" aria-pressed="' + (stat.mode === m[0]) + '">' + m[1] + '</button>')
        .join('') +
      '</div><span class="small muted num">' +
      r.label +
      '</span></div>';
    if (!tot) h += tt('<p class="muted" style="margin:0">这段时间没有计时记录。</p>');
    else {
      h +=
        tt('<div class="split" role="img" aria-label="各任务时长占比">') +
        rows
          .map(
            x =>
              '<i style="width:' +
              ((x.sec / tot) * 100).toFixed(2) +
              '%;background:' +
              x.c +
              '" title="' +
              esc(x.n) +
              ' ' +
              mins(x.sec) +
              '"></i>'
          )
          .join('') +
        '</div>' +
        tt('<p class="small" style="margin:0">总计 <strong>') +
        mins(tot) +
        '</strong>' +
        (stat.mode === 'day' ? '' : tt('　日均 <strong>') + mins(tot / elapsed) + '</strong>') +
        '</p><div>' +
        rows
          .map(
            x =>
              '<div class="lrow"><i class="sw" style="background:' +
              x.c +
              '"></i><span class="grow">' +
              esc(x.n) +
              '</span><span>' +
              mins(x.sec) +
              '</span><span class="muted num" style="min-width:3.6em;text-align:right">' +
              ((x.sec / tot) * 100).toFixed(1) +
              '%</span></div>'
          )
          .join('') +
        '</div>';
    }
    h += '</section>';

    // 月历热力图 + 时段分布
    const mr = monthRange(T, stat.moff),
      inM = all.filter(x => x.day >= mr.start && x.day <= mr.end),
      perDay = {},
      hrs = new Array(24).fill(0);
    inM.forEach(x => {
      perDay[x.day] = (perDay[x.day] || 0) + x.sec;
      let t = x.start,
        left = x.sec;
      while (left > 0) {
        const loc = t + 9 * 3600e3,
          use = Math.min(left, 3600 - Math.floor((loc % 3600e3) / 1000));
        hrs[new Date(loc).getUTCHours()] += use;
        left -= use;
        t += use * 1000;
      }
    });
    const maxDay = Math.max(0, ...Object.values(perDay)),
      lead = (new Date(kms(mr.start)).getUTCDay() + 6) % 7,
      nDays = Number(mr.end.slice(8));
    let cal =
      (window.LANG === 'en' ? ['M', 'T', 'W', 'T', 'F', 'S', 'S'] : ['一', '二', '三', '四', '五', '六', '日'])
        .map(w => '<span class="wd">' + w + '</span>')
        .join('') + '<span class="wd"></span>'.repeat(lead);
    for (let i = 1; i <= nDays; i++) {
      const k = mr.start.slice(0, 8) + pad(i),
        sec = perDay[k] || 0,
        lv = sec ? Math.max(1, Math.ceil((sec / maxDay) * 4)) : 0,
        tip = k + tt('：') + (sec ? mins(sec) : tt('没有记录'));
      cal +=
        '<button class="h' +
        lv +
        '" data-act="stat-tip" data-tip="' +
        tip +
        '" title="' +
        tip +
        '"' +
        (lv ? ' style="background:' + HEAT[lv - 1] + '"' : '') +
        '>' +
        i +
        '</button>';
    }
    h +=
      '<section class="sec"><div class="row spread"><h2>' +
      mr.label +
      tt(
        ' 日历</h2><div class="row" style="gap:4px"><button class="icon" data-act="stat-mnav" data-d="-1" aria-label="上个月">&#8249;</button><button class="icon" data-act="stat-mnav" data-d="1" aria-label="下个月"'
      ) +
      (stat.moff >= 0 ? ' disabled style="opacity:.3"' : '') +
      '>&#8250;</button></div></div>' +
      '<div class="cal">' +
      cal +
      '</div><div class="row spread small muted"><span id="stattip">' +
      (stat.tip || tt('点某一天可以看当天的时长')) +
      tt('</span><span class="row" style="gap:3px">少') +
      HEAT.map(c => '<i class="sw" style="background:' + c + '"></i>').join('') +
      tt('多</span></div>');
    const maxH = Math.max(...hrs);
    if (maxH > 0) {
      const W = 336,
        H = 110,
        bw = 10,
        step = W / 24,
        peak = hrs.indexOf(maxH);
      let bars = '';
      hrs.forEach((v, i) => {
        const bh = v ? Math.max(2, (v / maxH) * 80) : 0,
          x = i * step + (step - bw) / 2;
        if (bh)
          bars +=
            '<rect x="' +
            x.toFixed(1) +
            '" y="' +
            (90 - bh).toFixed(1) +
            '" width="' +
            bw +
            '" height="' +
            bh.toFixed(1) +
            '" rx="2" fill="' +
            SERIES[0] +
            '"><title>' +
            i +
            tt(' 点：') +
            mins(v) +
            '</title></rect>';
        if (i % 6 === 0 || i === 23) bars += '<text x="' + (x + bw / 2).toFixed(1) + '" y="106" text-anchor="middle">' + i + '</text>';
      });
      h +=
        tt('<h2 style="font-size:17px">这个月在哪些时段专注</h2><div class="hours"><svg viewBox="0 0 ') +
        W +
        ' ' +
        H +
        tt('" role="img" aria-label="按一天 24 小时统计的专注时长"><line x1="0" y1="90.5" x2="') +
        W +
        '" y2="90.5"/>' +
        bars +
        '</svg></div>' +
        tt('<p class="small muted" style="margin:0">横轴是几点（东京时间）。学得最多的是 ') +
        peak +
        tt(' 点到 ') +
        (peak + 1) +
        tt(' 点，共 ') +
        mins(maxH) +
        tt('。</p>');
    }
    return h + '</section>' + drawStatsHtml();
  }
  // 抽奖记录：从流水里数每个稀有度出了几次（只是好玩的数据，不显示保底进度）
  function drawStatsHtml() {
    const cnt = { S: 0, A: 0, B: 0, C: 0, D: 0 };
    let total = 0,
      crit = 0,
      best = null;
    const order = ['S', 'A', 'B', 'C', 'D'];
    (ledgerKeys || []).forEach(k => {
      const d = logCache[k];
      (d ? d.entries : []).forEach(e => {
        const m = /^抽奖 .*（([SABCD]) 赏）/.exec(e.label);
        if (!m) return;
        total++;
        cnt[m[1]]++;
        if (e.label.indexOf('（暴击）') >= 0) crit++;
        if (!best || order.indexOf(m[1]) < order.indexOf(best.k)) best = { k: m[1], day: k };
      });
    });
    if (!total) return '';
    return (
      tt('<section class="sec"><h2>抽奖记录</h2><div class="tiles">') +
      tile(tt('一共抽了'), total) +
      tile(tt('暴击次数'), crit) +
      tile(tt('最好的一次'), rName(best.k)) +
      '</div><div class="drawbars">' +
      order
        .map(
          k =>
            '<div class="row spread small"><b class="t' +
            k +
            '" style="font-family:var(--display)">' +
            rName(k) +
            '</b><span class="num">' +
            cnt[k] +
            tt(' 次') +
            ' <span class="muted">' +
            Math.round((cnt[k] / total) * 100) +
            '%</span></span></div>'
        )
        .join('') +
      '</div></section>'
    );
  }

  /* ---------- 页面：设置 ---------- */
  const FIELDS = [
    ['segMin', tt('每段专注分钟数')],
    ['segReward', tt('每段直接奖励游戏分钟')],
    ['segTickets', tt('每段奖励券数')],
    ['segCap', tt('每天时长券上限（0 为不限）')],
    ['bankCapMin', tt('余额上限分钟（0 为不限）')],
    ['startMin', tt('启动奖所需分钟')],
    ['startTickets', tt('启动奖券数（0 为关闭）')],
    ['dailyTaskTickets', tt('每日任务每项券数')],
    ['dailyAllMin', tt('每日全清奖励分钟')],
    ['dailyAllTickets', tt('每日全清券数')],
    ['weeklyAllMin', tt('每周全清奖励分钟')],
    ['weeklyAllTickets', tt('每周全清券数')],
    ['pityN', tt('保底抽数')],
    ['critPct', tt('暴击概率 %')],
    ['roundTo', tt('游戏扣时取整分钟')],
  ];
  // 设置页按用途分组显示，每项一行：左边说明，右边输入框
  const FIELD_GROUPS = [
    [tt('专注时长'), ['segMin', 'segReward', 'segTickets', 'segCap']],
    [tt('启动奖'), ['startMin', 'startTickets']],
    [tt('任务完成'), ['dailyTaskTickets', 'dailyAllMin', 'dailyAllTickets', 'weeklyAllMin', 'weeklyAllTickets']],
    [tt('余额与抽奖'), ['bankCapMin', 'pityN', 'critPct', 'roundTo']],
  ];
  const fieldsHtml = cur =>
    FIELD_GROUPS.map(
      ([title, keys]) =>
        '<div class="setgroup"><h3>' +
        title +
        '</h3>' +
        keys
          .map(k => {
            const f = FIELDS.find(x => x[0] === k);
            return (
              '<label class="setrow"><span>' +
              f[1] +
              '</span><input type="number" inputmode="decimal" min="0" step="any" id="set-' +
              k +
              '" value="' +
              cur[k] +
              '"></label>'
            );
          })
          .join('') +
        '</div>'
    ).join('');
  function viewSettings() {
    const cur = S.settings,
      nq = (S.scheduled || []).filter(q => q.type === 'settings').length;
    let h =
      pageHead(tt('设置')) +
      // "上一步 / 撤销"放在设置页最上面（今天页不再显示）；做完操作时的提示气泡里也能撤销
      (S.undo
        ? '<section class="sec"><h2>' +
          tt('上一步') +
          '</h2><div class="row spread"><span class="grow">' +
          esc(S.undo.label) +
          '</span>' +
          (S.hist && S.hist.length ? '<button class="btn sm ghost" data-act="hist">' + tt('更早') + '</button>' : '') +
          '<button class="btn sm" data-act="undo">' +
          tt('撤销') +
          '</button></div></section>'
        : '') +
      tt(
        '<section class="sec"><h2>记录</h2><div class="row"><button class="btn" data-act="tab" data-tab="stats" data-back="settings">冒险记录（统计）</button><button class="btn" data-act="tab" data-tab="ledger" data-back="settings">全部流水</button></div></section>'
      );
    h += queueHtml();
    h +=
      tt('<section class="sec"><h2>奖励数值</h2><p class="small muted" style="margin:0">') +
      tt('下面是现在正在用的数值。保存时可以选择立即生效，或者排到以后的日子。') +
      (nq ? ' ' + tt('有 # 个数值修改在排队，见上面「准备生效的修改」。').replace('#', nq) : '') +
      '</p>' +
      fieldsHtml(cur) +
      '</section>';
    const mc = L.moneyCfg(S),
      mrow = mc.on ? ' y' : '';
    h +=
      tt('<section class="sec"><h2>奖池</h2>') +
      '<label class="check"><input type="checkbox" id="set-moneyOn"' +
      (mc.on ? ' checked' : '') +
      '>' +
      tt('开启零花钱（奖池里可以有日元的奖）') +
      '</label>' +
      (mc.on
        ? '<label class="setrow"><span>' +
          tt('每月最多发（日元，0 为不限）') +
          '</span><input type="number" inputmode="numeric" min="0" id="set-moneyCap" value="' +
          mc.cap +
          '"></label><p class="small muted" style="margin:0">' +
          tt('这个月已经发出 ') +
          yen(L.moneyPaid(S)) +
          tt('。到了上限就只会抽到游戏时间的奖。') +
          '</p>'
        : tt(
            '<p class="small muted" style="margin:0">打开后，奖池里的 S、A 两档会换成日元的奖（之后可以再改），每月有发放上限，防止花得太多。</p>'
          )) +
      (mc.on
        ? '<div class="row"><button class="btn sm" data-act="pool-allmoney">' +
          tt('全部换成零花钱（不玩游戏）') +
          '</button></div><p class="small muted" style="margin:0">' +
          tt(
            '不玩游戏的话，可以把五档都换成日元：D 30、C 50、B 100、A 300、S 1000，之后每档还能再改。想让银行只显示零花钱，在下面「银行显示」里选。'
          ) +
          '</p>'
        : '') +
      '<div class="inline' +
      mrow +
      ' small muted"><span>' +
      tt('稀有度') +
      '</span><span>' +
      tt('概率 %') +
      '</span><span>' +
      tt('数量') +
      '</span>' +
      (mc.on ? '<span>' + tt('单位') + '</span>' : '') +
      '</div>' +
      cur.pool
        .map(
          (p, i) =>
            '<div class="inline' +
            mrow +
            '"><b class="t' +
            p.k +
            '" style="font-family:var(--display)">' +
            rName(p.k) +
            '</b><input type="number" inputmode="decimal" min="0" step="any" id="pool-p-' +
            i +
            '" value="' +
            p.p +
            '" aria-label="' +
            p.k +
            tt(' 赏概率"><input type="number" inputmode="decimal" min="0" step="any" id="pool-m-') +
            i +
            '" value="' +
            p.m +
            '" aria-label="' +
            p.k +
            tt(' 赏数量">') +
            (mc.on
              ? '<select id="pool-u-' +
                i +
                '" aria-label="' +
                p.k +
                tt(' 赏单位') +
                '"><option value="min"' +
                (p.u === 'y' ? '' : ' selected') +
                '>' +
                tt('分钟') +
                '</option><option value="y"' +
                (p.u === 'y' ? ' selected' : '') +
                '>' +
                tt('日元') +
                '</option></select>'
              : '') +
            '</div>'
        )
        .join('') +
      whenHtml() +
      tt(
        '<p class="small" id="seterr" style="margin:0;color:var(--warn)"></p><div class="row"><button class="btn primary" data-act="save-settings">保存设置</button><button class="btn ghost" data-act="reset-settings">填回默认值</button></div></section>'
      );
    if (mc.on)
      h +=
        '<section class="sec"><h2>' +
        tt('银行显示') +
        '</h2><p class="small muted" style="margin:0">' +
        tt('只想看零花钱的话，可以不显示游戏时间。这个设置马上生效。') +
        '</p><div class="segctl">' +
        [
          ['both', '游戏时间和零花钱'],
          ['money', '只显示零花钱'],
        ]
          .map(([k, l]) => '<button data-act="bank-show" data-v="' + k + '" aria-pressed="' + (mc.show === k) + '">' + tt(l) + '</button>')
          .join('') +
        '</div></section>';
    h += tt(
      '<section class="sec"><h2>导入任务</h2><p class="small muted" style="margin:0">让 AI 写好一段文字，粘贴进来，任务就自动加好了。</p><div class="row"><button class="btn" data-act="imp-open">导入任务</button><button class="btn" data-act="imp-copy">复制给 AI 的说明</button></div></section>'
    );
    h +=
      tt('<section class="sec"><h2>备份</h2>') +
      (backupDue()
        ? '<p class="small" style="margin:0;color:var(--brass-hi)">' +
          tt('已经一周多没有备份了。有空的时候导出一份，或者打开「同步到 GitHub」。') +
          '</p>'
        : '') +
      tt('<p class="small muted" style="margin:0">') +
      tt('数据只保存在这台设备的这个浏览器里，换设备或清除 Safari 数据会丢失。') +
      tt('建议每周导出一次备份，存到“文件”App 或 iCloud，需要时再导入恢复。</p><div class="row">') +
      tt(
        '<button class="btn" data-act="export">导出备份</button><label class="btn" for="importfile" tabindex="0">导入备份</label><input type="file" id="importfile" accept=".json,application/json" hidden></div></section>'
      );
    h += langHtml() + calmHtml() + notifyHtml();
    h += ghSettingsHtml();
    h += creditSectionHtml();
    h +=
      tt('<section class="sec"><h2>关于</h2><p style="margin:0"><b class="num" style="color:var(--brass-hi)">版本 ') +
      APP_VERSION +
      '</b> <span class="small muted">· ' +
      tt('独立版') +
      ' · ' +
      APP_DATE +
      tt('</span></p></section>');
    // 比较大的板块做成可以折叠（默认收起，记住打开过的）
    [
      ['奖励数值', 'values'],
      ['奖池', 'pool'],
      ['备份', 'backup'],
      ['同步到 GitHub', 'gh'],
      ['借着玩与信用', 'credit'],
      ['关于', 'about'],
    ].forEach(([title, key]) => {
      h = foldSection(h, tt(title), key);
    });
    return h;
  }
  const foldOpen = {};
  document.addEventListener(
    'toggle',
    e => {
      const d = e.target;
      if (d && d.dataset && d.dataset.fold) foldOpen[d.dataset.fold] = d.open;
    },
    true
  );
  function foldSection(h, title, key) {
    const head = '<section class="sec"><h2>' + title + '</h2>',
      i = h.indexOf(head);
    if (i < 0) return h;
    const j = h.indexOf('</section>', i);
    if (j < 0) return h;
    return (
      h.slice(0, i) +
      '<details class="sec fold" data-fold="' +
      key +
      '"' +
      (foldOpen[key] ? ' open' : '') +
      '><summary><h2>' +
      title +
      '</h2></summary><div class="foldbody">' +
      h.slice(i + head.length, j) +
      '</div></details>' +
      h.slice(j + '</section>'.length)
    );
  }
  // 借着玩与信用：只写现在的等级和规则，不显示分数（看到分数会紧张）
  const CR_FIELDS = [
    ['plusClear', '前一天没有欠账：加几分'],
    ['plusRepay', '欠着，但比前一天少了：加几分'],
    ['minusStuck', '欠着，而且没有变少：扣几分'],
    ['deepMin', '欠超过多少分钟算「欠得深」'],
    ['minusDeep', '欠得深时再扣几分'],
    ['clearBonus', '把欠账全部还清的那天：再加几分'],
    ['watchBelow', '低于多少分进入「注意」'],
    ['pauseBelow', '低于多少分「暂停借款」'],
    ['watchLimit', '「注意」时最多能欠多少分钟'],
    ['remindMin', '借着玩时每隔多少分钟提醒一次'],
  ];
  function crFill(c) {
    CR_FIELDS.forEach(([k]) => {
      const e = $('#cr-' + k);
      if (e) e.value = c[k];
    });
    const b = $('#cr-borrow'),
      u = $('#cr-use');
    if (b) b.checked = !!c.borrow;
    if (u) u.checked = !!c.useCredit;
  }
  // 借着玩与信用：只写现在的等级和规则，不显示分数（看到分数会紧张）；规则可以修改
  function creditSectionHtml() {
    const k = L.creditCfg(S),
      tier = L.creditTier(L.ensureCredit(S).score, k);
    const desc = !k.borrow
      ? tt('现在不能借着玩：余额用完时不能开始游戏。')
      : !k.useCredit
        ? tt('现在不用信用限制，余额用完也能随时借着玩。')
        : tt('现在：') +
          '<b>' +
          creditName(S.credit.score) +
          '</b>' +
          tt('。') +
          {
            great: tt('还款记录很好，可以随时借着玩。'),
            good: tt('可以随时借着玩。'),
            watch: tt('还能借，但最多欠到 #。').replace('#', fmtMin(k.watchLimit)),
            paused: tt('欠着的时候暂时不能借，先还一部分就好。'),
          }[tier];
    const li = (zh, n) => '<li>' + tt(zh).replace('#', n) + '</li>';
    let h =
      '<section class="sec"><h2>' +
      tt('借着玩与信用') +
      '</h2><p style="margin:0">' +
      desc +
      '</p>' +
      '<p class="small muted" style="margin:0">' +
      tt('信用只看最近的还款情况：偶尔玩多了没关系，一直欠着、越欠越多才会变低。它只影响能不能借，不会扣你已经拿到的东西。') +
      '</p>';
    if (k.borrow && k.useCredit)
      h +=
        '<h3 style="font-size:15px;margin:4px 0 0">' +
        tt('每天凌晨 4:00 按前一天结束时的余额计算') +
        '</h3><ul class="small credlist">' +
        li('没有欠账：+#', k.plusClear) +
        li('欠着，但比前一天少了：+#', k.plusRepay) +
        li('欠着，而且没有变少：−#', k.minusStuck) +
        '<li>' +
        tt('欠超过 #：再 −').replace('#', fmtMin(k.deepMin)) +
        k.minusDeep +
        '</li>' +
        li('把欠账全部还清的那天：再 +#', k.clearBonus) +
        '</ul>' +
        '<h3 style="font-size:15px;margin:4px 0 0">' +
        tt('等级') +
        '</h3><ul class="small credlist">' +
        '<li>' +
        tt('80 分以上：优秀，随时可以借') +
        '</li><li>' +
        tt('# 分以上：良好，随时可以借').replace('#', k.watchBelow) +
        '</li>' +
        '<li>' +
        tt('# 分以上：注意，最多欠到 ').replace('#', k.pauseBelow) +
        fmtMin(k.watchLimit) +
        '</li><li>' +
        tt('# 分以下：暂停借款，欠着时不能开始游戏，有余额时照常玩').replace('#', k.pauseBelow) +
        '</li></ul>';
    h +=
      '<h3 style="font-size:15px;margin:8px 0 0">' +
      tt('修改规则') +
      '</h3><p class="small muted" style="margin:-6px 0 0">' +
      tt('想更严或更松，可以先点一个预设，再微调。') +
      '</p>' +
      '<div class="row">' +
      [
        ['loose', '宽松'],
        ['normal', '默认'],
        ['strict', '严格'],
      ]
        .map(([p, l]) => '<button class="btn sm" data-act="cr-preset" data-p="' + p + '">' + tt(l) + '</button>')
        .join('') +
      '</div>' +
      '<label class="check"><input type="checkbox" id="cr-borrow"' +
      (k.borrow ? ' checked' : '') +
      '>' +
      tt('允许借着玩（余额用完也能开始游戏）') +
      '</label>' +
      '<label class="check"><input type="checkbox" id="cr-use"' +
      (k.useCredit ? ' checked' : '') +
      '>' +
      tt('用信用限制借款（关掉就是随时都能借）') +
      '</label>' +
      '<div class="setgroup">' +
      CR_FIELDS.map(
        ([f, l]) =>
          '<label class="setrow"><span>' +
          tt(l) +
          '</span><input type="number" inputmode="numeric" min="0" id="cr-' +
          f +
          '" value="' +
          k[f] +
          '"></label>'
      ).join('') +
      '</div>' +
      whenHtml(null, null, 'cr') +
      '<p class="small" id="crerr" style="margin:0;color:var(--warn)"></p><div class="row"><button class="btn primary" data-act="save-credit">' +
      tt('保存信用规则') +
      '</button></div></section>';
    return h;
  }
  function saveCredit() {
    const err = $('#crerr'),
      c = { borrow: $('#cr-borrow').checked, useCredit: $('#cr-use').checked };
    CR_FIELDS.forEach(([k]) => {
      const v = $('#cr-' + k).value;
      c[k] = v === '' ? NaN : Math.round(Number(v));
    });
    const e = L.creditError(c);
    if (e) {
      err.textContent = tt(e);
      return;
    }
    const w = readWhen(err, 'cr');
    if (!w) return;
    if (!w.at && JSON.stringify(c) === JSON.stringify(L.creditCfg(S))) {
      toast(tt('数值和现在一样，没有需要修改的。'));
      return;
    }
    const u = begin(tt('修改借着玩与信用的规则'));
    if (!w.at) {
      S.settings = Object.assign({}, S.settings, { credit: c });
      toast(tt('设置已保存，立刻生效。'));
    } else {
      L.schedule(S, w.at, 'settings', { patch: { credit: c } }, Date.now());
      toast(queuedNote(w.at));
    }
    S.undo = u;
    save();
    renderMain();
  }
  function readSettings() {
    const s = clone(S.settings);
    FIELDS.forEach(f => {
      s[f[0]] = Number($('#set-' + f[0]).value);
      if ($('#set-' + f[0]).value === '') s[f[0]] = NaN;
    });
    s.pool = s.pool.map((p, i) => {
      const o = { k: p.k, p: Number($('#pool-p-' + i).value), m: Number($('#pool-m-' + i).value) },
        u = $('#pool-u-' + i);
      if (u ? u.value === 'y' : p.u === 'y') o.u = 'y';
      return o;
    });
    const cur = S.settings,
      on = $('#set-moneyOn') ? $('#set-moneyOn').checked : !!cur.moneyOn;
    if (!on) {
      // 零花钱关着时奖池里不该留日元档：没改过数量的换回默认的分钟数，改过的就当成分钟
      const dp = L.defaultSettings().pool;
      s.pool.forEach((x, i) => {
        if (cur.pool[i] && cur.pool[i].u === 'y') {
          delete x.u;
          if (x.m === cur.pool[i].m) x.m = dp[i] ? dp[i].m : x.m;
        }
      });
    }
    if (on || cur.moneyOn !== undefined) s.moneyOn = on;
    if ($('#set-moneyCap')) s.moneyCapMonth = $('#set-moneyCap').value === '' ? NaN : Math.round(Number($('#set-moneyCap').value));
    else if (on && s.moneyCapMonth == null) s.moneyCapMonth = 3000;
    if (on && !cur.moneyOn && !s.pool.some(x => x.u === 'y'))
      s.pool.forEach(x => {
        if (L.RECOMMEND_YEN[x.k]) {
          x.u = 'y';
          x.m = L.RECOMMEND_YEN[x.k];
        }
      }); // 刚打开零花钱：套用推荐奖池
    return s;
  }
  function saveSettings() {
    const s = readSettings(),
      err = L.settingsError(s);
    if (err) {
      $('#seterr').textContent = ttLabel(err);
      return;
    }
    const w = readWhen($('#seterr'));
    if (!w) return;
    if (!w.at && JSON.stringify(s) === JSON.stringify(S.settings)) {
      toast(tt('数值和现在一样，没有需要修改的。'));
      return;
    }
    const u = begin(tt('修改设置'));
    if (!w.at) {
      S.settings = s;
      toast(tt('设置已保存，立刻生效。'));
    } else {
      L.schedule(S, w.at, 'settings', { settings: s }, Date.now());
      toast(queuedNote(w.at));
    }
    S.undo = u;
    save();
    renderMain();
  }
  async function exportBackup() {
    let logs = {};
    try {
      logs = localLogs();
    } catch (e) {
      toast(tt('读取流水失败，备份里只包含当前余额和任务。'));
    }
    const data = JSON.stringify({ app: 'study-gacha-bank', v: 1, exported: new Date().toISOString(), state: plainState(S), logs }, null, 1);
    try {
      localStorage.setItem(LAST_EXPORT, String(Date.now()));
    } catch (e) {}
    modal = { type: 'copy', data };
    renderLayer();
  }
  function importBackup(file) {
    const fr = new FileReader();
    fr.onload = () => {
      let b = null;
      try {
        b = JSON.parse(fr.result);
      } catch (e) {}
      if (!b || !b.state || !Array.isArray(b.state.tasks) || !b.state.settings || !b.state.today || !b.state.week) {
        toast(tt('这个文件不是本页导出的备份，没有导入。'));
        return;
      }
      confirmBox(
        tt('用备份覆盖现在的数据？'),
        tt('备份时间：') +
          esc(b.exported || tt('未知')) +
          tt('<br>备份里的余额：') +
          fmtMin(b.state.bank || 0) +
          tt('，抽奖券 ') +
          (b.state.tickets || 0) +
          tt(' 张。<br><span class="small muted">现在的余额、任务和设置会被备份里的内容替换。</span>'),
        tt('覆盖并导入'),
        () => {
          S = b.state;
          S.timer = null;
          S.undo = null;
          S.hist = [];
          S.timerBase = null;
          L.migrate(S);
          checkRollover(Date.now());
          save();
          Object.keys(logCache).forEach(k => delete logCache[k]);
          ledgerKeys = null;
          const logs = b.logs || {};
          logChain = logChain
            .then(async () => {
              for (const k of Object.keys(logs)) {
                logCache[k] = logs[k];
                await writeLog(k);
              }
            })
            .catch(() => {
              toast(tt('有一部分流水没能导入。'));
            });
          toast(tt('已导入备份。'));
          render();
        }
      );
    };
    fr.readAsText(file);
  }

  /* ---------- 弹层 ---------- */
  function confirmBox(title, html, okLabel, fn) {
    modal = { type: 'confirm', title, html, okLabel, fn };
    renderLayer();
  }
  function closeModal() {
    if (modal && modal.type === 'adjust') longSnooze();
    modal = null;
    renderLayer();
    renderMain();
  }
  function modalHtml() {
    const m = modal;
    let b = '';
    if (m.type === 'legend') {
      return (
        tt('<div class="scrim legend" data-act="m-scrim"><div class="cheer" role="dialog" aria-modal="true" aria-label="抽到传说">') +
        '<div class="rays" aria-hidden="true"></div>' +
        tt('<div class="ctier tS">传说') +
        (m.count > 1 ? ' ×' + m.count : '') +
        '</div><div class="cmin">' +
        [m.min ? '+' + m.min + tt(' 分钟') : '', m.yen ? '+' + yen(m.yen) : ''].filter(Boolean).join(' · ') +
        tt('</div><button class="btn primary" data-act="m-close">收下</button></div></div>')
      );
    }
    if (m.type === 'sp-confirm') return spConfirmHtml(m);
    if (m.type === 'prog') b = progDetailHtml(m);
    else if (m.type === 'sp-new') b = spNewHtml(m);
    else if (m.type === 'info')
      b =
        '<h3>' +
        m.title +
        '</h3><p style="margin:0">' +
        m.html +
        '</p><div class="row"><button class="btn primary" data-act="m-close">' +
        tt('知道了') +
        '</button></div>';
    else if (m.type === 'confirm')
      b =
        '<h3>' +
        m.title +
        '</h3><p style="margin:0">' +
        m.html +
        '</p><div class="row"><button class="btn primary" data-act="m-ok">' +
        m.okLabel +
        tt('</button><button class="btn ghost" data-act="m-close">取消</button></div>');
    else if (m.type === 'adjust')
      b =
        (m.long
          ? '<h3>' +
            tt('计时已经超过 5 小时，是不是忘了停？') +
            '</h3><p style="margin:0">' +
            tt('计时器显示 ') +
            fmtMin(Math.floor(m.sec / 60)) +
            tt('。忘了停的话，填上实际学了多少分钟再结束；真的一直在学，就选「继续计时」。') +
            '</p>'
          : tt('<h3>这次计时超过 3 小时</h3><p style="margin:0">计时器显示 ') +
            fmtMin(Math.floor(m.sec / 60)) +
            tt('。如果中途忘了停，可以改成实际的分钟数。</p>')) +
        (m.committed
          ? '<p class="small muted" style="margin:0">' +
            tt(
              '途中已经结算了 # 分钟。填的比这少的话，这次已发的时长券和启动奖会收回，计时期间做过的其他操作（比如勾选特别任务）也会一起取消，再按填的分钟数重新结算。'
            ).replace('#', Math.floor(m.committed / 60)) +
            '</p>'
          : '') +
        tt('<label class="field">实际分钟数<input type="number" inputmode="numeric" min="0" id="adj" value="') +
        Math.floor(m.sec / 60) +
        tt(
          '"></label><div class="row"><button class="btn primary" data-act="m-adjust">确认并结束</button><button class="btn ghost" data-act="m-close">继续计时</button></div>'
        );
    else if (m.type === 'hist') b = histHtml();
    else if (m.type === 'syncc') b = syncConflictHtml();
    else if (m.type === 'note')
      b =
        tt('<h3>这一笔</h3>') +
        '<p class="muted small" style="margin:0">' +
        esc(m.label) +
        '</p>' +
        tt('<label class="field">备注<input type="text" id="note-in" maxlength="60" placeholder="比如：玩了哪个游戏" value="') +
        esc(m.note) +
        tt(
          '"></label><p class="small muted" style="margin:0">留空再保存，就是删掉备注。</p><div class="row"><button class="btn primary" data-act="m-note">保存</button><button class="btn ghost" data-act="m-close">取消</button></div>'
        ) +
        (m.fixable ? fixFormHtml(m) : '');
    else if (m.type === 'review') b = reviewHtml(m.off || 0);
    else if (m.type === 'wish')
      b =
        tt('<h3>加一个心愿</h3>') +
        tt('<label class="field">想要什么<input type="text" id="wish-name" maxlength="40" placeholder="比如：新耳机"></label>') +
        tt('<label class="field">价格（日元）<input type="number" inputmode="numeric" min="1" id="wish-price"></label>') +
        '<p class="small" id="merr" style="margin:0;color:var(--warn)"></p><div class="row"><button class="btn primary" data-act="wish-save">' +
        tt('加上') +
        '</button><button class="btn ghost" data-act="m-close">' +
        tt('取消') +
        '</button></div>';
    else if (m.type === 'spend')
      b =
        tt('<h3>花掉零花钱</h3><p class="muted small" style="margin:0">现在有 ') +
        yen(S.money || 0) +
        tt(
          '。</p><label class="field">金额<input type="number" inputmode="numeric" min="1" id="ys-amt"></label><label class="field">用在哪里（选填）<input type="text" id="ys-note" maxlength="60" placeholder="比如：奶茶"></label><p class="small" id="merr" style="margin:0;color:var(--warn)"></p><div class="row"><button class="btn primary" data-act="m-spend">花掉</button><button class="btn ghost" data-act="m-close">取消</button></div>'
        );
    else if (m.type === 'deduct')
      b =
        tt('<h3>手动扣除游戏时间</h3><p class="muted small" style="margin:0">忘记开计时就玩了的时候用。现在余额 ') +
        fmtMin(S.bank) +
        tt(
          '。</p><label class="field">扣除分钟数<input type="number" inputmode="numeric" min="1" id="ded"></label><label class="field">备注（选填）<input type="text" id="ded-note" maxlength="60" placeholder="比如：玩了哪个游戏"></label><p class="small" id="merr" style="margin:0;color:var(--warn)"></p><div class="row"><button class="btn primary" data-act="m-deduct">扣除</button><button class="btn ghost" data-act="m-close">取消</button></div>'
        );
    else if (m.type === 'copy')
      b =
        '<h3>' +
        (m.title || tt('复制备份内容')) +
        '</h3><p class="muted small" style="margin:0">' +
        (m.title
          ? tt('没能自动复制。请长按下面的文字，全选并复制，然后粘贴给 AI。')
          : tt('这里没法直接下载文件。请复制下面的内容，粘贴到一个文本文件里保存，文件名以 .json 结尾。')) +
        '</p><textarea id="copyta" readonly style="width:100%;height:160px;background:var(--ink);color:var(--text);border:1px solid var(--line);border-radius:10px;padding:10px;font-size:12px"></textarea>' +
        tt(
          '<div class="row"><button class="btn primary" data-act="m-copy">复制</button><button class="btn ghost" data-act="m-close">关闭</button></div>'
        );
    else if (m.type === 'import') b = importHtml();
    else if (m.type === 'task') {
      const x = m.task,
        isNew = !m.id,
        g = L.GROUPS.find(q => q.id === x.group),
        per = g.period;
      const note = '';
      b =
        '<h3>' +
        (isNew ? tt('添加任务到「') + tt(g.name) + tt('」') : tt('修改任务')) +
        '</h3>' +
        tt('<label class="field">名称<input type="text" id="t-name" maxlength="40" value="') +
        esc(x.name) +
        '"></label>' +
        tt('<label class="field">计时方式<select id="t-mode"><option value="up"') +
        (x.mode === 'up' ? ' selected' : '') +
        tt('>正计时</option><option value="down"') +
        (x.mode === 'down' ? ' selected' : '') +
        tt('>倒计时</option><option value="pomo"') +
        (x.mode === 'pomo' ? ' selected' : '') +
        tt('>番茄钟（25 分钟）</option></select></label>') +
        '<div id="t-down-wrap"' +
        (x.mode === 'down' ? '' : ' style="display:none"') +
        tt('><label class="field">倒计时分钟数<input type="number" inputmode="numeric" min="1" id="t-down" value="') +
        x.downMin +
        '"></label></div>';
      if (per !== 'once')
        b +=
          '<label class="check"><input type="checkbox" id="t-manual"' +
          (x.manual ? ' checked' : '') +
          tt('>手动勾选（用于上课这类没法计时的任务）</label>') +
          tt(
            '<div class="grid2"><label class="field">累计多少分钟算完成一次<input type="number" inputmode="numeric" min="1" id="t-th" value="'
          ) +
          x.threshold +
          '"></label>' +
          '<label class="field">' +
          (per === 'day' ? tt('每天') : tt('每周')) +
          tt('目标次数<input type="number" inputmode="numeric" min="1" id="t-tg" value="') +
          x.target +
          '"></label></div>' +
          '<div class="grid2"><label class="field">' +
          tt('开始日期（可不填）') +
          '<input type="date" id="t-start" value="' +
          esc(x.startDate || '') +
          '"></label>' +
          '<label class="field">' +
          tt('结束日期（可不填）') +
          '<input type="date" id="t-end" value="' +
          esc(x.endDate || '') +
          '"></label></div>' +
          '<p class="small muted" style="margin:-4px 0 0">' +
          tt('填了日期，任务只在这段时间里显示和计算奖励；不填就一直有效。') +
          '</p>';
      b += whenHtml();
      b +=
        (note ? '<p class="small muted" style="margin:0">' + note + '</p>' : '') +
        '<p class="small" id="merr" style="margin:0;color:var(--warn)"></p>' +
        tt(
          '<div class="row"><button class="btn primary" data-act="m-task-save">保存</button><button class="btn ghost" data-act="m-close">取消</button>'
        ) +
        (isNew
          ? tt('<span class="grow"></span><button class="btn ghost" data-act="imp-open">批量导入</button>')
          : tt('<span class="grow"></span><button class="btn ghost danger" data-act="m-task-del">删除任务</button>')) +
        '</div>';
    }
    return '<div class="scrim" data-act="m-scrim"><div class="sheet" role="dialog" aria-modal="true">' + b + '</div></div>';
  }
  const IMPORT_PROMPT =
    '以后我发任务给你，你就整理成「抽卡银行」能导入的格式。只输出整理好的几行，放在一个代码块里，不要加别的说明。\n' +
    '每行一个任务：分组｜名称｜选项……，字段之间用「｜」隔开，选项可以没有。\n' +
    '分组只能写：每日、每周、非必要、特别、长期。其中「特别」是一次性的事，做完拿奖励；「长期」是要分很多次慢慢推进的大事（读一本书、刷完一套题、整理一堆资料）。\n' +
    '特别任务最常用的写法：特别｜名称｜券数｜日期\n' +
    '券数你按事情大小估：5 到 15 分钟的小事 1 张，30 到 60 分钟 2 张，1 到 2 小时 3 张，更大的 4 到 6 张。写成「2券」。\n' +
    '日期写成「日期今天」「日期明天」「日期后天」，或者「日期12-05」。没有日期就不写。\n' +
    '长期任务的写法：长期｜名称｜共300页｜每30页1券｜截止12-31。只有「共多少」必须写（单位随便：页、章、题、个）；每几个算一格、每格几张券你按总量和难度估，大约分成 6 到 15 格，每格 1 到 2 张券；有死线才写「截止」。不要给长期任务写难度或步骤。\n' +
    '如果长期任务是一节节的课、一章章的内容，而且我给了每一节的标题，就用「分项」写法，不用写「共」：长期｜补课：宏观经济学｜分项第1节课：ガイダンス；第2节课：マクロ経済学とは；第3节课：国民所得の概念｜每格2券｜全部完成奖5券。每一项写成「名称：子标题」，项和项之间用「；」隔开，名称最多 30 个字，子标题最多 40 个字，最多 60 项。\n' +
    '每日、每周、非必要任务，需要时才加选项：倒计时25、番茄钟、手动、每周3次、满10分钟。每日、每周各最多 6 个。\n' +
    '特别任务也可以不写券数，改写难度：难度小（1券）、难度中（2券）、难度大（3券）、难度BOSS（5券）。一件事可以拆成几步，写成「步骤查资料、写初稿、改稿」（用「、」隔开，全部勾完才算完成）。\n' +
    '【限时】是当天要赶在几点前做完的事，会显示倒计时，准时完成多拿 1 张券：限时｜名称｜截止16:00｜难度中。必须写截止时间；日期不写就是今天。\n' +
    '更少用的（需要才写）：特别任务可以加「条件xxx」「每天」；几件特别任务放一组，写同一个「组名xxx」，并可以加「全部完成奖2券」。\n' +
    '如果我说的事比较大、而且我可能会拖着不开始（比如写报告、整理房间、复习一门课），除了完整的一项，再给一个「5 分钟版」，只要我肯开始就能拿奖励：同一个「组名」下写两行，例如：\n特别｜写报告（只做 5 分钟）｜1券｜组名写报告\n特别｜写报告（完整做完）｜3券｜组名写报告\n5 分钟版固定 1 张券，完整版按事情大小估。小事（15 分钟以内）不用拆。\n' +
    '我没说清楚的地方，用最常见的默认值，不要问我。\n' +
    '时间安排不用写，这个 App 不管几点做，只管做完了没有。\n' +
    '例子：\n特别｜交报告｜3券｜日期明天\n特别｜复习笔记｜2券｜日期12-05\n长期｜看完统计学教材｜共300页｜每30页1券｜截止12-31\n每日｜背单词｜倒计时25\n每周｜网课｜手动｜每周3次\n';
  // 打开零花钱后，说明里多一段「奖励日元」的写法（没打开时写日元会被拒绝，所以不放进说明）
  const MONEY_PROMPT =
    '奖励也可以直接给钱（日元）：特别任务写「奖励200日元」或「200日元」；长期任务写「每30页200日元」，「分项」的长期任务写「每格200日元」，全部完成再给写「全部完成奖500日元」。一个任务的奖励只写一种：券、分钟或日元。钱按事情大小估，小事 50 到 100，半小时到一小时 200 到 300，大事 500 以上；我没提钱的时候，仍然用券。\n';
  const importPrompt = () => IMPORT_PROMPT + (L.moneyCfg(S).on ? MONEY_PROMPT : '');
  function copyPrompt() {
    const done = () => toast(tt('已复制。发给 AI 就行；也可以存进 AI 的自定义指令里，以后直接发任务。'), 5000),
      fail = () => toast(tt('没能自动复制。请到「导入任务」窗口里长按那段说明，选择复制。'), 5000);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(importPrompt()).then(done).catch(fail);
      return;
    }
    const n = $('#imp-prompt');
    if (!n) {
      fail();
      return;
    }
    n.focus();
    n.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (e) {}
    ok ? done() : fail();
  }
  // 任务模板：就是现成的导入文字（格式见 IMPORT_PROMPT），点一下加进输入框，照常预览再添加
  const TEMPLATES = [
    ['读一本书', ['长期｜书名（改成你的书）｜共300页｜每30页1券｜全部完成奖3券']],
    ['上一门课', ['长期｜课程名（改成你的课）｜分项第1节；第2节；第3节；第4节；第5节；第6节；第7节；第8节｜每格1券｜全部完成奖3券']],
    [
      '写报告（先 5 分钟）',
      ['特别｜报告：先写 5 分钟｜组名：写报告｜1券', '特别｜报告：写完整版｜组名：写报告｜3券｜步骤：列提纲；写正文；检查一遍'],
    ],
    ['每天出门走走', ['特别｜出门走 10 分钟｜每天｜1券']],
    ['整理房间', ['特别｜整理房间｜2券｜步骤：桌面；地板；衣服']],
    ['每天背单词', ['每日｜背单词｜倒计时15｜满10分钟']],
  ];
  function importHtml() {
    const m = modal;
    if (m.step === 'preview') {
      const r = L.parseTaskImport(m.text, S),
        gname = id => tt(L.GROUPS.find(g => g.id === id).name);
      const mode = t =>
        t.manual
          ? tt('手动勾选')
          : t.mode === 'down'
            ? tt('倒计时 ') + t.downMin + tt(' 分钟')
            : t.mode === 'pomo'
              ? tt('番茄钟')
              : tt('正计时');
      const nSp = r.specials.reduce((a, g) => a + g.items.length, 0),
        nNew = r.items.length + nSp + r.progs.length,
        total = nNew;
      let h = tt('<h3>导入任务：确认</h3>');
      if (nNew) h += tt('<p class="small" style="margin:0">将要添加 ') + nNew + tt(' 个任务：</p>');
      if (r.items.length)
        h +=
          '<div style="display:flex;flex-direction:column;gap:6px">' +
          r.items
            .map(
              t =>
                '<div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;border-bottom:1px solid var(--line);padding:6px 0"><span><b>' +
                gname(t.group) +
                '</b>　' +
                esc(t.name) +
                '</span><span class="small muted">' +
                mode(t) +
                (t.manual ? '' : tt('，满 ') + t.threshold + tt(' 分钟')) +
                (t.target > 1 ? tt('，目标 ') + t.target + tt(' 次') : '') +
                (t.startDate ? tt('，开始 ') + esc(t.startDate) : '') +
                (t.endDate ? tt('，结束 ') + esc(t.endDate) : '') +
                '</span></div>'
            )
            .join('') +
          '</div>';
      if (nSp)
        h +=
          '<div style="display:flex;flex-direction:column;gap:6px">' +
          r.specials
            .map(g =>
              g.items
                .map(
                  x =>
                    '<div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;border-bottom:1px solid var(--line);padding:6px 0"><span><b>' +
                    tt('特别') +
                    '</b>　' +
                    esc(x.name) +
                    (g.name ? ' <span class="small muted">' + esc(g.name) + '</span>' : '') +
                    '</span><span class="small muted">' +
                    rewardText(x.min, x.tix, x.yen) +
                    (x.defaulted ? tt('（没写奖励，按 1 张）') : '') +
                    (g.repeat ? tt('，每天') : '') +
                    (g.date ? tt('，') + esc(g.date) : '') +
                    (g.dueTime ? tt('，') + g.dueTime + tt(' 前（限时）') : '') +
                    (x.cond ? tt('，条件：') + esc(x.cond) : '') +
                    (x.steps && x.steps.length ? tt('，步骤 ') + x.steps.length + tt(' 个') : '') +
                    (g.bonusMin || g.bonusTix ? tt('，全部完成再 ') + rewardText(g.bonusMin, g.bonusTix, g.bonusYen) : '') +
                    (x.ignored && x.ignored.length ? tt('（没用上：') + esc(x.ignored.join('、')) + tt('）') : '') +
                    '</span></div>'
                )
                .join('')
            )
            .join('') +
          '</div>';
      if (r.progs.length)
        h +=
          '<div style="display:flex;flex-direction:column;gap:6px">' +
          r.progs
            .map(
              x =>
                '<div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;border-bottom:1px solid var(--line);padding:6px 0"><span><b>' +
                tt('长期') +
                '</b>　' +
                esc(x.name) +
                '</span><span class="small muted">' +
                (x.mode === 'items'
                  ? tt('分 ') +
                    x.items.length +
                    tt(' 项（') +
                    esc(x.items[0].name) +
                    (x.items.length > 1 ? tt(' 等') : '') +
                    tt('），每项 ') +
                    rewardText(x.stepMin, x.stepTix, 0)
                  : tt('共 ') +
                    x.total +
                    ' ' +
                    esc(x.unit) +
                    tt('，每 ') +
                    x.step +
                    ' ' +
                    esc(x.unit) +
                    tt(' 一格，每格 ') +
                    rewardText(x.stepMin, x.stepTix, x.stepYen)) +
                (x.bonusMin || x.bonusTix ? tt('，全部完成再 ') + rewardText(x.bonusMin, x.bonusTix, x.bonusYen) : '') +
                (x.date ? tt('，开始 ') + esc(x.date) : '') +
                (x.due ? tt('，截止 ') + esc(x.due) : '') +
                '</span></div>'
            )
            .join('') +
          '</div>';
      if (r.plans.length)
        h += tt('<p class="small muted" style="margin:0">时间安排不在这个 App 里做（请放在你的日历里），带时间的安排已忽略。</p>');
      if (!total) h += tt('<p style="margin:0">没有可以添加的任务。</p>');
      if (r.skipped.length)
        h += tt('<p class="small muted" style="margin:0">跳过（已经有同名任务）：') + r.skipped.map(x => esc(x.name)).join('、') + '</p>';
      if (r.errors.length)
        h +=
          tt('<p class="small" style="margin:0;color:var(--warn)">这几行看不懂，没有添加：</p>') +
          '<div class="small" style="display:flex;flex-direction:column;gap:4px">' +
          r.errors
            .map(
              e =>
                '<div>' +
                tt('第 ') +
                e.n +
                tt(' 行：') +
                esc(e.text) +
                '<br><span class="muted">' +
                tt(e.why) +
                esc(e.bit) +
                '</span></div>'
            )
            .join('') +
          '</div>';
      return (
        h +
        '<div class="row">' +
        (total ? tt('<button class="btn primary" data-act="imp-ok">确认添加</button>') : '') +
        tt('<button class="btn ghost" data-act="imp-back">返回修改</button><button class="btn ghost" data-act="m-close">取消</button>') +
        '</div>'
      );
    }
    return (
      tt(
        '<h3>导入任务</h3><p class="muted small" style="margin:0">让 AI 按固定格式写好任务，复制后粘贴到下面。每行一个任务，添加前会先给你看一遍。</p>'
      ) +
      '<div class="tpls"><span class="small muted">' +
      tt('模板（点一下加进下面，名字和数字可以改）：') +
      '</span><div class="row" style="flex-wrap:wrap;gap:6px">' +
      TEMPLATES.map((t, i) => '<button class="btn sm" data-act="imp-tpl" data-i="' + i + '">' + tt(t[0]) + '</button>').join('') +
      '</div></div>' +
      tt('<label class="field">任务文字') +
      '<textarea id="imp-text" rows="8" placeholder="每日｜背单词｜倒计时25｜满20分钟&#10;每周｜网课｜手动｜每周3次&#10;非必要｜整理书桌｜正计时" style="width:100%;resize:vertical">' +
      esc(m.text || '') +
      '</textarea></label>' +
      tt(
        '<details open><summary class="small">给 AI 的说明</summary><p class="small muted" style="margin:6px 0 0">第一次用：先把这段说明发给 AI。它写得像长期指令，也可以存进 AI 的自定义指令或记忆里，以后直接发任务就行。</p>'
      ) +
      '<textarea id="imp-prompt" readonly rows="7" style="width:100%;margin-top:8px">' +
      esc(importPrompt()) +
      tt(
        '</textarea><div class="row" style="margin-top:6px"><button class="btn sm" data-act="imp-copy">复制说明</button></div></details>'
      ) +
      tt(
        '<div class="row"><button class="btn primary" data-act="imp-preview">下一步：预览</button><button class="btn ghost" data-act="m-close">取消</button></div>'
      )
    );
  }
  function importApply() {
    const r = L.parseTaskImport(modal.text, S),
      nSp = r.specials.reduce((a, g) => a + g.items.length, 0),
      total = r.items.length + nSp + r.progs.length;
    if (!total) {
      modal.step = 'in';
      renderLayer();
      return;
    }
    const u = begin(tt('导入任务：') + total + tt(' 个'));
    r.items.forEach(t => {
      S.seq = (S.seq || 0) + 1;
      S.tasks.push(
        L.newTask('t' + S.seq, t.name, t.group, {
          mode: t.mode,
          downMin: t.downMin,
          manual: t.manual,
          threshold: t.threshold,
          target: t.target,
          startDate: t.startDate,
          endDate: t.endDate,
        })
      );
    });
    r.specials.forEach(g =>
      L.newSpecial(
        S,
        {
          name: g.name,
          date: g.date,
          dueTime: g.dueTime,
          repeat: g.repeat,
          bonusMin: g.bonusMin,
          bonusTix: g.bonusTix,
          items: g.items.map(x => ({ name: x.name, min: x.min, tix: x.tix, cond: x.cond, steps: x.steps })),
        },
        Date.now()
      )
    );
    r.progs.forEach(x => L.newSpecial(S, x, Date.now()));
    if (nSp || r.progs.length) collapsed.special = false;
    const ev = L.settle(S);
    logAppend(ev);
    celebrate(ev);
    const addN = r.items.length + nSp + r.progs.length;
    S.undo = u;
    save();
    closeModal();
    toastUndo(addN ? tt('已添加 ') + addN + tt(' 个任务。') : '');
  }
  // 编辑任务的窗口：把输入框里现在的内容读回草稿
  function taskDraftRead() {
    const m = modal;
    if (!m || m.type !== 'task') return;
    const t = m.task,
      v = id => {
        const el = $('#' + id);
        return el ? el.value : null;
      };
    if (v('t-name') !== null) t.name = v('t-name');
    if (v('t-mode') !== null) t.mode = v('t-mode');
    if (v('t-down') !== null) t.downMin = Number(v('t-down')) || t.downMin;
    if ($('#t-manual')) t.manual = $('#t-manual').checked;
    if (v('t-th') !== null) t.threshold = Number(v('t-th')) || t.threshold;
    if (v('t-tg') !== null) t.target = Number(v('t-tg')) || t.target;
    if (v('t-start') !== null) t.startDate = v('t-start') || null;
    if (v('t-end') !== null) t.endDate = v('t-end') || null;
  }
  function saveTask() {
    const m = modal,
      name = $('#t-name').value.trim(),
      err = $('#merr');
    if (!name) {
      err.textContent = tt('请给任务起个名字。');
      return;
    }
    const mode = $('#t-mode').value,
      downMin = Math.max(1, Math.round(Number($('#t-down').value) || 25));
    const g = L.GROUPS.find(q => q.id === m.task.group),
      now = Date.now();
    const startDate = ($('#t-start') || {}).value || null,
      endDate = ($('#t-end') || {}).value || null;
    if (startDate && endDate && endDate < startDate) {
      err.textContent = tt('结束日期不能早于开始日期。');
      return;
    }
    taskDraftRead();
    const fields = {
      name,
      mode,
      downMin,
      manual: $('#t-manual').checked,
      threshold: Math.max(1, Math.round(Number($('#t-th').value) || 10)),
      target: Math.max(1, Math.round(Number($('#t-tg').value) || 1)),
      startDate,
      endDate,
    };
    const w = readWhen(err);
    if (!w) return;
    if (
      !m.id &&
      (g.id === 'daily' || g.id === 'weekly') &&
      S.tasks.filter(x => x.group === g.id && !L.isEnded(S, x)).length +
        (S.scheduled || []).filter(q => q.type === 'task-add' && q.data.group === g.id).length >=
        6
    ) {
      err.textContent = tt('「') + tt(g.name) + tt('」最多放 6 个任务。任务少一点，更容易全部完成。');
      return;
    }
    const u = begin((m.id ? tt('修改任务：') : tt('添加任务：')) + name);
    if (w.at) {
      if (m.id) L.schedule(S, w.at, 'task-edit', { id: m.id, fields }, now);
      else L.schedule(S, w.at, 'task-add', Object.assign({ group: g.id }, fields), now);
      S.undo = u;
      save();
      closeModal();
      toastUndo(queuedNote(w.at));
      return;
    }
    if (!m.id) {
      S.seq = (S.seq || 0) + 1;
      S.tasks.push(L.newTask('t' + S.seq, name, g.id, fields));
    } else {
      const x = S.tasks.find(q => q.id === m.id);
      if (!x) {
        closeModal();
        return;
      }
      Object.assign(x, fields);
    }
    const ev = L.settle(S);
    logAppend(ev);
    celebrate(ev);
    S.undo = u;
    save();
    closeModal();
  }
  function deleteTask() {
    const m = modal,
      x = S.tasks.find(q => q.id === m.id);
    if (!x) {
      closeModal();
      return;
    }
    confirmBox(
      tt('删除「') + esc(x.name) + tt('」？'),
      tt('已经记录的专注时间和奖励不受影响。') + whenHtml() + '<p class="small" id="merr" style="margin:0;color:var(--warn)"></p>',
      tt('删除'),
      w => {
        if (w && w.at) {
          act(tt('删除任务：') + x.name, () => L.schedule(S, w.at, 'task-del', { id: x.id }, Date.now()));
          save();
          render();
          toastUndo(queuedNote(w.at));
          return;
        }
        const ev = act(tt('删除任务：') + x.name, () => {
          S.tasks = S.tasks.filter(q => q.id !== x.id);
          const e = L.settle(S);
          logAppend(e);
          return e;
        });
        celebrate(ev);
        save();
        render();
      }
    );
  }

  /* ---------- 渲染 ---------- */
  // 语言切换：两种语言都写出来，不经过翻译
  // 备份提醒：用了一周以上，而且一周多既没有同步成功、也没有导出过，就在设置页提一句（只是提醒，不催）
  const LAST_EXPORT = 'bank-last-export',
    WEEK_MS = 7 * 86400000;
  function backupDue() {
    const now = Date.now(),
      c = ghCfg();
    let ex = 0;
    try {
      ex = +localStorage.getItem(LAST_EXPORT) || 0;
    } catch (e) {}
    const created = S && S.created ? Date.parse(S.created) : now;
    return now - created > WEEK_MS && now - Math.max(ex, (c && c.lastOk) || 0) > WEEK_MS;
  }
  // 少一点动画：只存在这台设备上（localStorage 的 bank-calm），html 上加 calm 类，CSS 里关掉所有动画和过渡
  const calmOn = () => document.documentElement.classList.contains('calm');
  const calmHtml = () =>
    '<section class="sec"><h2>' +
    tt('动画') +
    '</h2><p class="small muted" style="margin:0">' +
    tt('累的时候可以关掉动画，抽奖、滑动确认都会直接显示结果。只影响这台设备。') +
    '</p><div class="segctl">' +
    [
      ['0', '正常'],
      ['1', '少一点动画'],
    ]
      .map(
        ([k, l]) => '<button data-act="calm" data-v="' + k + '" aria-pressed="' + ((k === '1') === calmOn()) + '">' + tt(l) + '</button>'
      )
      .join('') +
    '</div></section>';
  function notifyHtml() {
    if (!('Notification' in window)) return '';
    const denied = Notification.permission === 'denied';
    return (
      '<section class="sec"><h2>' +
      tt('系统通知') +
      '</h2><p class="small muted" style="margin:0">' +
      tt('倒计时到点、游戏时间快用完、借着玩的提醒，在 App 切到后台时也弹系统通知。') +
      '</p><p class="small muted" style="margin:0">' +
      tt('限制：只有 App 还开着（切到后台不久）时才有用，完全关掉就收不到；iPhone、iPad 要先「添加到主屏幕」，从主屏幕打开才能用。') +
      '</p>' +
      (denied
        ? '<p class="small" style="margin:0;color:var(--warn)">' +
          tt('通知被系统关掉了。要用的话，请在手机的「设置」里允许这个 App 发通知。') +
          '</p>'
        : '<div class="segctl">' +
          [
            ['0', '不用'],
            ['1', '打开'],
          ]
            .map(
              ([k, l]) =>
                '<button data-act="notify" data-v="' + k + '" aria-pressed="' + ((k === '1') === notifyOn()) + '">' + tt(l) + '</button>'
            )
            .join('') +
          '</div>') +
      '</section>'
    );
  }
  const langHtml = () =>
    '<section class="sec"><h2>语言 / Language</h2><div class="row"><button class="btn' +
    (window.LANG !== 'en' ? ' primary' : '') +
    '" data-act="lang" data-l="zh">中文</button><button class="btn' +
    (window.LANG === 'en' ? ' primary' : '') +
    '" data-act="lang" data-l="en">English</button></div></section>';
  function viewOnboard() {
    const st = L.initialState(Date.now());
    return (
      tt(
        '<div class="center" style="align-items:stretch;text-align:left;max-width:520px;margin:0 auto"><h1 style="font-size:30px;color:var(--brass-hi)">抽卡银行</h1>'
      ) +
      tt('<p style="margin:0">做事换游戏时间和抽奖券。只有奖励，没有惩罚：已经拿到的时间不会过期，也不会被扣掉。</p>') +
      tt('<div class="note">数据会保存在这台设备的浏览器里。已有备份的话，开始后到“设置”导入即可。</div>') +
      tt('<section class="sec"><h2>会先放进这些任务</h2>') +
      L.GROUPS.map(
        g =>
          '<div class="small"><span class="muted">' +
          tt(g.name) +
          tt('：</span>') +
          st.tasks
            .filter(x => x.group === g.id)
            .map(x => esc(tt(x.name)))
            .join(tt('、')) +
          '</div>'
      ).join('') +
      tt('<p class="small muted" style="margin:0">任务之后都可以改。第一天的修改立刻生效。</p></section>') +
      tt('<button class="btn primary" data-act="create">开始使用，领取 55 分钟测试礼包</button>') +
      langHtml() +
      '</div>'
    );
  }
  function renderMain() {
    const top = main.scrollTop;
    tabs.hidden = phase !== 'ready';
    if (phase === 'loading') return;
    if (phase === 'onboard') {
      main.innerHTML = viewOnboard();
      renderSide();
      return;
    }
    main.innerHTML = ttPlural(
      view === 'draw'
        ? viewDraw()
        : view === 'stats'
          ? viewStats()
          : view === 'ledger'
            ? viewLedger()
            : view === 'settings'
              ? viewSettings()
              : viewToday()
    );
    const cur = view === 'stats' || view === 'ledger' ? backTo : view;
    tabs.querySelectorAll('button').forEach(b => {
      if (b.dataset.tab === cur) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    main.scrollTop = top;
    renderSide();
    updateClock(Date.now());
  }
  // 大屏的常驻面板：余额和抽奖券、正在计时、今日进度、最近流水（竖屏时只显示前几项，CSS 控制）
  let sideLoading = false;
  function renderSide() {
    if (!side) return;
    if (!bigMQ.matches || phase !== 'ready' || !S) {
      if (!side.hidden) {
        side.hidden = true;
        side.innerHTML = '';
      }
      return;
    }
    if (!ledgerKeys && !sideLoading) {
      sideLoading = true;
      openLedger();
    } // 最近流水要先把流水读进来
    const top = side.scrollTop;
    side.hidden = false;
    side.innerHTML = ttPlural(bankHtml() + runningHtml('runS') + daylineHtml(Date.now()) + recentHtml());
    side.scrollTop = top;
    updateClock(Date.now());
  }
  function renderLayer() {
    let h = '';
    if (phase === 'ready' && S && S.timer && overlayOpen) {
      const t = S.timer;
      h +=
        '<div class="overlay' +
        (t.kind === 'play' ? ' play' : '') +
        (t.paused ? ' paused' : '') +
        tt('"><button class="btn ghost sm close" data-act="ov-close">收起</button>') +
        '<div class="task">' +
        esc(nm(t.name)) +
        '</div><div class="circle"><svg viewBox="0 0 100 100" aria-hidden="true">' +
        RUNES +
        '<circle class="track" cx="50" cy="50" r="41"/><circle class="arc" id="arc" cx="50" cy="50" r="41" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"/></svg><div class="clock" id="clock"></div></div><div class="hint" id="hint"></div>' +
        '<div class="row" style="justify-content:center"><button class="btn" data-act="pause">' +
        (t.paused ? tt('继续') : tt('暂停')) +
        tt(
          '</button><button class="btn primary" data-act="stop">结束</button></div><button class="btn ghost sm" data-act="abandon">放弃这次计时</button></div>'
        );
    }
    if (modal) h += modalHtml();
    layer.innerHTML = ttPlural(h);
    if (modal && modal.type === 'copy') {
      const ta = $('#copyta');
      if (ta) ta.value = modal.data;
    }
    updateClock(Date.now());
  }
  function render() {
    renderMain();
    if (!modal) renderLayer();
  }
  function setView(v) {
    view = v;
    lastDraw = v === 'draw' ? lastDraw : null;
    if (v === 'ledger' || v === 'stats' || v === 'draw') openLedger();
    main.scrollTop = 0;
    renderMain();
  }

  /* ---------- 事件 ---------- */
  const ACT = {
    tab: el => {
      if (el.dataset.back) backTo = el.dataset.back;
      setView(el.dataset.tab);
    },
    create: () => {
      S = localizeDefaults(L.initialState(Date.now()));
      phase = 'ready';
      save();
      logAppend([{ label: '测试礼包', min: 55, tix: 0 }]);
      render();
      toast(tt('银行开好了，里面有 55 分钟。'));
    },
    play: () => startTimer('play'),
    free: () => startTimer('study', null),
    start: el =>
      startTimer(
        'study',
        S.tasks.find(x => x.id === el.dataset.id)
      ),
    check: el => {
      const x = S.tasks.find(q => q.id === el.dataset.id);
      if (!x) return;
      const ev = act(tt('勾选：') + x.name, () => {
        const e = L.manualCheck(S, x.id);
        logAppend(e);
        return e;
      });
      save();
      render();
      celebrate(ev);
    },
    'temp-done': el => {
      const x = S.tasks.find(q => q.id === el.dataset.id);
      if (!x) return;
      const s = S.settings,
        enough = (x.totalSec || 0) >= s.tempMinMin * 60;
      const msg = enough
        ? S.today.tempReward
          ? tt('今天已经领过临时任务的券了，这次不再发券。')
          : tt('完成后获得 ') + s.tempTickets + tt(' 张抽奖券。')
        : tt('这个任务累计计时还不到 ') + s.tempMinMin + tt(' 分钟，现在完成不会发券。');
      confirmBox(
        tt('完成「') + esc(x.name) + tt('」？'),
        msg + tt('<br><span class="small muted">完成后它会从列表里移走。</span>'),
        tt('完成'),
        () => {
          const ev = act(tt('完成临时任务：') + x.name, () => {
            const e = L.completeTemp(S, x.id);
            logAppend(e);
            return e;
          });
          save();
          render();
          celebrate(ev);
        }
      );
    },
    collapse: el => {
      collapsed[el.dataset.g] = !collapsed[el.dataset.g];
      renderMain();
    },
    add: el => {
      modal = { type: 'task', id: null, task: Object.assign(L.newTask('', '', el.dataset.g), { rows: [] }) };
      renderLayer();
      const n = $('#t-name');
      if (n) n.focus();
    },
    edit: el => {
      const x = S.tasks.find(q => q.id === el.dataset.id);
      if (!x) return;
      modal = { type: 'task', id: x.id, task: Object.assign({}, x) };
      renderLayer();
    },
    spend: () => {
      modal = { type: 'spend' };
      renderLayer();
      const n = $('#ys-amt');
      if (n) n.focus();
    },
    'bank-show': el => {
      S.settings = Object.assign({}, S.settings, { bankShow: el.dataset.v === 'money' ? 'money' : 'both' });
      save();
      render();
    },
    'm-spend': () => {
      const v = Math.round(Number($('#ys-amt').value));
      if (!(v > 0)) {
        $('#merr').textContent = tt('请输入大于 0 的金额。');
        return;
      }
      if (v > (S.money || 0)) {
        $('#merr').textContent = tt('零花钱不够，现在只有 ') + yen(S.money || 0) + tt('。');
        return;
      }
      const note = ($('#ys-note').value || '').trim().slice(0, NOTE_MAX);
      const got = act(tt('花掉 ') + yen(v), () => {
        const a = L.spendMoney(S, v);
        if (a) logAppend([{ label: '花掉零花钱', min: 0, tix: 0, yen: -a, note }]);
        return a;
      });
      save();
      closeModal();
      toast(tt('已花掉 ') + yen(got) + tt('。现在还有 ') + yen(S.money || 0) + tt('。'));
    },
    'wish-open': () => {
      modal = { type: 'wish' };
      renderLayer();
      const n = $('#wish-name');
      if (n) n.focus();
    },
    'wish-save': () => {
      const name = $('#wish-name').value,
        price = $('#wish-price').value;
      if (!String(name).trim()) return void ($('#merr').textContent = tt('请写想要什么。'));
      if (!(Math.round(Number(price)) > 0)) return void ($('#merr').textContent = tt('请输入大于 0 的价格。'));
      if (!L.addWish(S, name, price)) return void ($('#merr').textContent = tt('心愿单最多 20 个。'));
      save();
      closeModal();
      renderMain();
    },
    'wish-del': el => {
      const w = (S.wishes || []).find(x => x.id === el.dataset.id);
      if (!w) return;
      confirmBox(tt('删除这个心愿？'), esc(w.name) + ' · ' + yen(w.price), tt('删除'), () => {
        L.removeWish(S, w.id);
        save();
        renderMain();
      });
    },
    'wish-buy': el => {
      const w = (S.wishes || []).find(x => x.id === el.dataset.id);
      if (!w) return;
      confirmBox(
        tt('买了「') + esc(w.name) + tt('」？'),
        tt('会从零花钱里扣掉 ') + yen(w.price) + tt('，记进流水。可以撤销。'),
        tt('买了'),
        () => {
          const got = act(tt('心愿：') + w.name, () => {
            const a = L.buyWish(S, w.id, Date.now());
            if (a) logAppend([{ label: '心愿：' + w.name, min: 0, tix: 0, yen: -a }]);
            return a;
          });
          save();
          renderMain();
          if (got) toastUndo(tt('恭喜！花掉 ') + yen(got) + tt('，现在还有 ') + yen(S.money || 0) + tt('。'));
        }
      );
    },
    deduct: () => {
      modal = { type: 'deduct' };
      renderLayer();
      const n = $('#ded');
      if (n) n.focus();
    },
    'ov-open': () => {
      overlayOpen = true;
      renderLayer();
    },
    'ov-close': () => {
      overlayOpen = false;
      renderLayer();
    },
    pause: pauseTimer,
    stop: stopTimer,
    tpage: el => setTodayPage(el.dataset.p),
    'sp-filter': el => {
      spFilter = el.dataset.f;
      try {
        localStorage.setItem('bank-sp-filter', spFilter);
      } catch (e) {}
      renderMain();
    },
    'sp-fold': el => {
      const id = el.dataset.id;
      if (spOpen.has(id)) spOpen.delete(id);
      else spOpen.add(id);
      try {
        localStorage.setItem('bank-sp-open', JSON.stringify([...spOpen]));
      } catch (e) {}
      renderMain();
    },
    'sp-kind': el => {
      spDraftRead();
      modal.draft.kind = el.dataset.k;
      if (!modal.draft.p) modal.draft.p = newProgDraft();
      renderLayer();
    },
    'sp-pmode': el => {
      spDraftRead();
      modal.draft.p.mode = el.dataset.m;
      renderLayer();
    },
    'pg-madd': () => {
      spDraftRead();
      const p = modal.draft.p;
      p.marks.push({ name: tt('第 # 章').replace('#', p.marks.length + 1), at: '', amt: '', type: 'min' });
      renderLayer();
    },
    'pg-mrm': el => {
      spDraftRead();
      modal.draft.p.marks.splice(+el.dataset.i, 1);
      renderLayer();
    },
    'pg-iadd': () => {
      spDraftRead();
      modal.draft.p.items.push({ name: '', amt: '', type: 'min' });
      renderLayer();
    },
    'pg-irm': el => {
      spDraftRead();
      modal.draft.p.items.splice(+el.dataset.i, 1);
      renderLayer();
    },
    'pg-gen': () => {
      spDraftRead();
      const p = modal.draft.p,
        n = Math.min(200, Math.round(Number(p.gn))),
        a = Math.round(Number(p.ga));
      if (!(n > 0)) {
        $('#merr').textContent = tt('"一共几条"要填大于 0 的数字。');
        return;
      }
      const keep = p.items.filter(x => x.done || (x.name || '').trim()),
        start = keep.length;
      for (let i = 1; i <= n; i++) keep.push({ name: tt(p.gf).replace('#', start + i), amt: a > 0 ? String(a) : '', type: p.gt });
      p.items = keep;
      renderLayer();
    },
    'pg-time': el => {
      const g = (S.specials || []).find(x => x.id === el.dataset.id);
      if (!g) return;
      const it = el.dataset.i ? g.items.find(x => x.id === el.dataset.i) : null;
      if (el.dataset.i && !it) return;
      closeModal();
      startTimer('study', {
        id: it ? it.id : g.id,
        name: g.name + (it ? ' · ' + it.name : ''),
        mode: 'up',
        downMin: 25,
        rec: true,
        pg: g.id,
      });
    },
    'pg-open': el => {
      modal = { type: 'prog', gid: el.dataset.id };
      renderLayer();
    },
    'pg-cell': el => {
      modal = { type: 'sp-confirm', step: 'ask', gid: el.dataset.id, prog: { gid: el.dataset.id, to: +el.dataset.to } };
      renderLayer();
    },
    'pg-jump': el => {
      const g = S.specials.find(x => x.id === el.dataset.id),
        v = Math.round(Number($('#pg-to').value));
      if (!g) return;
      if (!(v > g.cur)) {
        $('#merr').textContent = tt('要填比现在的进度（#）大的数字。').replace('#', g.cur);
        return;
      }
      modal = { type: 'sp-confirm', step: 'ask', gid: g.id, prog: { gid: g.id, to: Math.min(v, g.total) } };
      renderLayer();
    },
    'pg-next': el => {
      const g = (S.specials || []).find(x => x.id === el.dataset.id);
      if (!g || L.progDone(g)) return;
      if (g.mode === 'count') {
        const to = Math.min((g.paid + 1) * g.step, g.total);
        modal = { type: 'sp-confirm', step: 'ask', gid: g.id, prog: { gid: g.id, to } };
      } else {
        const it = g.items.find(x => !x.done);
        if (!it) return;
        modal = { type: 'sp-confirm', step: 'ask', gid: g.id, prog: { gid: g.id, iid: it.id } };
      }
      renderLayer();
    },
    'pg-tick': el => {
      modal = { type: 'sp-confirm', step: 'ask', gid: el.dataset.id, prog: { gid: el.dataset.id, iid: el.dataset.i } };
      renderLayer();
    },
    'sp-add': () => {
      modal = {
        type: 'sp-new',
        draft: {
          kind: 'normal',
          p: newProgDraft(),
          name: '',
          date: '',
          gap: false,
          gapDays: '3',
          gapAmt: '',
          gapType: 'min',
          bonus: '',
          bonusType: 'min',
          items: [{ name: '', amt: '', type: 'min', cond: '', steps: '', showCond: false }],
        },
      };
      renderLayer();
    },
    'sp-tier': el => {
      spDraftRead();
      const it = modal.draft.items[Number(el.dataset.i)];
      if (!it) return;
      it.amt = String(L.TIERS[el.dataset.k]);
      it.type = 'tix';
      renderLayer();
    },
    'sp-step': el => {
      const x = L.findSpecialItem(S, el.dataset.i);
      if (!x) return;
      act(tt('勾选步骤：') + x.name, () => L.toggleStep(S, el.dataset.g, el.dataset.i, Number(el.dataset.s), Date.now()));
      save();
      render();
      if (modal) renderLayer();
    },
    'sp-more': () => {
      spDraftRead();
      modal.draft.items.push({ name: '', amt: '', type: 'min', cond: '', steps: '', showCond: false });
      renderLayer();
      const n = modal.draft.items.length - 1,
        el = $('#sp-n' + n);
      if (el) el.focus();
    },
    'sp-rm': el => {
      spDraftRead();
      modal.draft.items.splice(Number(el.dataset.i), 1);
      renderLayer();
    },
    'sp-cond': el => {
      spDraftRead();
      modal.draft.items[Number(el.dataset.i)].showCond = true;
      renderLayer();
      const c = $('#sp-c' + el.dataset.i);
      if (c) c.focus();
    },
    'sp-save': spSave,
    'sp-start': el => {
      const it = L.findSpecialItem(S, el.dataset.i);
      if (it) startTimer('study', { id: it.id, name: it.name, mode: 'up', downMin: 25 });
    },
    'sp-done': el => {
      modal = { type: 'sp-confirm', step: 'ask', gid: el.dataset.g, iid: el.dataset.i };
      renderLayer();
    },
    'sp-edit': el => {
      const g = S.specials.find(x => x.id === el.dataset.id);
      if (!g) return;
      if (L.isProgress(g)) {
        modal = { type: 'sp-new', editId: g.id, draft: { kind: 'progress', lockMode: true, p: progDraftFrom(g), items: [] } };
        renderLayer();
        return;
      }
      const amt = (min, tix, y) => String(y || tix || min || ''),
        typ = (min, tix, y) => (y ? 'yen' : tix ? 'tix' : 'min');
      modal = {
        type: 'sp-new',
        editId: g.id,
        draft: {
          name: g.name || '',
          date: g.date || '',
          dueTime: g.dueTime || '',
          repeat: g.repeat === 'daily',
          gap: g.repeat === 'gap',
          gapDays: String(g.gapDays || 3),
          gapAmt: amt(g.gapMin, g.gapTix),
          gapType: typ(g.gapMin, g.gapTix),
          bonus: amt(g.bonusMin, g.bonusTix, g.bonusYen),
          bonusType: typ(g.bonusMin, g.bonusTix, g.bonusYen),
          items: g.items.map(x => ({
            id: x.id,
            name: x.name,
            amt: amt(x.min, x.tix, x.yen),
            type: typ(x.min, x.tix, x.yen),
            cond: x.cond || '',
            steps: (x.steps || []).map(q => q.name).join('\n'),
            showCond: !!x.cond,
          })),
        },
      };
      renderLayer();
    },
    'sp-del': el => {
      const g = S.specials.find(x => x.id === el.dataset.id);
      if (!g) return;
      confirmBox(
        tt('删除这个特别任务？'),
        tt('「') +
          esc(g.name || g.items.map(x => x.name).join(tt('、'))) +
          tt('」会从列表里拿掉。已经领到的奖励不会收回。') +
          whenHtml() +
          '<p class="small" id="merr" style="margin:0;color:var(--warn)"></p>',
        tt('删除'),
        w => {
          if (w && w.at) {
            act(tt('删除特别任务'), () => L.schedule(S, w.at, 'sp-del', { gid: g.id }, Date.now()));
            save();
            renderMain();
            toastUndo(queuedNote(w.at));
            return;
          }
          act(tt('删除特别任务'), () => {
            S.specials = S.specials.filter(x => x.id !== g.id);
          });
          save();
          renderMain();
          toastUndo(tt('已删除。'));
        }
      );
    },
    'alarm-stop': () => {
      alarmClose();
      stopTimer();
    },
    'alarm-snooze': () => {
      alarmClose();
      toast(
        S.timer && S.timer.borrow
          ? tt('好，再玩 # 会再提醒一次。').replace('#', fmtMin(L.creditCfg(S).remindMin))
          : tt('好，超出 5 分钟时会再提醒一次。'),
        5000
      );
    },
    draw1: () => doDraw(1),
    drawall: () => doDraw(S.tickets),
    undo: askUndo,
    abandon: abandonTimer,
    'stat-mode': el => {
      stat.mode = el.dataset.m;
      stat.off = 0;
      renderMain();
    },
    'stat-nav': el => {
      stat.off = Math.min(0, stat.off + Number(el.dataset.d));
      renderMain();
    },
    'stat-mnav': el => {
      stat.moff = Math.min(0, stat.moff + Number(el.dataset.d));
      stat.tip = '';
      renderMain();
    },
    'trend-m': el => {
      stat.tm = el.dataset.m;
      stat.ttip = '';
      renderMain();
    },
    'trend-d': el => {
      stat.td = Number(el.dataset.d);
      stat.ttip = '';
      renderMain();
    },
    'trend-tip': el => {
      stat.ttip = el.dataset.tip;
      const t = $('#trendtip');
      if (t) t.textContent = stat.ttip;
    },
    'stat-tip': el => {
      stat.tip = el.dataset.tip;
      const t = $('#stattip');
      if (t) t.textContent = stat.tip;
    },
    'save-settings': saveSettings,
    'pool-allmoney': () => {
      const ev = { S: 1000, A: 300, B: 100, C: 50, D: 30 };
      (S.settings.pool || []).forEach((p, i) => {
        if ($('#pool-m-' + i) && ev[p.k]) {
          $('#pool-m-' + i).value = ev[p.k];
          if ($('#pool-u-' + i)) $('#pool-u-' + i).value = 'y';
        }
      });
      $('#seterr').textContent = tt('已把五档都填成日元，点保存设置后才会生效。');
    },
    'reset-settings': () => {
      const d = L.defaultSettings();
      FIELDS.forEach(f => {
        $('#set-' + f[0]).value = d[f[0]];
      });
      d.pool.forEach((p, i) => {
        $('#pool-p-' + i).value = p.p;
        $('#pool-m-' + i).value = p.m;
        if ($('#pool-u-' + i)) $('#pool-u-' + i).value = 'min';
      });
      if ($('#set-moneyOn')) $('#set-moneyOn').checked = false;
      $('#seterr').textContent = tt('已填回默认值，点保存设置后才会生效。');
    },
    'q-cancel': el => {
      act(tt('取消排队的修改'), () => L.cancelScheduled(S, el.dataset.id));
      save();
      renderMain();
      toastUndo(tt('已取消这条修改。'));
    },
    export: exportBackup,
    notify: async el => {
      const on = el.dataset.v === '1';
      if (on && Notification.permission !== 'granted') {
        try {
          await Notification.requestPermission();
        } catch (e) {}
      }
      try {
        localStorage.setItem('bank-notify', on && Notification.permission === 'granted' ? '1' : '0');
      } catch (e) {}
      renderMain();
      if (on && Notification.permission !== 'granted') toast(tt('没有拿到通知权限。'));
    },
    calm: el => {
      const on = el.dataset.v === '1';
      document.documentElement.classList.toggle('calm', on);
      try {
        localStorage.setItem('bank-calm', on ? '1' : '0');
      } catch (e) {}
      renderMain();
    },
    lang: el => {
      if (el.dataset.l !== window.LANG) window.setLang(el.dataset.l);
    },
    'gh-save': ghSave,
    'save-credit': saveCredit,
    'cr-preset': el => {
      crFill(L.CREDIT_PRESETS[el.dataset.p]);
      $('#crerr').textContent = tt('已填好，点「保存信用规则」后才会生效。');
    },
    'gh-now': async () => {
      toast(tt('正在同步……'));
      const o = await ghSync();
      if (o.busy) toast(tt('正在同步，请稍后再试。'));
      else if (!o.ok) toast((ghCfg() || {}).lastErr || tt('没能同步。'));
      else if (o.state === 'pushed') toast(tt('已上传到 GitHub。'));
      else if (o.state === 'same') toast(tt('已经是最新的，不用同步。'));
      else if (o.state === 'deferred') toast(tt('正在计时，GitHub 上有更新的数据，计时结束后再同步。'));
      else if (o.state === 'conflict' && !modal) {
        modal = { type: 'syncc' };
        renderLayer();
      }
    },
    'sync-remote': () => {
      const g = ghConflict;
      if (!g) return;
      if (S.timer) {
        toast(tt('正在计时，请先结束计时再选。'));
        return;
      }
      const c = ghCfg() || g.c;
      ghConflict = null;
      modal = null;
      renderLayer();
      try {
        ghApply(c, g.rm, 'conflict');
      } catch (e) {
        toast(tt('这台设备存不下 GitHub 上的数据，什么都没有改。'));
      }
    },
    'sync-local': () => {
      modal = null;
      renderLayer();
      ghForceLocal();
    },
    'gh-undo-dl': () => {
      let u = null;
      try {
        u = JSON.parse(localStorage.getItem(GH_UNDO));
      } catch (e) {}
      if (!u) {
        toast(tt('没有被替换的数据。'));
        return;
      }
      modal = {
        type: 'copy',
        data: JSON.stringify(
          { app: 'study-gacha-bank', v: 1, exported: new Date(u.at).toISOString(), state: u.state, logs: u.logs },
          null,
          1
        ),
      };
      renderLayer();
    },
    'gh-off': () =>
      confirmBox(
        tt('关闭同步到 GitHub？'),
        tt('这台设备会忘掉令牌，之后不再上传，也不再下载。GitHub 上已经存的数据不会删除。'),
        tt('关闭同步'),
        () => {
          ghSetCfg(null);
          clearTimeout(ghTimer);
          ghConflict = null;
          closeModal();
          toast(tt('已关闭同步。'));
        }
      ),
    'm-close': closeModal,
    'm-scrim': (el, e) => {
      if (e.target === el) closeModal();
    },
    'm-ok': () => {
      const fn = modal.fn;
      let w = null;
      if (document.querySelector('#layer input[name="when"]')) {
        w = readWhen($('#merr'));
        if (!w) return;
      }
      modal = null;
      renderLayer();
      fn(w);
    },
    'm-adjust': () => {
      const v = Math.max(0, Math.round(Number($('#adj').value) || 0));
      modal = null;
      finishAdjusted(v * 60);
      renderLayer();
    },
    hist: () => {
      modal = { type: 'hist' };
      renderLayer();
    },
    'note-edit': el => {
      const k = el.dataset.k,
        e = logCache[k] && logCache[k].entries[Number(el.dataset.i)];
      if (!e) return;
      const f = fixedSum(e);
      modal = {
        type: 'note',
        k,
        t: e.t,
        a: e.a || 0,
        label: e.label,
        raw: e.label,
        note: e.note || '',
        fixable: canFix(e),
        cur: { min: (e.min || 0) + f.min, tix: (e.tix || 0) + f.tix, yen: (e.yen || 0) + f.yen },
        hasYen: !!(e.yen || f.yen || L.moneyCfg(S).on),
      };
      renderLayer();
      setTimeout(() => {
        const i = $('#note-in');
        if (i) i.focus();
      }, 50);
    },
    // 备注只是写在流水上的一行字，不动余额，也不进撤回栈
    'm-note': () => {
      const m = modal,
        note = ($('#note-in').value || '').trim().slice(0, NOTE_MAX);
      modal = null;
      renderLayer();
      logChain = logChain
        .then(async () => {
          const d = await loadLog(m.k),
            e = d.entries.find(x => x.t === m.t && (x.a || 0) === m.a && x.label === m.raw);
          if (!e) {
            toast(tt('找不到这一笔，可能已经被撤销了。'));
            return;
          }
          if (note) e.note = note;
          else delete e.note;
          await writeLog(m.k);
          if (logView()) renderMain();
          else renderSide();
          toast(note ? tt('备注已保存。') : tt('备注已删除。'));
        })
        .catch(() => toast(tt('备注没能保存。')));
    },
    'm-fix': () => {
      const m = modal,
        num = id => ($(id) ? Math.round(Number($(id).value)) : m.cur[id.slice(5)]),
        want = { min: num('#fix-min'), tix: num('#fix-tix'), yen: num('#fix-yen') };
      if (![want.min, want.tix, want.yen].every(Number.isFinite)) return void ($('#fixerr').textContent = tt('请填整数。'));
      const d = { min: want.min - m.cur.min, tix: want.tix - m.cur.tix, yen: want.yen - m.cur.yen },
        err = L.fixError(S, d);
      if (err) return void ($('#fixerr').textContent = tt(err));
      act(tt('修正：') + m.raw, () => {
        L.applyFix(S, d);
        logAppend([{ label: '修正：' + m.raw, min: d.min, tix: d.tix, yen: d.yen, fix: m.t + ':' + m.a }]);
      });
      save();
      closeModal();
      render();
      toastUndo(tt('已修正：') + ttLabel(m.raw));
    },
    'hist-pick': el => pickHist(Number(el.dataset.i)),
    'm-deduct': () => {
      const v = Math.round(Number($('#ded').value));
      if (!(v > 0)) {
        $('#merr').textContent = tt('请输入大于 0 的分钟数。');
        return;
      }
      const note = ($('#ded-note').value || '').trim().slice(0, NOTE_MAX);
      const spent = act(tt('手动扣除 ') + v + tt(' 分钟'), () => {
        const sp = L.spend(S, v);
        if (sp) logAppend([{ label: '手动扣除游戏时间', min: -sp, tix: 0, note }]);
        return sp;
      });
      save();
      closeModal();
      toast(tt('已扣除 ') + spent + tt(' 分钟。') + (S.bank < 0 ? tt('现在') + fmtMin(S.bank) + tt('。') : ''));
    },
    'm-copy': async () => {
      try {
        await navigator.clipboard.writeText(modal.data);
        toast(tt('已复制。'));
      } catch (e) {
        const ta = $('#copyta');
        ta.focus();
        ta.select();
        toast(tt('请手动全选并复制。'));
      }
    },
    'm-task-save': saveTask,
    'm-task-del': deleteTask,
    'imp-open': () => {
      modal = { type: 'import', step: 'in', text: '' };
      renderLayer();
      const n = $('#imp-text');
      if (n) n.focus();
    },
    review: el => {
      const off = Math.min(0, +el.dataset.off || 0),
        wk = kadd(L.weekKey(Date.now()), off * 7);
      if (wk === reviewWeek(Date.now()))
        try {
          localStorage.setItem('bank-review-seen', wk);
        } catch (e) {}
      modal = { type: 'review', off };
      if (!ledgerKeys) {
        openLedger();
        logChain.then(() => {
          if (modal && modal.type === 'review') renderLayer();
        });
      }
      renderLayer();
      if (view === 'today') renderMain();
    },
    'imp-tpl': el => {
      const t = TEMPLATES[+el.dataset.i],
        box = $('#imp-text');
      if (!t || !box) return;
      const cur = box.value.replace(/\s+$/, '');
      box.value = (cur ? cur + '\n' : '') + t[1].join('\n');
      modal.text = box.value;
      box.focus();
    },
    'imp-preview': () => {
      const n = $('#imp-text');
      if (n) modal.text = n.value;
      modal.step = 'preview';
      renderLayer();
    },
    'imp-back': () => {
      modal.step = 'in';
      renderLayer();
    },
    'imp-ok': importApply,
    'imp-copy': copyPrompt,
  };
  window.APP_VERSION = APP_VERSION;
  // 给自动更新用：现在有没有正在做的事（计时、打开的窗口、正在输入），有的话不自动刷新页面
  window.appBusy = () =>
    !!(S && S.timer) ||
    !!modal ||
    !!overlayOpen ||
    !!(document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName));
  window.appToast = (h, ms) => toast(h, ms, true);
  document.addEventListener(
    'pointerdown',
    () => {
      try {
        if (S && S.timer && S.timer.kind === 'play') {
          AC = AC || new (window.AudioContext || window.webkitAudioContext)();
          if (AC.state === 'suspended') AC.resume();
        }
      } catch (e) {}
    },
    true
  );
  /* ---------- 长按卡片，上下拖动调整顺序 ---------- */
  let noClickUntil = 0;
  (function initSort() {
    let st = null;
    const HOLD = 420;
    const scroller = () => document.querySelector('main') || document.scrollingElement;
    const cancel = () => {
      if (st && st.timer) clearTimeout(st.timer);
      st = null;
    };
    function down(el, x, y) {
      cancel();
      st = { el, sg: el.dataset.sg, x0: x, y0: y, y, active: false };
      st.timer = setTimeout(activate, HOLD);
    }
    function activate() {
      if (!st) return;
      const sc = scroller();
      st.active = true;
      st.scroll0 = sc.scrollTop;
      st.rect0 = st.el.getBoundingClientRect();
      st.el.classList.add('dragging');
      document.body.classList.add('sorting');
      st.line = document.createElement('div');
      st.line.className = 'sortline';
      document.body.appendChild(st.line);
      try {
        navigator.vibrate && navigator.vibrate(15);
      } catch (e) {}
      update();
      st.tick = setInterval(autoScroll, 30);
    }
    function update() {
      const sc = scroller();
      st.el.style.transform = 'translateY(' + (st.y - st.y0 + sc.scrollTop - st.scroll0) + 'px)';
      const list = [].slice.call(document.querySelectorAll('[data-sort][data-sg="' + st.sg + '"]')).filter(x => x !== st.el);
      let idx = 0;
      list.forEach((s, i) => {
        const r = s.getBoundingClientRect();
        if (st.y > r.top + r.height / 2) idx = i + 1;
      });
      st.idx = idx;
      st.list = list;
      const r = list[idx] ? list[idx].getBoundingClientRect() : list.length ? list[list.length - 1].getBoundingClientRect() : st.rect0;
      Object.assign(st.line.style, {
        top: (list[idx] || !list.length ? r.top - 7 : r.bottom + 5) + 'px',
        left: r.left + 'px',
        width: r.width + 'px',
      });
    }
    function autoScroll() {
      if (!st || !st.active) return;
      const sc = scroller(),
        r = sc.getBoundingClientRect();
      if (st.y < r.top + 70) sc.scrollTop -= 12;
      else if (st.y > r.bottom - 70) sc.scrollTop += 12;
      else return;
      update();
    }
    function finish(drop) {
      if (!st) return;
      clearTimeout(st.timer);
      if (st.active) {
        clearInterval(st.tick);
        st.line.remove();
        st.el.classList.remove('dragging');
        st.el.style.transform = '';
        document.body.classList.remove('sorting');
        noClickUntil = Date.now() + 400;
        if (drop) {
          const ids = st.list.map(x => x.dataset.id);
          ids.splice(st.idx, 0, st.el.dataset.id);
          applySort(st.sg, ids, st.el.dataset.id);
        }
      }
      st = null;
    }
    function applySort(sg, ids, movedId) {
      const arr = sg === 'sp-long' ? S.specials : S.tasks,
        byId = {};
      arr.forEach(x => {
        byId[x.id] = x;
      });
      const pos = [];
      arr.forEach((x, i) => {
        if (ids.indexOf(x.id) >= 0) pos.push(i);
      });
      if (pos.length !== ids.length || pos.every((p, k) => arr[p].id === ids[k])) {
        renderMain();
        return;
      } // 没挪动就什么都不做
      const moved = byId[movedId];
      act(tt('调整顺序：') + (moved ? moved.name : ''), () => {
        const picked = ids.map(id => byId[id]);
        pos.forEach((p, k) => {
          arr[p] = picked[k];
        });
      });
      save();
      renderMain();
      toastUndo(tt('顺序已调整。'));
    }
    const ok = t => (t && t.closest && !t.closest('input,textarea,select') ? t.closest('[data-sort]') : null);
    document.addEventListener(
      'touchstart',
      e => {
        const el = ok(e.target);
        if (el && e.touches.length === 1) down(el, e.touches[0].clientX, e.touches[0].clientY);
        else cancel();
      },
      { passive: true }
    );
    document.addEventListener(
      'touchmove',
      e => {
        if (!st) return;
        const t = e.touches[0];
        st.y = t.clientY;
        if (!st.active) {
          if (Math.hypot(t.clientX - st.x0, t.clientY - st.y0) > 10) cancel();
          return;
        }
        if (e.cancelable) e.preventDefault();
        update();
      },
      { passive: false }
    );
    document.addEventListener('touchend', () => finish(true));
    document.addEventListener('touchcancel', () => finish(false));
    document.addEventListener('mousedown', e => {
      if (e.button !== 0) return;
      const el = ok(e.target);
      if (el) down(el, e.clientX, e.clientY);
    });
    document.addEventListener('mousemove', e => {
      if (!st) return;
      st.y = e.clientY;
      if (!st.active) {
        if (Math.hypot(e.clientX - st.x0, e.clientY - st.y0) > 10) cancel();
        return;
      }
      update();
    });
    document.addEventListener('mouseup', () => finish(true));
    document.addEventListener('contextmenu', e => {
      if (st && st.active) e.preventDefault();
    });
  })();
  document.addEventListener('click', e => {
    if (Date.now() < noClickUntil) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const tab = e.target.closest('#tabs button');
    if (tab) {
      setView(tab.dataset.tab);
      return;
    }
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const fn = ACT[el.dataset.act];
    if (fn && (S || el.dataset.act === 'create')) fn(el, e);
  });
  document.addEventListener('change', e => {
    if (e.target.id === 't-mode') {
      const w = $('#t-down-wrap');
      if (w) w.style.display = e.target.value === 'down' ? '' : 'none';
    }
  });
  document.addEventListener('change', e => {
    if (e.target.id === 'importfile' && e.target.files[0]) {
      importBackup(e.target.files[0]);
      e.target.value = '';
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && modal) closeModal();
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('label[for="importfile"]')) {
      e.preventDefault();
      $('#importfile').click();
    }
  });

  setInterval(() => {
    if (phase !== 'ready' || !S) return;
    const now = Date.now();
    if (checkRollover(now)) render();
    updateLimited(now);
    if (S.timer) {
      updateClock(now);
      checkLong(now);
      tryCheckpoint(now);
      checkRemind(now);
      checkTarget(now);
    }
    const m = Math.floor(now / 60000);
    if (m !== lastMin) {
      lastMin = m;
      if (!modal && S.timer && !document.body.classList.contains('sorting')) {
        if (view === 'today') renderMain();
        else renderSide();
      }
    }
  }, 1000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && S && phase === 'ready') {
      checkRollover(Date.now());
      render();
      checkRemind(Date.now());
      checkLong(Date.now());
      checkTarget(Date.now());
    }
  });

  // 屏幕大小跨过大屏的界线时（比如 iPad 分屏、转屏）重新排一次
  const onBig = () => {
    if (S && phase === 'ready') render();
  };
  if (bigMQ.addEventListener) bigMQ.addEventListener('change', onBig);
  else if (bigMQ.addListener) bigMQ.addListener(onBig);

  boot();
})();
