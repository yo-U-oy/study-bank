/* 抽卡银行 · timer.js：启动、提示气泡、计时
   app 的各个文件按 index.html 里的顺序加载，共用同一个全局作用域（见 AGENTS.md「代码结构」）。 */
/* ---------- 启动 ---------- */
function boot() {
  // 请浏览器把这个网站的数据当作「要保留的」，空间紧张时不要自动清掉（浏览器可能不答应，不影响使用）
  try {
    if (navigator.storage && navigator.storage.persist)
      navigator.storage
        .persisted()
        .then(p => p || navigator.storage.persist())
        .catch(() => {});
  } catch (e) {}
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
    if (prepareState(Date.now())) save();
    if (S.timer) overlayOpen = true;
    checkRollover(Date.now());
    ghSchedule(1500);
  }
  render();
}
function checkRollover(now) {
  if (S.today.key !== L.dayKey(now) || S.week.key !== L.weekKey(now)) {
    const pen = L.applyPenalty(S, now); // 可选的惩罚：要在换日之前算（还看得到前一天的任务）
    L.rollover(S, now);
    save(); // 换日不再清掉撤回记录：隔夜的计时结束后也能撤回
    if (pen.length) {
      logAppend(pen);
      const sum = pen.reduce((a, e) => a + (e.yen ? -e.yen : -e.min), 0);
      setTimeout(
        () =>
          toast(
            tt('按你定的惩罚规则扣了 ') +
              (L.penaltyCfg(S).yen ? yen(sum) : fmtMin(sum)) +
              tt('：') +
              pen.map(e => ttLabel(e.label).replace(/^惩罚：|^Penalty: /, '')).join(tt('；')) +
              tt('。'),
            9000
          ),
        600
      );
    }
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
// 这次计时离下一张专注券（或今天的启动奖）还差几秒。没有下一张（比如今天的时长券满了）返回 0
const ALMOST_SEC = 5 * 60;
function nextTixLeft(now) {
  const s = S.settings,
    d = S.today,
    t = S.timer;
  if (!t || t.kind !== 'study' || t.rec) return 0;
  const live = d.totalSec + liveExtra(now);
  if (!d.start && s.startTickets > 0 && live < s.startMin * 60) return s.startMin * 60 - live;
  if (!(s.segTickets > 0) || (s.segCap > 0 && d.segs >= s.segCap)) return 0;
  return Math.max(0, (d.segs + 1) * s.segMin * 60 - live);
}
// 点「结束」时离下一张券只差几分钟：轻轻问一句要不要继续。选结束就照常结束，不扣任何东西
function almostHtml(m) {
  return String(
    html`<h3>${tt('再 # 分钟就有下一张券').replace('#', Math.max(1, Math.ceil(m.left / 60)))}</h3>
      <p style="margin:0">${tt('要继续吗？现在结束也完全没关系，这次的时间都会记下。')}</p>
      <div class="row">
        <button class="btn primary" data-act="almost-go">${tt('继续')}</button
        ><button class="btn ghost" data-act="almost-stop">${tt('结束')}</button>
      </div>`
  );
}
// 结束计时后的小结：这次多久、这次一共拿到几张券（计时途中拿到的也算），去抽奖。不写钱（做事的时候只想着券）
function doneHtml(m) {
  const can = L.canDraw(S);
  return String(
    html`<h3>${tt('这次专注了 ') + fmtMin(Math.floor(m.sec / 60))}</h3>
      ${
        m.tix
          ? raw(html`<p class="donegot">${tt('拿到')} <b class="num">${m.tix}</b> ${tt('张抽奖券')}</p>`)
          : raw(html`<p style="margin:0">${tt('时间已经记下了。')}</p>`)
      }
      <p class="small muted" style="margin:0">${tt('今天一共专注 ') + fmtMin(Math.floor(S.today.totalSec / 60)) + tt('，手里有 ') + S.tickets + tt(' 张券。')}</p>
      <div class="row">
        ${can ? raw(html`<button class="btn primary" data-act="done-draw">${tt('去抽奖')}</button>`) : ''}<button
          class="btn ${can ? 'ghost' : 'primary'}"
          data-act="m-close"
        >
          ${tt('好')}
        </button>
      </div>`
  );
}
function stopTimer(force) {
  const t = S.timer;
  if (!t) return;
  const now = Date.now(),
    sec = L.elapsedSec(t, now);
  if (!force && sec <= 3 * 3600) {
    const left = nextTixLeft(now);
    if (left > 0 && left <= ALMOST_SEC) {
      modal = { type: 'almost', left };
      renderLayer();
      return;
    }
  }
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
    modal = { type: 'done', sec, tix: (t.tix || 0) + ev.reduce((a, e) => a + (e.tix > 0 ? e.tix : 0), 0) };
    renderLayer();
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
