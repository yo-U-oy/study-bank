/* 抽卡银行 · sync.js：同步到 GitHub、写流水
   app 的各个文件按 index.html 里的顺序加载，共用同一个全局作用域（见 AGENTS.md「代码结构」）。 */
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
    localStorage.setItem(GH_DRAFT, JSON.stringify({ repo: ($('#gh-repo') || {}).value || '', token: ($('#gh-token') || {}).value || '' }));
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
  if ((b.state.v || 1) > L.STATE_V) throw { newer: true }; // 更新版本的 App 写的：这台看不懂新格式，不下载也不上传，等这台更新
  return { sha: j.sha, b, hash: syncHash(b.state, b.logs) };
}
function ghErrText(e) {
  const st = e && e.status;
  if (e && e.bad) return tt('GitHub 上的 data.json 不是这个 App 的数据格式。为了不覆盖它，没有同步。');
  if (e && e.newer)
    return tt('GitHub 上的数据来自更新版本的 App。请先更新这里的 App（完全关掉再打开），再同步。为了不覆盖新数据，这台先不上传。');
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
  prepareState(Date.now());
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
        const o = { t: e.t || now, a: e.a !== undefined ? e.a : aid, label: e.label, min: e.min || 0, tix: e.tix || 0 };
        if (e.yen) o.yen = e.yen;
        if (e.note) o.note = e.note;
        if (e.fix) o.fix = e.fix;
        d.entries.push(o);
      });
      if (session) d.sessions.push(Object.assign({ a: aid }, session));
      await writeLog(k);
      Object.keys(weekData).forEach(w => delete weekData[w]); // 本周回顾卡片要重新判断有没有内容
      if (ledgerKeys && !ledgerKeys.includes(k)) ledgerKeys.unshift(k);
      if (logView()) renderMain();
      else renderSide();
    })
    .catch(() => {
      toast(tt('这一笔流水没能写入记录，但余额已经正确保存。'));
    });
}
