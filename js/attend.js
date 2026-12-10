/* 抽卡银行 · attend.js：出勤页（日历、课程、统计、导入导出）
   app 的各个文件按 index.html 里的顺序加载，共用同一个全局作用域（见 AGENTS.md「代码结构」）。
   出勤数据存在这台设备的 localStorage（bank-attendance）：不进 state、不进银行的备份；同步见 attsync.js（另存为私有仓库里的 attendance.json）。
   纯规则在根目录的 attendance.js（window.ATT）。 */
const ATT_KEY = 'bank-attendance';
const ATT_PREV_KEY = 'bank-attendance-prev'; // 导入覆盖前的上一版（只留一份）
const ATT_MARK = { present: '✓', absent: '✕', late: '△', early: '△', excused: '休', cancelled: '–', expected: '予', none: '' };
const ATT_STEPS_MAX = 60;
const ATT_REWARDED_KEY = 'bank-attendance-rewarded'; // 已经发过奖的课次（只在本机）
let attData = null,
  attUndoStack = [],
  attRedoStack = [],
  attUI = { v: 'cal', month: '', day: '', open: {} },
  attSaveWarned = false;

/* ---------- 读写 ---------- */
function attLoad() {
  if (attData) return attData;
  let raw = null;
  try {
    raw = localStorage.getItem(ATT_KEY);
  } catch (e) {}
  if (raw) {
    try {
      attData = ATT.normalizeData(raw).data;
      return attData;
    } catch (e) {
      // 读不懂：原样留一份，不覆盖，再用空数据开始
      try {
        localStorage.setItem(ATT_KEY + '-bad', raw);
      } catch (e2) {}
      setTimeout(() => toast(tt('出勤数据读不出来，已原样留了一份。可以先导入备份。'), 9000), 0);
    }
  }
  attData = ATT.emptyData();
  return attData;
}
function attSave() {
  try {
    localStorage.setItem(ATT_KEY, JSON.stringify(attData));
  } catch (e) {
    if (!attSaveWarned) {
      attSaveWarned = true;
      toast(tt('没能保存出勤数据（存储空间可能满了）。请先导出备份。'), 12000);
    }
  }
}
// 所有修改都走这里：先存一份撤销用的快照，改完保存、重画
function attMutate(label, fn) {
  attLoad();
  const before = JSON.stringify(attData);
  const d = clone(attData);
  fn(d, new Date().toISOString());
  if (JSON.stringify(d) === before) return false;
  d.meta.rev = (d.meta.rev || 0) + 1;
  d.meta.updatedAt = new Date().toISOString();
  attUndoStack.push({ label, json: before });
  if (attUndoStack.length > ATT_STEPS_MAX) attUndoStack.shift();
  attRedoStack = [];
  attData = d;
  attSave();
  attSyncSchedule();
  renderMain();
  return true;
}
function attUndo() {
  const s = attUndoStack.pop();
  if (!s) return;
  attRedoStack.push({ label: s.label, json: JSON.stringify(attData) });
  attData = ATT.reconcile(attData, ATT.normalizeData(s.json).data); // 撤销也算一次新的修改，同步时才不会被远端的旧状态盖回去
  attSave();
  attSyncSchedule();
  toast(tt('已撤销：') + esc(s.label));
  renderMain();
}
function attRedo() {
  const s = attRedoStack.pop();
  if (!s) return;
  attUndoStack.push({ label: s.label, json: JSON.stringify(attData) });
  attData = ATT.reconcile(attData, ATT.normalizeData(s.json).data);
  attSave();
  attSyncSchedule();
  renderMain();
}
const attCourse = (d, cid) => d.courses.find(c => c.id === cid);
const attSess = (c, sid) => c && c.sessions.find(s => s.id === sid);
const attShort = c => c.short || c.name.slice(0, 3);
const attTimeText = s => (s.start ? s.start + (s.end ? '–' + s.end : '') : tt('全天・自己安排')) + (s.room ? '　' + s.room : '');
const attRate = r => (r == null ? '—' : (r * 100).toFixed(1) + '%');

