/* 抽卡银行 · undo.js：撤销、计时中的检查、提醒和闹铃、银行和余额
   app 的各个文件按 index.html 里的顺序加载，共用同一个全局作用域（见 AGENTS.md「代码结构」）。 */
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
  const n = ev.reduce((a, e) => a + (e.tix > 0 ? e.tix : 0), 0);
  probe.timer.tix = (probe.timer.tix || 0) + n; // 这次计时一共拿到几张，结束时的小结用
  S = probe;
  logAppend(ev);
  save();
  celebrate(ev);
  ticketPop(n);
  renderMain();
}
// 计时界面开着时，拿到券的那一刻在圆圈上弹出「+1 张券」，让人知道刚才那段没白做
function ticketPop(n) {
  const ov = document.querySelector('#layer .overlay');
  if (!n || !ov) return;
  const el = document.createElement('div');
  el.className = 'tixpop';
  el.setAttribute('aria-hidden', 'true'); // 读屏软件已经会读提示气泡
  el.textContent = tt('+# 张券').replace('#', n);
  ov.appendChild(el);
  setTimeout(() => el.remove(), 2600);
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
