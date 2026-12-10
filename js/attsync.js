/* 抽卡银行 · attsync.js：出勤数据同步到作者自己的私有仓库
   和银行用同一个仓库、同一个令牌（设置里的「同步到 GitHub」），但另存为一个文件 attendance.json，
   不放进 data.json：这样银行自己的同步格式一点不变，旧版本的 App 也不会把出勤数据覆盖掉。
   出勤数据有按条目的合并规则（ATT.mergeDocs：同一条以更新的为准，删除有墓碑），所以不需要冲突窗口。
   app 的各个文件按 index.html 里的顺序加载，共用同一个全局作用域（见 AGENTS.md「代码结构」）。 */
const ATT_SYNC_FILE = 'attendance.json';
const ATT_SYNC_KEY = 'bank-attendance-sync'; // { off, lastOk, lastErr }，只在本机
const ATT_SYNC_APP = 'study-gacha-bank-attendance';
let attSyncTimer = null,
  attSyncBusy = false,
  attSyncAgain = false,
  attSyncLast = 0;
function attSyncPref() {
  try {
    return JSON.parse(localStorage.getItem(ATT_SYNC_KEY)) || {};
  } catch (e) {
    return {};
  }
}
function attSyncSetPref(p) {
  try {
    localStorage.setItem(ATT_SYNC_KEY, JSON.stringify(Object.assign(attSyncPref(), p)));
  } catch (e) {}
}
const attSyncOn = () => !!ghCfg() && !attSyncPref().off;
function attSyncSchedule(ms) {
  if (!attSyncOn()) return;
  clearTimeout(attSyncTimer);
  attSyncTimer = setTimeout(
    () => {
      attSyncTimer = null;
      attSync();
    },
    ms == null ? 30000 : ms
  );
}
function attSyncKick() {
  if (attSyncOn() && Date.now() - attSyncLast > 15000) attSync();
}
async function attSyncRemote(c) {
  const path = '/contents/' + ATT_SYNC_FILE;
  const r = await ghReq(c, 'GET', null, path);
  if (r.status === 404) return { sha: null };
  if (!r.ok) throw r;
  const j = await r.json();
  let raw = j.content && j.encoding !== 'none' ? ghUnB64(j.content) : null;
  if (raw == null) {
    const rb = await ghReq(c, 'GET', null, '/git/blobs/' + j.sha);
    if (!rb.ok) throw rb;
    raw = ghUnB64((await rb.json()).content);
  }
  let b = null;
  try {
    b = JSON.parse(raw);
  } catch (e) {}
  if (!b || b.app !== ATT_SYNC_APP || !b.data || !Array.isArray(b.data.courses)) throw { bad: true }; // 读不懂的文件，绝对不去覆盖它
  return { sha: j.sha, b, data: ATT.normalizeData(b.data).data };
}
const attCanon = d => canon({ c: d.courses, t: d.tombstones });
async function attSyncOnce(c, round) {
  const rm = await attSyncRemote(c);
  const local = attLoad();
  let merged = local,
    pulled = false;
  const set = attRewardedSet();
  if (rm.sha) {
    merged = ATT.mergeDocs(local, rm.data);
    (rm.b.rewarded || []).forEach(k => set.add(k)); // 出勤奖励发过的课次取并集，两台设备不会各发一次
    try {
      localStorage.setItem(ATT_REWARDED_KEY, JSON.stringify([...set]));
    } catch (e) {}
    if (attCanon(merged) !== attCanon(local)) {
      attData = merged;
      attSave();
      pulled = true;
      if (view === 'attend' && !modal) renderMain();
    }
  }
  const rmKeys = new Set((rm.sha && rm.b.rewarded) || []);
  const needPush = !rm.sha || attCanon(merged) !== attCanon(rm.data) || [...set].some(k => !rmKeys.has(k));
  if (!needPush) return { ok: true, state: pulled ? 'pulled' : 'same' };
  const now = new Date(),
    stamp = L.dayKey(now.getTime()) + ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes());
  const body = { app: ATT_SYNC_APP, v: 1, exported: now.toISOString(), device: deviceName(), data: attLoad(), rewarded: [...set] };
  const r = await ghReq(
    c,
    'PUT',
    Object.assign({ message: '出勤同步 ' + stamp, content: ghB64(JSON.stringify(body, null, 1)) }, rm.sha ? { sha: rm.sha } : {}),
    '/contents/' + ATT_SYNC_FILE
  );
  if (r.status === 409 || r.status === 422) {
    if (round >= 3) throw r;
    return attSyncOnce(c, round + 1); // 被别的设备抢先写了：重新读、重新合并
  }
  if (!r.ok) throw r;
  return { ok: true, state: 'pushed' };
}
async function attSync() {
  const c = ghCfg();
  if (!c || attSyncPref().off) return { ok: false };
  if (attSyncBusy) {
    attSyncAgain = true;
    return { ok: false, busy: true };
  }
  attSyncBusy = true;
  attSyncLast = Date.now();
  let out = { ok: false };
  try {
    out = await attSyncOnce(Object.assign({}, c), 0);
    attSyncSetPref({ lastOk: Date.now(), lastErr: '' });
  } catch (e) {
    attSyncSetPref({
      lastErr: e && e.bad ? tt('GitHub 上的 attendance.json 不是出勤数据的格式。为了不覆盖它，没有同步。') : ghErrText(e),
    });
    if (!(e && e.status) || e.status >= 500) attSyncSchedule(5 * 60000);
  }
  attSyncBusy = false;
  if (attSyncAgain) {
    attSyncAgain = false;
    attSyncSchedule(2000);
  }
  if (view === 'attend' && !modal) renderMain();
  return out;
}
function attSyncStatusHtml() {
  const p = attSyncPref();
  if (!ghCfg())
    return '<p class="small muted" style="margin:0">' + tt('还没有设置「同步到 GitHub」（在设置页里），所以出勤数据现在只在这台设备里。设置之后，出勤数据会和银行用同一个私有仓库同步。') + '</p>';
  const t = p.lastOk ? new Date(p.lastOk) : null,
    when = t ? pad(t.getMonth() + 1) + '/' + pad(t.getDate()) + ' ' + pad(t.getHours()) + ':' + pad(t.getMinutes()) : '';
  return (
    '<p class="small" style="margin:0">' +
    (p.off ? tt('出勤同步：已关闭，数据只在这台设备里。') : tt('出勤同步：已开启，同步到你的私有仓库（attendance.json）。') + (when ? tt('上次成功 ') + when : '')) +
    '</p>' +
    (p.lastErr && !p.off ? '<p class="small" style="margin:0;color:var(--warn)">' + esc(p.lastErr) + '</p>' : '') +
    '<div class="row"><button class="btn sm" data-act="att-sync-now"' +
    (p.off ? ' disabled' : '') +
    '>' +
    tt('立即同步') +
    '</button><button class="btn sm ghost" data-act="att-sync-toggle">' +
    (p.off ? tt('开启同步') : tt('关闭同步')) +
    '</button></div>'
  );
}
Object.assign(ATT_ACT, {
  'att-sync-now': () => {
    attSyncLast = 0;
    attSync().then(r => toast(r.ok ? tt('已同步。') : r.busy ? tt('正在同步，稍等。') : tt('同步没有成功，原因见下面。')));
  },
  'att-sync-toggle': () => {
    const off = !attSyncPref().off;
    attSyncSetPref({ off });
    if (!off) attSync();
    renderMain();
  },
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') attSyncKick();
});
setTimeout(attSyncKick, 4000);