/* ---------- 状态切换 ---------- */
function attNext(st) {
  if (st === 'none') return 'present';
  if (st === 'present') return 'absent';
  if (st === 'absent') return 'none';
  if (st === 'cancelled') return null;
  return 'present'; // 迟到 / 早退 / 请假 / 预计缺席：点一下先回到出席
}
// 出勤奖励（可选）：只在课次当天、从没发过奖时，把课标成出席 / 迟到 / 早退才发；每节课一次
function attRewardedSet() {
  try {
    return new Set(JSON.parse(localStorage.getItem(ATT_REWARDED_KEY) || '[]'));
  } catch (e) {
    return new Set();
  }
}
function attMaybeReward(cid, s, st) {
  if (!S || phase !== 'ready' || !['present', 'late', 'early'].includes(st)) return;
  if (!L.attendRewardCfg(S.settings).on || s.date !== ATT.nowJST().date) return;
  const key = cid + '/' + s.id,
    done = attRewardedSet();
  if (done.has(key)) return;
  const ev = act(tt('出勤奖励'), () => L.grantAttend(S));
  if (!ev.length) return;
  done.add(key);
  try {
    localStorage.setItem(ATT_REWARDED_KEY, JSON.stringify([...done]));
  } catch (e) {}
  logAppend(ev);
  save();
  renderMain();
  toast(tt('出勤奖励') + ' +' + ev.reduce((a, e) => a + e.tix, 0) + tt(' 张券'), 3500);
}
function attSetStatus(cid, sid, st) {
  const c0 = attCourse(attLoad(), cid),
    s0 = attSess(c0, sid);
  if (!s0) return;
  const lab = (s0.label || s0.date) + ' ' + ATT.STATUS_LABEL[s0.status] + ' → ' + ATT.STATUS_LABEL[st];
  attMutate(c0.name + ' ' + lab, (d, t) => {
    const s = attSess(attCourse(d, cid), sid);
    s.status = st;
    s.guess = false; // 自己点过就算确认了
    s.updatedAt = t;
  });
  attMaybeReward(cid, s0, st);
  toast(esc((s0.label || s0.date) + '：' + ATT.STATUS_LABEL[s0.status] + ' → ' + ATT.STATUS_LABEL[st]) + tt(' <button class="btn sm" data-act="att-undo" style="margin-left:8px">撤销</button>'), 6000, true);
}
function attCycle(cid, sid) {
  const s = attSess(attCourse(attLoad(), cid), sid);
  if (!s) return;
  const nx = attNext(s.status);
  if (!nx) return void toast(tt('停课的课次请点右边的名字打开，再修改。'));
  attSetStatus(cid, sid, nx);
}

