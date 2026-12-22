/* 抽卡银行 · main.js：渲染、按钮事件、拖动排序、启动
   app 的各个文件按 index.html 里的顺序加载，共用同一个全局作用域（见 AGENTS.md「代码结构」）。 */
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
// 设置里已经没有「动画」开关（2.0.0）。localStorage 的 bank-calm 为 1 时 html 上加 calm 类，CSS 关掉动画；只给自动测试用，界面里不再提供
const calmOn = () => document.documentElement.classList.contains('calm');
function notifyHtml() {
  if (!('Notification' in window)) return '';
  const denied = Notification.permission === 'denied';
  return String(
    html`<section class="sec">
      <h2>${tt('系统通知')}</h2>
      <p class="small muted" style="margin:0">${tt('倒计时到点、游戏时间快用完、借着玩的提醒，在 App 切到后台时也弹系统通知。')}</p>
      <p class="small muted" style="margin:0">
        ${tt('限制：只有 App 还开着（切到后台不久）时才有用，完全关掉就收不到；iPhone、iPad 要先「添加到主屏幕」，从主屏幕打开才能用。')}
      </p>
      ${
        denied
          ? html`<p class="small" style="margin:0;color:var(--warn)">
            ${tt('通知被系统关掉了。要用的话，请在手机的「设置」里允许这个 App 发通知。')}
          </p>`
          : html`<div class="segctl">
            ${[
              ['0', '不用'],
              ['1', '打开通知'],
            ].map(([k, l]) => html`<button data-act="notify" data-v="${k}" aria-pressed="${(k === '1') === notifyOn()}">${tt(l)}</button>`)}
          </div>`
      }
    </section>`
  );
}
// 叫法：只在中文界面显示。默认词「游戏」「专注」故意不经过 tt()，免得被换掉
function termsHtml() {
  if (window.LANG === 'en') return '';
  const t = (S.settings && S.settings.terms) || {};
  return String(html`<div style="border-top:1px solid var(--line);padding-top:12px;display:flex;flex-direction:column;gap:10px"><h3 style="margin:0;font-size:16px;color:var(--brass-hi)">${tt('叫法')}</h3>
    <p class="small muted" style="margin:0">${tt('不想叫「')}${L.TERM_DEFAULT.play}${tt('」「')}${L.TERM_DEFAULT.focus}${tt('」的话，可以换成自己的词，比如「看剧」「学习」「练琴」。只换界面上的字，流水里已经记下的不变。马上生效。')}</p>
    <div class="grid2">${!L.moneyCfg(S).noGame && html`<label class="field">${tt('奖励的活动（默认：')}${L.TERM_DEFAULT.play}${tt('）')}<input type="text" id="term-play" maxlength="4" placeholder="${L.TERM_DEFAULT.play}" value="${t.play || ''}"></label>`}
    <label class="field">${tt('要做的事（默认：')}${L.TERM_DEFAULT.focus}${tt('）')}<input type="text" id="term-focus" maxlength="4" placeholder="${L.TERM_DEFAULT.focus}" value="${t.focus || ''}"></label></div>
    <p class="small" id="term-err" style="margin:0;color:var(--warn)"></p>
    <div class="row"><button class="btn" data-act="terms-save">${tt('保存叫法')}</button></div></div>`);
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
    tt('<p class="small muted" style="margin:0">用什么奖励自己？之后可以在设置「奖池」里换。</p>') +
    tt('<button class="btn primary" data-act="create">用游戏时间奖励自己（送 55 分钟）</button>') +
    tt('<button class="btn" data-act="create-money">只要零花钱，不玩游戏（送 3 张券）</button>') +
    langHtml() +
    '</div>'
  );
}
// 计时中：底部导航上对应的那一格（学习计时在「今天」，游戏计时在「游戏」）亮一个小点，在哪一页都看得到。暂停时是空心的点
function timerMark() {
  const t = phase === 'ready' && S && S.timer,
    b = document.body;
  b.dataset.timer = t ? (t.kind === 'play' ? 'play' : 'study') : '';
  b.classList.toggle('tpaused', !!(t && t.paused));
  document.querySelectorAll('#tabs button').forEach(el => {
    // 读屏软件看不到小点，所以在按钮的名字后面加上「正在计时」
    if (t && el.dataset.tab === (t.kind === 'play' ? 'draw' : 'today'))
      el.setAttribute('aria-label', el.textContent.trim() + tt('（正在计时）'));
    else el.removeAttribute('aria-label');
  });
}
function renderMain() {
  relabelTabs();
  timerMark();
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
      : view === 'attend'
        ? viewAttend()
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
  whenAuto();
  if (modal && modal.type === 'copy') {
    const ta = $('#copyta');
    if (ta) ta.value = modal.data;
  }
  updateClock(Date.now());
}
// 底部导航的字：叫法、奖励方式改了要跟着换（每次画主页面时都更新）
function relabelTabs() {
  document.querySelectorAll('#tabs button[data-raw]').forEach(el => {
    const n = el.lastChild;
    // 不玩游戏时第二个标签叫「抽奖」
    if (n && n.nodeType === 3) n.textContent = el.dataset.raw === '游戏' && S && L.moneyCfg(S).noGame ? tt('抽奖') : tt(el.dataset.raw);
  });
}
function render() {
  renderMain();
  if (!modal) renderLayer();
}
function setView(v) {
  view = v;
  if (v === 'attend') attSyncKick();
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
  // 只要零花钱：奖池全是日元，开户礼包换成 3 张抽奖券
  'create-money': () => {
    S = localizeDefaults(L.initialState(Date.now()));
    phase = 'ready';
    S.settings = L.withRewardMode(S.settings, 'money');
    S.bank = 0;
    S.tickets += 3;
    save();
    logAppend([{ label: '测试礼包', min: 0, tix: 3 }]);
    render();
    toast(tt('银行开好了，送你 3 张抽奖券。'));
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
  'count-open': el => {
    modal = { type: 'count', id: el.dataset.id };
    renderLayer();
    const n = $('#cnt-n');
    if (n) n.select();
  },
  'cnt-quick': el => {
    $('#cnt-n').value = el.dataset.n;
  },
  'cnt-save': () => {
    const x = S.tasks.find(q => q.id === modal.id),
      n = Math.round(Number($('#cnt-n').value));
    if (!x) return closeModal();
    if (!(n >= 1)) return void ($('#merr').textContent = tt('请填一个大于 0 的数。'));
    const ev = act(tt('记录：') + x.name + ' +' + n + (x.unit || ''), () => {
      const e = L.manualCheck(S, x.id, n);
      logAppend(e);
      return e;
    });
    save();
    closeModal();
    render();
    celebrate(ev);
    toastUndo(tt('记上了：') + x.name + ' +' + n + (x.unit || ''));
  },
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
  borrow: () => {
    modal = { type: 'borrow' };
    renderLayer();
    const n = $('#bo-amt');
    if (n) n.focus();
  },
  'm-borrow': () => {
    const v = Math.round(Number($('#bo-amt').value)),
      c = L.moneyCfg(S),
      room = Math.max(0, c.loan - (S.debt || 0));
    if (!(v > 0)) {
      $('#merr').textContent = tt('请输入大于 0 的金额。');
      return;
    }
    if (v > room) {
      $('#merr').textContent = tt('最多还能借 ') + yen(room) + tt('。');
      return;
    }
    const r = act(tt('借零花钱 ') + yen(v), () => {
      const x = L.borrowMoney(S, v);
      if (x.yen) logAppend([{ label: '借零花钱', min: 0, tix: 0, yen: x.yen }]);
      return x;
    });
    save();
    closeModal();
    toast(tt('借了 ') + yen(r.yen) + tt('。之后进来的钱会先还。'));
  },
  exchange: () => {
    modal = { type: 'exchange' };
    renderLayer();
    const n = $('#ex-amt');
    if (n) n.focus();
  },
  'm-exchange': () => {
    const v = Math.round(Number($('#ex-amt').value)),
      mc = L.moneyCfg(S);
    if (!(v > 0)) {
      $('#merr').textContent = tt('请输入大于 0 的金额。');
      return;
    }
    const room = L.moneyRoom(S),
      need = Math.ceil((v * 60) / (mc.rate || 1));
    if (v > room) {
      $('#merr').textContent = tt('这个月最多还能换 ') + yen(room) + tt('。');
      return;
    }
    if (need > S.bank) {
      $('#merr').textContent = tt('游戏时间不够。') + tt('要用掉 ') + need + tt(' 分钟游戏时间。');
      return;
    }
    const r = act(tt('游戏时间换零花钱 ') + yen(v), () => {
      const x = L.exchangeMoney(S, v);
      if (x.yen) {
        const en = [{ label: '游戏时间换零花钱', min: -x.min, tix: 0, yen: x.yen }];
        if (x.repaid) en.push({ label: '还借的钱', min: 0, tix: 0, yen: -x.repaid });
        logAppend(en);
      }
      return x;
    });
    save();
    closeModal();
    toast(tt('已换成 ') + yen(r.yen) + tt('，用掉 ') + r.min + tt(' 分钟游戏时间。'));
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
  stop: () => stopTimer(),
  'almost-go': () => {
    modal = null;
    if (S.timer && S.timer.paused) pauseTimer();
    else render();
  },
  'almost-stop': () => {
    modal = null;
    stopTimer(true);
    renderLayer();
  },
  'done-draw': () => {
    modal = null;
    renderLayer();
    setView('draw');
  },
  pick: () => pickTask(),
  'pick-again': () => pickTask(modal && modal.id),
  'pick-start': () => {
    const t = S.tasks.find(x => x.id === modal.id);
    modal = null;
    renderLayer();
    if (t) startTimer('study', t);
  },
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
  // 把推荐的零花钱奖池填进输入框（不直接保存：还要点「保存设置」，照常问什么时候生效）
  'pool-recommend': () => {
    (L.moneyCfg(S).noGame ? L.RECOMMEND_NO_GAME_POOL : L.RECOMMEND_MONEY_POOL).forEach((x, i) => {
      const p = $('#pool-p-' + i),
        m = $('#pool-m-' + i),
        u = $('#pool-u-' + i);
      if (p) p.value = x.p;
      if (m) m.value = x.m;
      if (u) u.value = x.u === 'y' ? 'y' : 'min';
    });
    toast(tt('已经填好，确认后点「保存设置」。'));
  },
  'terms-save': () => {
    const tp = $('#term-play'), // 只有零花钱时没有这一项，保留原来的
      t = { play: tp ? tp.value.trim() : (S.settings.terms || {}).play || '', focus: $('#term-focus').value.trim() },
      err = L.termsError(t);
    if (err) return void ($('#term-err').textContent = tt(err));
    const terms = {};
    if (t.play && t.play !== L.TERM_DEFAULT.play) terms.play = t.play;
    if (t.focus && t.focus !== L.TERM_DEFAULT.focus) terms.focus = t.focus;
    S.settings = Object.assign({}, S.settings);
    if (Object.keys(terms).length) S.settings.terms = terms;
    else delete S.settings.terms;
    save();
    render();
    toast(tt('叫法已保存。'));
  },
  lang: el => {
    if (el.dataset.l !== window.LANG) window.setLang(el.dataset.l);
  },
  'gh-save': ghSave,
  'save-credit': saveCredit,
  'save-penalty': savePenalty,
  'save-attend-reward': saveAttendReward,
  'take-rest': () =>
    confirmBox(
      tt('今天休息？'),
      tt('今天的每日任务没完成也不扣。本周还能休息 ') + L.restLeft(S) + tt(' 天（包括今天）。'),
      tt('今天休息'),
      () => {
        act(tt('今天休息'), () => L.takeRest(S));
        save();
        render();
      }
    ),
  'err-copy': () => {
    const text = recentErrors()
      .map(e => [e.t, e.v, e.where, e.msg].join(' | '))
      .join('\n');
    copyText('学习抽卡银行 ' + APP_VERSION + ' 最近的错误：\n' + text);
  },
  'err-clear': () => {
    try {
      localStorage.removeItem('bank-errors');
    } catch (e) {}
    renderMain();
  },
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
  const fn = ACT[el.dataset.act] || ATT_ACT[el.dataset.act];
  if (fn && (S || el.dataset.act === 'create' || el.dataset.act === 'create-money')) fn(el, e);
});
document.addEventListener('change', e => {
  if (e.target.id === 't-how') {
    taskDraftRead();
    renderLayer();
    return;
  }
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
