/* 抽卡银行 · today.js：今天页：日常任务、生效时间、特别任务列表
   app 的各个文件按 index.html 里的顺序加载，共用同一个全局作用域（见 AGENTS.md「代码结构」）。 */
/* ---------- 页面：今天 ---------- */
function banners() {
  let h = '';
  return h;
}
// 心愿单：只在打开零花钱时显示。做完的（买了的）只留最近 3 个
// 打开了惩罚时，今天页上写一行规则（不写还剩几项），并给「今天休息」
function penaltyTodayHtml() {
  const c = L.penaltyCfg(S);
  if (!c.on) return '';
  const amt = n => (c.yen ? yen(n) : fmtMin(n));
  if (S.today.rest) return String(html`<p class="small muted penaltyline" style="margin:0">${tt('今天休息，每日任务不扣。')}</p>`);
  return String(
    html`<div class="row spread penaltyline small"><span class="muted">${
      !c.since
        ? tt('惩罚从明天开始算。')
        : tt('惩罚已打开：今天的每日任务没完成的，明天凌晨 4 点每项扣 ') + amt(c.perDaily) + tt('（最多 ') + amt(c.capDay) + tt('）。')
    }</span>${!!c.since && L.restLeft(S) > 0 && html`<button class="btn sm ghost" data-act="take-rest">${tt('今天休息')}</button>`}</div>`
  );
}
function wishHtml() {
  if (!L.moneyCfg(S).on) return '';
  const list = S.wishes || [],
    open = list.filter(w => !w.doneAt),
    done = list
      .filter(w => w.doneAt)
      .slice(-3)
      .reverse(),
    have = S.money || 0;
  const row = w => {
    const pct = Math.min(100, Math.floor((have / w.price) * 100)),
      ok = have >= w.price;
    return html`<div class="wish${ok ? ' ok' : ''}">
      <div class="row spread"><b>${w.name}</b><span class="num small">${yen(w.price)}</span></div>
      <div class="progbar"><span style="width:${pct}%"></span></div>
      <div class="row spread small">
        <span class="muted">${ok ? tt('攒够了') : tt('已经攒了 ') + pct + '%'}</span>
        <span class="row" style="gap:6px">
          ${ok && html`<button class="btn sm primary" data-act="wish-buy" data-id="${w.id}">${tt('买了')}</button>`}
          <button class="btn sm ghost" data-act="wish-del" data-id="${w.id}">${tt('删除')}</button>
        </span>
      </div>
    </div>`;
  };
  return String(
    html`<section class="sec wishes">
      <div class="row spread">
        <h2>${tt('心愿单')}</h2>
        <button class="btn sm" data-act="wish-open">${tt('+ 加一个')}</button>
      </div>
      ${
        !open.length &&
        !done.length &&
        html`<p class="small muted" style="margin:0">${tt('写下想买的东西和价格，零花钱攒够了会告诉你。')}</p>`
      }
      ${open.map(row)}
      ${!!done.length && html`<p class="small muted" style="margin:0">${tt('已经买了：')}${done.map(w => w.name).join(tt('、'))}</p>`}
    </section>`
  );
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
  const debtNote =
    S.debt > 0
      ? '<p class="small muted" style="margin:0">' + tt('借了 ') + yen(S.debt) + tt('，之后进来的钱会先还。') + '</p>'
      : '';
  const borrowBtn =
    mc.on && mc.loan > 0 && (S.debt || 0) < mc.loan ? '<button class="btn ghost" data-act="borrow">' + tt('借钱') + '</button>' : '';
  if (moneyOnly)
    return (
      '<section class="bank">' +
      head +
      '<div class="amount">' +
      yen(S.money || 0) +
      '</div>' +
      capNote +
      debtNote +
      '<div class="row"><button class="btn primary" data-act="spend">' +
      tt('花掉') +
      '</button>' +
      borrowBtn +
      '</div></section>'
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
        capNote +
        debtNote
      : '') +
    '<div class="row">' +
    '<button class="btn primary" data-act="play"' +
    (t ? ' disabled' : '') +
    tt('>开始游戏计时</button>') +
    tt('<button class="btn ghost" data-act="deduct">手动扣除</button>') +
    (mc.on ? '<button class="btn ghost" data-act="spend">' + tt('花掉') + '</button>' : '') +
    (mc.on && !mc.noGame && mc.rate > 0 ? '<button class="btn ghost" data-act="exchange">' + tt('换成零花钱') + '</button>' : '') +
    borrowBtn +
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
  const parts = [tix ? tix + tt(' 张券') : '', min ? fmtMin(min) : '', yenN ? yen(yenN) : ''].filter(Boolean);
  return String(html`<p class="small" style="margin:0;color:var(--brass-hi)">${tt('今天拿到：')}${parts.join(tt('、'))}</p>`);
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
  h += penaltyTodayHtml();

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
    if (pickList().length > 1)
      h +=
        '<div class="pickrow"><button class="btn sm ghost" data-act="pick"' +
        (t ? ' disabled' : '') +
        '>' +
        tt('帮我选一个') +
        '</button></div>';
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
/* ---------- 帮我选一个：不知道先做哪个时，从还没做完的日常任务里随机挑一件 ---------- */
function pickList() {
  return S.tasks.filter(x => ['daily', 'weekly', 'extra'].includes(x.group) && L.isActive(S, x) && !L.isEnded(S, x) && !L.taskDone(S, x));
}
function pickTask(not) {
  let list = pickList();
  if (list.length > 1 && not) list = list.filter(x => x.id !== not); // 「换一个」不会又挑到同一件
  if (!list.length) {
    toast(tt('今天的日常任务都做完了。'));
    return;
  }
  const t = list[Math.floor(Math.random() * list.length)];
  modal = { type: 'pick', id: t.id };
  renderLayer();
  // 像抽奖一样先转几下再停（少一点动画时直接停）
  const el = $('#pickName');
  if (!el || calmOn() || list.length < 2) return;
  el.classList.add('spin');
  let i = 0;
  const tick = () => {
    if (!modal || modal.type !== 'pick' || !el.isConnected) return;
    if (i < 9) {
      el.textContent = list[i % list.length].name;
      i++;
      setTimeout(tick, 60 + i * 12);
    } else {
      el.textContent = t.name;
      el.classList.remove('spin');
    }
  };
  tick();
}
function pickHtml(m) {
  const t = S.tasks.find(x => x.id === m.id);
  if (!t) return '';
  return String(
    html`<h3>${tt('就做这个吧')}</h3>
      <p class="pickname" id="pickName">${t.name}</p>
      ${t.manual ? raw(html`<p class="small muted" style="margin:0">${tt('这件不用计时，做完回来记一下就好。')}</p>`) : ''}
      <div class="row">
        ${
          t.manual
            ? raw(html`<button class="btn primary" data-act="m-close">${tt('好')}</button>`)
            : raw(html`<button class="btn primary" data-act="pick-start">${tt('开始计时')}</button>`)
        }${pickList().length > 1 ? raw(html`<button class="btn ghost" data-act="pick-again">${tt('换一个')}</button>`) : ''}
      </div>`
  );
}
/* ---------- 生效时间：每次修改都问一下（默认立即），以后的日子先排队 ---------- */
const mdLabel = k => Number(k.slice(5, 7)) + '/' + Number(k.slice(8, 10));
// edit 为真表示是在修改已有的东西：只改了名字时会把这一块藏起来，直接生效（见 whenAuto）
function whenHtml(sel, date, pre, edit) {
  pre = pre || '';
  const now = Date.now(),
    mon = L.nextWeekKey(now),
    tmr = L.nextDayKey(now),
    r = v => ((sel || 'now') === v ? ' checked' : ''),
    nm = pre + 'when';
  return (
    (edit ? '<p class="small muted whennote" hidden style="margin:0">' + tt('只改了名字，保存后马上生效。') + '</p>' : '') +
    '<fieldset class="when"' +
    (edit ? ' data-edit="1"' : '') +
    '><legend>' +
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
  const box = !pre && $('#layer fieldset.when[data-edit]');
  if (box && box.hidden) return { at: null }; // 只改了名字
  const w = whenRaw(pre);
  if (w.sel === 'now') return { at: null };
  if (w.sel === 'mon') return { at: L.nextWeekKey(Date.now()) };
  if (!w.date || w.date <= L.dayKey(Date.now())) {
    if (errEl) errEl.textContent = tt('请选一个明天或以后的日期。');
    return null;
  }
  return { at: w.date };
}
// 只改名字不问生效时间：窗口第一次画出来时记下表单里每一项的值，之后只要变的全是名字，就藏起「什么时候生效」
// 名字类的输入框：任务名、长期任务名、特别任务的组名和每一项的名字。别的（奖励、日期、计时方式、步骤……）有变化就照常问
const NAME_FIELD = /^(t-name|pg-name|sp-name|sp-n\d+)$/;
function formSnap() {
  const o = {};
  document.querySelectorAll('#layer input, #layer select, #layer textarea').forEach(el => {
    if (!el.id || /when-date$/.test(el.id)) return;
    o[el.id] = el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value;
  });
  return o;
}
function nameOnlyChange() {
  const a = modal && modal.whenSnap;
  if (!a) return false;
  const b = formSnap(),
    keys = new Set([...Object.keys(a), ...Object.keys(b)]),
    diff = [...keys].filter(k => a[k] !== b[k]);
  return diff.length > 0 && diff.every(k => NAME_FIELD.test(k));
}
function whenAuto() {
  const box = $('#layer fieldset.when[data-edit]');
  if (!box || !modal) return;
  if (!modal.whenSnap) modal.whenSnap = formSnap();
  const only = nameOnlyChange(),
    note = $('#layer .whennote');
  box.hidden = only;
  if (note) note.hidden = !only;
}
document.addEventListener('input', () => whenAuto());
document.addEventListener('input', e => {
  if (e.target.id !== 'ex-amt') return;
  const v = Math.round(Number(e.target.value)),
    r = L.moneyCfg(S).rate,
    p = $('#ex-prev');
  if (p) p.textContent = v > 0 && r > 0 ? tt('要用掉 ') + Math.ceil((v * 60) / r) + tt(' 分钟游戏时间') : '';
});
document.addEventListener('change', () => whenAuto());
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
  if (q.type === 'settings')
    return d.patch && d.patch.credit
      ? tt('修改借着玩与信用的规则')
      : d.patch && d.patch.attendReward
        ? tt(d.patch.attendReward.on ? '修改出勤奖励' : '关掉出勤奖励')
        : d.patch && d.patch.penalty
          ? tt(d.patch.penalty.on ? '修改惩罚规则' : '关掉惩罚')
          : tt('修改奖励数值和奖池');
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
// 只有零花钱时，奖励分钟按 L.NO_GAME_YEN_PER_MIN 显示成日元（发的时候也是这样换算）
const rewardText = (min, tix, yenN) => {
  if (min && S && L.moneyCfg(S).noGame) {
    yenN = (yenN || 0) + min * L.NO_GAME_YEN_PER_MIN;
    min = 0;
  }
  return [min ? '+' + min + tt(' 分钟') : '', tix ? '+' + tix + tt(' 张券') : '', yenN ? '+' + yen(yenN) : ''].filter(Boolean).join(' ');
};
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