/* ---------- 页面 ---------- */
function attPill(c, s, now) {
  const pending = s.status === 'none' && ATT.isPastSession(s, now);
  return (
    '<button class="at-pill st-' +
    s.status +
    (s.guess && s.status !== 'none' ? ' guess' : '') +
    (pending ? ' pending' : '') +
    '" data-act="att-cycle" data-cid="' +
    esc(c.id) +
    '" data-sid="' +
    esc(s.id) +
    '" aria-label="' +
    esc(c.name + ' ' + (s.label || s.date) + ' ' + ATT.STATUS_LABEL[s.status]) +
    '"><b>' +
    esc(attShort(c)) +
    '</b><i>' +
    ATT_MARK[s.status] +
    '</i></button>'
  );
}
function attDayRow(c, s, now) {
  const pending = s.status === 'none' && ATT.isPastSession(s, now);
  const ids = ' data-cid="' + esc(c.id) + '" data-sid="' + esc(s.id) + '"';
  return (
    '<div class="at-row st-' +
    s.status +
    (pending ? ' pending' : '') +
    '"><button class="at-info" data-act="att-session"' +
    ids +
    '><b>' +
    esc(c.name) +
    '</b>' +
    (s.guess && s.status !== 'none' ? '<span class="at-tag">' + tt('凭记忆') + '</span>' : '') +
    (s.tentative ? '<span class="at-tag">' + tt('待核对') + '</span>' : '') +
    '<span class="small muted">' +
    esc((s.label ? s.label + '　' : '') + attTimeText(s)) +
    '</span>' +
    (s.note ? '<span class="small muted at-note">' + esc(s.note) + '</span>' : '') +
    '</button><button class="at-st" data-act="att-cycle"' +
    ids +
    ' aria-label="' +
    esc(ATT.STATUS_LABEL[s.status]) +
    '">' +
    tt(ATT.STATUS_LABEL[s.status]) +
    '</button></div>'
  );
}
function attCalHtml(d, now) {
  const ym = attUI.month || now.date.slice(0, 7);
  const [y, m] = ym.split('-').map(Number);
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const dow0 = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const by = {};
  const cnt = { present: 0, absent: 0, late: 0, pending: 0 };
  d.courses
    .filter(c => !c.archived)
    .forEach(c =>
      c.sessions.forEach(s => {
        if (s.date.slice(0, 7) !== ym) return;
        (by[s.date] = by[s.date] || []).push({ c, s });
        if (s.status === 'present') cnt.present++;
        else if (s.status === 'absent') cnt.absent++;
        else if (s.status === 'late' || s.status === 'early') cnt.late++;
        if (s.status === 'none' && ATT.isPastSession(s, now)) cnt.pending++;
      })
    );
  Object.keys(by).forEach(k => by[k].sort((a, b) => (a.s.start || '99').localeCompare(b.s.start || '99') || (a.c.order || 0) - (b.c.order || 0)));
  const sel = attUI.day && attUI.day.slice(0, 7) === ym ? attUI.day : now.date.slice(0, 7) === ym ? now.date : Object.keys(by).sort()[0] || ym + '-01';
  let cells = ['日', '一', '二', '三', '四', '五', '六'].map(w => '<div class="at-dow">' + tt(w) + '</div>').join('');
  for (let i = 0; i < dow0; i++) cells += '<div class="at-cell off"></div>';
  for (let n = 1; n <= dim; n++) {
    const date = ym + '-' + pad(n);
    cells +=
      '<div class="at-cell' +
      (date === now.date ? ' today' : '') +
      (date === sel ? ' sel' : '') +
      '" data-act="att-day" data-date="' +
      date +
      '"><span class="dn">' +
      n +
      '</span>' +
      (by[date] || []).map(x => attPill(x.c, x.s, now)).join('') +
      '</div>';
  }
  const dayList = by[sel] || [];
  const [, sm, sd] = sel.split('-');
  return (
    '<div class="at-head"><button class="btn sm ghost" data-act="att-prev" aria-label="' +
    tt('上个月') +
    '">‹</button><b class="num">' +
    y +
    tt('年') +
    m +
    tt('月') +
    '</b><button class="btn sm" data-act="att-today">' +
    tt('今天') +
    '</button><button class="btn sm ghost" data-act="att-next" aria-label="' +
    tt('下个月') +
    '">›</button></div>' +
    '<div class="at-sum"><span>' +
    tt('出席') +
    ' <b>' +
    cnt.present +
    '</b></span><span>' +
    tt('缺席') +
    ' <b>' +
    cnt.absent +
    '</b></span><span>' +
    tt('迟到早退') +
    ' <b>' +
    cnt.late +
    '</b></span>' +
    (cnt.pending ? '<span>' + tt('待补记') + ' <b>' + cnt.pending + '</b></span>' : '') +
    '</div><div class="at-grid">' +
    cells +
    '</div><p class="small muted" style="margin:0">' +
    tt('点一下课程标记出席，再点一下标记缺席，第三下回到未记录。') +
    '</p><div class="at-day"><h3>' +
    +sm +
    tt('月') +
    +sd +
    tt('日') +
    ' ' +
    tt('周' + ATT.weekdayLabel(sel).slice(-1)) +
    '</h3>' +
    (dayList.length ? dayList.map(x => attDayRow(x.c, x.s, now)).join('') : '<p class="muted small" style="margin:0">' + tt('这一天没有课。') + '</p>') +
    '</div>'
  );
}
function attCoursesHtml(d, now) {
  const list = d.courses.filter(c => !c.archived);
  let h = '';
  list.forEach(c => {
    const st = ATT.computeStats(c, now);
    const open = !!attUI.open[c.id];
    const used = st.maxAbsent ? Math.min(100, (st.effAbsent / st.maxAbsent) * 100) : st.effAbsent > 0 ? 100 : 0;
    const cid = esc(c.id);
    h +=
      '<section class="sec at-course"><div class="row spread"><h2 class="grow">' +
      esc(c.name) +
      '</h2><span class="at-risk r-' +
      st.risk.level +
      '">' +
      tt(st.risk.label) +
      '</span></div>' +
      (c.teacher || c.room ? '<div class="small muted">' + esc([c.teacher, c.room].filter(Boolean).join('　')) + '</div>' : '') +
      '<div class="at-nums"><span>' +
      tt('出席') +
      ' <b>' +
      st.present +
      '</b></span><span>' +
      tt('缺席') +
      ' <b>' +
      st.absent +
      '</b></span><span>' +
      tt('迟到早退') +
      ' <b>' +
      (st.late + st.early) +
      '</b></span><span>' +
      tt('剩余') +
      ' <b>' +
      st.remaining +
      '</b></span></div>' +
      (st.maxAbsent === null
        ? '<div class="small muted">' + tt('还没有设置缺席上限。') + '</div>'
        : '<div class="at-bar"><i style="width:' + used + '%"></i></div><div class="small">' + tt('缺席') + ' <b>' + st.effAbsent + '</b> / ' + st.maxAbsent + (st.lateAsAbsence ? tt('（含迟到折算 ') + st.lateAsAbsence + tt('）') : '') + '　' + tt('还可以缺席') + ' <b>' + Math.max(0, st.remainAllow) + '</b></div>') +
      '<div class="small muted">' +
      tt('出勤率') +
      ' ' +
      attRate(st.rate) +
      (st.fuzzyTotal ? '　' + tt('含日期不详的 ') + st.fuzzyTotal + tt(' 次') : '') +
      (st.pendingPast ? '　' + tt('待补记 ') + st.pendingPast : '') +
      '</div>' +
      '<div class="row"><button class="btn sm" data-act="att-open" data-cid="' +
      cid +
      '">' +
      (open ? tt('收起课次') : tt('展开课次')) +
      '</button><button class="btn sm" data-act="att-course" data-cid="' +
      cid +
      '">' +
      tt('编辑课程') +
      '</button><button class="btn sm" data-act="att-fuzzy" data-cid="' +
      cid +
      '">' +
      tt('记一笔大概的') +
      '</button></div>';
    if (c.fuzzy && c.fuzzy.length)
      h +=
        '<div class="at-fz">' +
        c.fuzzy
          .map(
            f =>
              '<div class="row spread"><span class="small">' +
              tt(ATT.STATUS_LABEL[f.status]) +
              tt(' 约 ') +
              f.count +
              tt(' 次') +
              (f.note ? '，' + esc(f.note) : '') +
              '</span><button class="btn sm ghost" data-act="att-fuzzy-del" data-cid="' +
              cid +
              '" data-fid="' +
              esc(f.id) +
              '">' +
              tt('移除') +
              '</button></div>'
          )
          .join('') +
        '</div>';
    if (open)
      h +=
        '<div class="at-list">' +
        ATT.sortSessions(c.sessions)
          .map(s => attDayRow(c, s, now).replace('<b>' + esc(c.name) + '</b>', '<b>' + esc(s.date.slice(5).replace('-', '/') + ' ' + tt('周' + ATT.weekdayLabel(s.date).slice(-1))) + '</b>'))
          .join('') +
        '<div class="row"><button class="btn sm" data-act="att-addsess" data-cid="' +
        cid +
        '">' +
        tt('+ 课次') +
        '</button></div></div>';
    h += '</section>';
  });
  return h + '<div class="row"><button class="btn" data-act="att-course">' + tt('+ 新增课程') + '</button></div>';
}
function attStatsHtml(d, now) {
  const o = ATT.overallStats(d, now);
  const bar = r => '<div class="at-bar"><i style="width:' + (r == null ? 0 : Math.round(r * 100)) + '%"></i></div>';
  const cellH = (k, v) => '<div class="at-stat"><div class="small muted">' + tt(k) + '</div><div class="num at-v">' + v + '</div></div>';
  const rows = o.rows.slice().sort((a, b) => (a.st.rate == null ? 2 : a.st.rate) - (b.st.rate == null ? 2 : b.st.rate));
  return (
    '<section class="sec"><h2>' +
    tt('总览') +
    '</h2><div class="at-stats">' +
    cellH('总出勤率', attRate(o.rate)) +
    cellH('最近 4 周', o.recentHeld ? attRate(o.recentRate) : '—') +
    cellH('已确认上课', o.held) +
    cellH('出席', o.attended) +
    cellH('缺席', o.absent) +
    cellH('剩余课次', o.remaining) +
    (o.pendingPast ? cellH('待补记', o.pendingPast) : '') +
    '</div><p class="small muted" style="margin:0">' +
    tt('出勤率 = 出席 ÷（出席 + 缺席）。停课、未记录、预计缺席不算在内。') +
    (o.fuzzyTotal ? tt('含 ') + o.fuzzyTotal + tt(' 次日期不详的记录。') : '') +
    (o.guessCount ? tt('其中 ') + o.guessCount + tt(' 个课次是凭记忆，数字是估计值。') : '') +
    '</p></section><section class="sec"><h2>' +
    tt('各课程') +
    '</h2>' +
    rows
      .map(
        r =>
          '<div class="at-crow"><div class="row spread"><b>' +
          esc(r.name) +
          '</b><span class="num">' +
          attRate(r.st.rate) +
          '</span></div>' +
          bar(r.st.rate) +
          '<div class="small muted">' +
          tt('出席') +
          ' ' +
          r.st.attended +
          ' / ' +
          r.st.held +
          '　' +
          tt('缺席') +
          ' ' +
          r.st.effAbsent +
          (r.st.maxAbsent !== null ? ' / ' + r.st.maxAbsent : '') +
          '　' +
          tt('剩余') +
          ' ' +
          r.st.remaining +
          '</div></div>'
      )
      .join('') +
    '</section><section class="sec"><h2>' +
    tt('按月份') +
    '</h2>' +
    (o.months.length
      ? o.months
          .map(
            m =>
              '<div class="at-mrow"><span class="at-mn">' +
              m.ym.slice(0, 4) +
              tt('年') +
              Number(m.ym.slice(5)) +
              tt('月') +
              '</span>' +
              bar(m.rate) +
              '<span class="at-mv num">' +
              attRate(m.rate) +
              '<small>' +
              m.attended +
              '/' +
              m.held +
              '</small></span></div>'
          )
          .join('')
      : '<p class="muted small" style="margin:0">' + tt('还没有已确认的记录。') + '</p>') +
    (o.fuzzyTotal ? '<p class="small muted" style="margin:0">' + tt('按月份不含日期不详的记录。') + '</p>' : '') +
    '</section>'
  );
}
function viewAttend() {
  const d = attLoad(),
    now = ATT.nowJST();
  const seg = [
    ['cal', '日历'],
    ['courses', '课程'],
    ['stats', '统计'],
  ]
    .map(([k, l]) => '<button data-act="att-view" data-v="' + k + '" aria-pressed="' + (attUI.v === k) + '">' + tt(l) + '</button>')
    .join('');
  let h =
    pageHead(tt('出勤')) +
    '<div class="row spread"><div class="segctl">' +
    seg +
    '</div><div class="row" style="gap:6px"><button class="btn sm ghost" data-act="att-undo"' +
    (attUndoStack.length ? '' : ' disabled') +
    ' aria-label="' +
    tt('撤销') +
    '">' +
    tt('撤销') +
    '</button><button class="btn sm ghost" data-act="att-redo"' +
    (attRedoStack.length ? '' : ' disabled') +
    '>' +
    tt('重做') +
    '</button></div></div>';
  if (!d.courses.length)
    return (
      h +
      '<section class="sec"><h2>' +
      tt('还没有出勤数据') +
      '</h2><p style="margin:0">' +
      tt('出勤数据存在这台设备里，不放进银行的数据。设置了「同步到 GitHub」的话，会和银行用同一个私有仓库同步（另存为 attendance.json）。换设备或清理浏览器数据之前，也可以先导出备份。') +
      '</p><div class="row"><button class="btn primary" data-act="att-import">' +
      tt('导入数据') +
      '</button><button class="btn" data-act="att-course">' +
      tt('+ 新增课程') +
      '</button></div></section>'
    );
  h += attUI.v === 'courses' ? attCoursesHtml(d, now) : attUI.v === 'stats' ? attStatsHtml(d, now) : '<section class="sec">' + attCalHtml(d, now) + '</section>';
  h +=
    '<section class="sec"><h2>' +
    tt('数据') +
    '</h2><p class="small muted" style="margin:0">' +
    tt('不放进银行的数据（data.json）。') +
    '</p>' +
    attSyncStatusHtml() +
    '<div class="row"><button class="btn sm" data-act="att-import">' +
    tt('导入') +
    '</button><button class="btn sm" data-act="att-export">' +
    tt('导出备份') +
    '</button><button class="btn sm" data-act="att-brief">' +
    tt('复制给 AI 的说明') +
    '</button></div></section>';
  return h;
}

/* ---------- 弹窗 ---------- */
function attModalHtml(m) {
  const d = attLoad();
  if (m.kind === 'session') {
    const c = attCourse(d, m.cid),
      s = attSess(c, m.sid);
    if (!s) return '';
    const pick = ATT.STATUSES.map(k => '<button class="btn sm' + (m.status === k ? ' primary' : '') + '" data-act="att-pick" data-st="' + k + '">' + tt(ATT.STATUS_LABEL[k]) + '</button>').join('');
    return (
      '<h3>' +
      esc(c.name) +
      '　' +
      esc(s.label || s.date) +
      '</h3><p class="small muted" style="margin:0">' +
      esc(s.date + '　' + attTimeText(s)) +
      '</p><div class="row" style="gap:6px">' +
      pick +
      '</div><label class="field">' +
      tt('备注') +
      '<input type="text" id="at-note" maxlength="80" value="' +
      esc(s.note) +
      '"></label><label class="row" style="gap:8px"><input type="checkbox" id="at-guess"' +
      (s.guess ? ' checked' : '') +
      '>' +
      tt('凭记忆记录，还没有核对') +
      '</label><div class="row"><button class="btn primary" data-act="att-session-save">' +
      tt('保存') +
      '</button><button class="btn ghost danger" data-act="att-session-del">' +
      tt('删除这个课次') +
      '</button><button class="btn ghost" data-act="m-close">' +
      tt('取消') +
      '</button></div>'
    );
  }
  if (m.kind === 'addsess') {
    const c = attCourse(d, m.cid);
    return (
      '<h3>' +
      esc(c.name) +
      tt('：新增课次') +
      '</h3><label class="field">' +
      tt('日期') +
      '<input type="date" id="at-date" value="' +
      esc(ATT.nowJST().date) +
      '"></label><div class="row"><label class="field grow">' +
      tt('开始') +
      '<input type="time" id="at-start"></label><label class="field grow">' +
      tt('结束') +
      '<input type="time" id="at-end"></label></div><label class="field">' +
      tt('标签（可空）') +
      '<input type="text" id="at-label" maxlength="20"></label><div class="row"><button class="btn primary" data-act="att-addsess-save">' +
      tt('添加') +
      '</button><button class="btn ghost" data-act="m-close">' +
      tt('取消') +
      '</button></div>'
    );
  }
  if (m.kind === 'fuzzy') {
    const c = attCourse(d, m.cid);
    return (
      '<h3>' +
      esc(c.name) +
      tt('：记一笔大概的') +
      '</h3><p class="small muted" style="margin:0">' +
      tt('只记得大概次数、不记得是哪几次时用。它会计入统计；查清日期后，把对应课次标好，再移除这一笔。') +
      '</p><div class="row"><label class="field grow">' +
      tt('状态') +
      '<select id="at-fst"><option value="absent">' +
      tt('缺席') +
      '</option><option value="present">' +
      tt('出席') +
      '</option><option value="late">' +
      tt('迟到') +
      '</option></select></label><label class="field grow">' +
      tt('大约几次') +
      '<input type="number" inputmode="numeric" min="1" id="at-fcount" value="1"></label></div><label class="field">' +
      tt('说明（可空）') +
      '<input type="text" id="at-fnote" maxlength="60"></label><div class="row"><button class="btn primary" data-act="att-fuzzy-save">' +
      tt('保存') +
      '</button><button class="btn ghost" data-act="m-close">' +
      tt('取消') +
      '</button></div>'
    );
  }
  if (m.kind === 'course') {
    const c = m.cid ? attCourse(d, m.cid) : null;
    const p = ATT.normPolicy(c ? c.policy : null);
    const opt = (v, l) => '<option value="' + v + '"' + (p.mode === v ? ' selected' : '') + '>' + tt(l) + '</option>';
    return (
      '<h3>' +
      (c ? tt('编辑课程') : tt('新增课程')) +
      '</h3><label class="field">' +
      tt('课程名称') +
      '<input type="text" id="at-cname" maxlength="60" value="' +
      esc(c ? c.name : '') +
      '"></label><div class="row"><label class="field grow">' +
      tt('简称（日历里显示）') +
      '<input type="text" id="at-cshort" maxlength="6" value="' +
      esc(c ? c.short : '') +
      '"></label><label class="field grow">' +
      tt('教师') +
      '<input type="text" id="at-cteacher" maxlength="30" value="' +
      esc(c ? c.teacher : '') +
      '"></label></div><label class="field">' +
      tt('缺席上限') +
      '<select id="at-cmode">' +
      opt('unset', '暂不设置') +
      opt('fixed', '固定次数') +
      opt('fraction', '总课次的比例（不含停课）') +
      '</select></label><div class="row"><label class="field grow">' +
      tt('最多缺席（次）') +
      '<input type="number" inputmode="numeric" min="0" id="at-cfixed" value="' +
      (p.fixed == null ? '' : p.fixed) +
      '"></label><label class="field grow">' +
      tt('比例：几分之') +
      '<input type="number" inputmode="numeric" min="1" id="at-cden" value="' +
      p.ratio[1] +
      '"></label></div><label class="field">' +
      tt('每几次迟到或早退折算 1 次缺席（0 为不折算）') +
      '<input type="number" inputmode="numeric" min="0" id="at-cle" value="' +
      p.lateEquivalent +
      '"></label><label class="row" style="gap:8px"><input type="checkbox" id="at-cex"' +
      (p.excusedCountsAsAbsence ? ' checked' : '') +
      '>' +
      tt('请假也算缺席') +
      '</label><div class="row"><button class="btn primary" data-act="att-course-save"' +
      (c ? ' data-cid="' + esc(c.id) + '"' : '') +
      '>' +
      tt('保存') +
      '</button>' +
      (c ? '<button class="btn ghost danger" data-act="att-course-del" data-cid="' + esc(c.id) + '">' + tt('删除课程') + '</button>' : '') +
      '<button class="btn ghost" data-act="m-close">' +
      tt('取消') +
      '</button></div>'
    );
  }
  if (m.kind === 'import') {
    if (m.step === 'preview') {
      const lines = m.lines.map(x => '<div class="small" style="padding:4px 0;border-bottom:1px solid var(--line)">' + esc(x) + '</div>').join('');
      return (
        '<h3>' +
        tt('导入：确认') +
        '</h3><p style="margin:0">' +
        esc(m.summary) +
        '</p><div style="max-height:40vh;overflow-y:auto">' +
        lines +
        '</div><div class="row"><button class="btn primary" data-act="att-import-ok"' +
        (m.empty ? ' disabled' : '') +
        '>' +
        tt('确认导入') +
        '</button><button class="btn ghost" data-act="att-import-back">' +
        tt('返回') +
        '</button></div>'
      );
    }
    return (
      '<h3>' +
      tt('导入出勤数据') +
      '</h3><p class="small muted" style="margin:0">' +
      tt('粘贴 AI 给的补丁，或之前导出的备份。会先预览，确认后才写入。数据只存在这台设备里。') +
      '</p><textarea id="at-imp" rows="8" style="width:100%;font-size:13px" placeholder="{ ... }">' +
      esc(m.text || '') +
      '</textarea><div class="row"><label class="btn sm" for="at-file">' +
      tt('选择文件') +
      '</label><input type="file" id="at-file" accept=".json,application/json,.txt" hidden><button class="btn primary" data-act="att-import-preview">' +
      tt('解析并预览') +
      '</button><button class="btn ghost" data-act="m-close">' +
      tt('取消') +
      '</button></div>'
    );
  }
  return '';
}
const attOpen = m => {
  attLoad();
  modal = Object.assign({ type: 'att' }, m);
  renderLayer();
};
function attParse(text) {
  let t = String(text || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  if (!t) throw new Error(tt('内容是空的'));
  try {
    return JSON.parse(t);
  } catch (e) {
    const a = t.indexOf('{'),
      b = t.lastIndexOf('}');
    if (a >= 0 && b > a) {
      try {
        return JSON.parse(t.slice(a, b + 1));
      } catch (e2) {}
    }
    throw new Error(tt('不是有效的 JSON'));
  }
}
function attPreview() {
  const box = $('#at-imp');
  if (box) modal.text = box.value;
  let raw;
  try {
    raw = attParse(modal.text);
  } catch (e) {
    return void toast(esc(e.message));
  }
  const cur = attLoad();
  if (raw && raw.format === ATT.PATCH_FORMAT) {
    const r = ATT.applyPatch(cur, raw);
    const sm = r.summary;
    modal = Object.assign(modal, {
      step: 'preview',
      kind: 'import',
      mode: 'patch',
      next: r.data,
      empty: !sm.ok,
      summary: (raw.description ? raw.description + '：' : '') + tt('可执行 ') + sm.ok + tt(' 项，无变化 ') + sm.noop + tt(' 项，出错 ') + sm.error + tt(' 项（出错的会跳过）'),
      lines: r.report.flatMap(x => (x.status === 'error' ? ['! ' + x.message] : x.status === 'noop' ? [x.message + tt('（无变化）')] : [x.message].concat(x.lines))),
    });
  } else if (raw && Array.isArray(raw.courses)) {
    let inc;
    try {
      inc = ATT.normalizeData(raw);
    } catch (e) {
      return void toast(esc(e.message));
    }
    const n = ATT.countAll(inc.data);
    const merged = cur.courses.length ? ATT.mergeDocs(cur, inc.data) : inc.data;
    modal = Object.assign(modal, {
      step: 'preview',
      kind: 'import',
      mode: 'full',
      next: merged,
      empty: false,
      summary: tt('完整数据：') + n.courses + tt(' 门课，') + n.sessions + tt(' 个课次。') + (cur.courses.length ? tt('会和现有数据合并，同一条记录以更新的为准，不在导入里的课程不会被删除。') : tt('现在是空的，会直接导入。')),
      lines: inc.data.courses.map(c => c.name + '（' + c.sessions.length + tt(' 个课次') + '）').concat(inc.warnings),
    });
  } else return void toast(tt('这不是出勤的补丁或备份。'));
  renderLayer();
}
function attImportOk() {
  const next = modal && modal.next;
  if (!next) return;
  try {
    localStorage.setItem(ATT_PREV_KEY, JSON.stringify(attLoad()));
  } catch (e) {}
  attMutate(tt('导入出勤数据'), d => {
    Object.keys(d).forEach(k => delete d[k]);
    Object.assign(d, clone(next));
  });
  modal = null;
  renderLayer();
  toast(tt('已导入。导入前的版本留了一份，也可以撤销。'));
}

/* ---------- 按钮 ---------- */
const ATT_ACT = {
  'att-view': el => {
    attUI.v = el.dataset.v;
    renderMain();
  },
  'att-prev': () => attShiftMonth(-1),
  'att-next': () => attShiftMonth(1),
  'att-today': () => {
    attUI.month = '';
    attUI.day = '';
    renderMain();
  },
  'att-day': el => {
    attUI.day = el.dataset.date;
    renderMain();
  },
  'att-cycle': el => {
    attCycle(el.dataset.cid, el.dataset.sid);
  },
  'att-undo': attUndo,
  'att-redo': attRedo,
  'att-open': el => {
    attUI.open[el.dataset.cid] = !attUI.open[el.dataset.cid];
    renderMain();
  },
  'att-session': el => {
    const s = attSess(attCourse(attLoad(), el.dataset.cid), el.dataset.sid);
    if (s) attOpen({ kind: 'session', cid: el.dataset.cid, sid: el.dataset.sid, status: s.status });
  },
  'att-pick': el => {
    modal.status = el.dataset.st;
    const n = $('#at-note'),
      g = $('#at-guess');
    if (n) modal.note = n.value;
    if (g) modal.guess = g.checked;
    renderLayer();
    const n2 = $('#at-note'),
      g2 = $('#at-guess');
    if (n2 && modal.note !== undefined) n2.value = modal.note;
    if (g2 && modal.guess !== undefined) g2.checked = modal.guess;
  },
  'att-session-save': () => {
    const { cid, sid, status } = modal,
      note = $('#at-note').value.trim(),
      guess = $('#at-guess').checked,
      s0 = attSess(attCourse(attLoad(), cid), sid);
    attMutate(tt('修改课次'), (d, t) => {
      const s = attSess(attCourse(d, cid), sid);
      if (s) Object.assign(s, { status, note, guess: guess && status !== 'none', updatedAt: t });
    });
    if (s0 && s0.status !== status) attMaybeReward(cid, s0, status);
    closeModal();
  },
  'att-session-del': () => {
    const { cid, sid } = modal;
    attMutate(tt('删除课次'), (d, t) => {
      const c = attCourse(d, cid);
      c.sessions = c.sessions.filter(s => s.id !== sid);
      d.tombstones[cid + '/' + sid] = t;
    });
    closeModal();
    toast(tt('已删除，可以在上面撤销。'));
  },
  'att-addsess': el => attOpen({ kind: 'addsess', cid: el.dataset.cid }),
  'att-addsess-save': () => {
    const date = $('#at-date').value;
    if (!ATT.isDate(date)) return void toast(tt('请填写有效的日期。'));
    const start = $('#at-start').value,
      end = $('#at-end').value,
      label = $('#at-label').value.trim(),
      cid = modal.cid;
    let err = '';
    attMutate(tt('新增课次'), (d, t) => {
      const c = attCourse(d, cid);
      if (c.sessions.some(s => s.date === date && (s.start || '') === (start || ''))) {
        err = tt('已经有相同日期和时间的课次。');
        return;
      }
      const s = ATT.newSession(cid, { date, start, end, label }, t);
      if (c.sessions.some(x => x.id === s.id)) s.id = ATT.uid(cid + '-s');
      delete d.tombstones[cid + '/' + s.id];
      c.sessions.push(s);
    });
    if (err) return void toast(err);
    closeModal();
  },
  'att-fuzzy': el => attOpen({ kind: 'fuzzy', cid: el.dataset.cid }),
  'att-fuzzy-save': () => {
    const item = ATT.normFuzzy([{ status: $('#at-fst').value, count: $('#at-fcount').value, note: $('#at-fnote').value.trim() }])[0];
    const cid = modal.cid;
    if (!item) return;
    attMutate(tt('记一笔大概的'), (d, t) => {
      const c = attCourse(d, cid);
      item.updatedAt = t;
      c.fuzzy = (c.fuzzy || []).concat([item]);
      c.updatedAt = t;
    });
    closeModal();
  },
  'att-fuzzy-del': el => {
    attMutate(tt('移除记不清的记录'), (d, t) => {
      const c = attCourse(d, el.dataset.cid);
      c.fuzzy = (c.fuzzy || []).filter(f => f.id !== el.dataset.fid);
      c.updatedAt = t;
    });
  },
  'att-course': el => attOpen({ kind: 'course', cid: el.dataset.cid || '' }),
  'att-course-save': el => {
    const name = $('#at-cname').value.trim();
    if (!name) return void toast(tt('请填写课程名称。'));
    const mode = $('#at-cmode').value,
      fixedRaw = $('#at-cfixed').value;
    const policy = ATT.normPolicy({ mode, fixed: fixedRaw === '' ? null : fixedRaw, ratio: [1, $('#at-cden').value || 3], lateEquivalent: $('#at-cle').value, excusedCountsAsAbsence: $('#at-cex').checked });
    if (policy.mode === 'fixed' && policy.fixed === null) policy.mode = 'unset';
    const raw = { name, short: $('#at-cshort').value.trim(), teacher: $('#at-cteacher').value.trim() };
    const cid = el.dataset.cid;
    attMutate(cid ? tt('编辑课程') : tt('新增课程'), (d, t) => {
      if (cid) {
        const c = attCourse(d, cid);
        Object.assign(c, raw, { policy, updatedAt: t });
      } else {
        const c = ATT.newCourse(Object.assign({}, raw, { policy }), d, t);
        delete d.tombstones[c.id];
        d.courses.push(c);
        attUI.open[c.id] = true;
        attUI.v = 'courses';
      }
    });
    closeModal();
  },
  'att-course-del': el => {
    const c0 = attCourse(attLoad(), el.dataset.cid);
    confirmBox(tt('删除课程'), tt('删除「') + esc(c0.name) + tt('」和它的全部课次？可以用撤销找回。'), tt('删除'), () => {
      attMutate(tt('删除课程'), (d, t) => {
        d.courses = d.courses.filter(c => c.id !== el.dataset.cid);
        d.tombstones[el.dataset.cid] = t;
      });
      closeModal();
    });
  },
  'att-import': () => attOpen({ kind: 'import', step: 'in', text: '' }),
  'att-import-preview': attPreview,
  'att-import-back': () => {
    modal.step = 'in';
    modal.kind = 'import';
    renderLayer();
  },
  'att-import-ok': attImportOk,
  'att-export': () => {
    modal = { type: 'copy', data: JSON.stringify(attLoad(), null, 1) };
    renderLayer();
  },
  'att-brief': () => {
    copyText(ATT.buildAIBrief(attLoad()));
  },
};
function attShiftMonth(n) {
  const now = ATT.nowJST();
  const ym = attUI.month || now.date.slice(0, 7);
  const [y, m] = ym.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  attUI.month = t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1);
  attUI.day = '';
  renderMain();
}
document.addEventListener('change', e => {
  if (e.target.id !== 'at-file' || !e.target.files[0]) return;
  const fr = new FileReader();
  fr.onload = () => {
    if (modal && modal.type === 'att') {
      modal.text = String(fr.result || '');
      renderLayer();
      attPreview();
    }
  };
  fr.readAsText(e.target.files[0]);
  e.target.value = '';
});
