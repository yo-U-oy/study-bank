/* 抽卡银行 · settings.js：设置页
   app 的各个文件按 index.html 里的顺序加载，共用同一个全局作用域（见 AGENTS.md「代码结构」）。 */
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
// 和游戏时间有关的数值：只有零花钱（不玩游戏）时不显示
const GAME_FIELDS = ['segReward', 'bankCapMin', 'dailyAllMin', 'weeklyAllMin', 'roundTo'];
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
          const f = FIELDS.find(x => x[0] === k),
            hide = cur.noGame && GAME_FIELDS.includes(k); // 只有零花钱时，和游戏时间有关的项不显示（照样保存原来的值）
          return (
            '<label class="setrow"' +
            (hide ? ' hidden' : '') +
            '><span>' +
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
// 本地空间：平时只写一行小字；快满了才用提醒色
function storeHtml() {
  const n = storeUsed(),
    full = n >= STORE_WARN;
  return String(html`<p class="small${full ? '' : ' muted'}" style="margin:0${raw(full ? ';color:var(--brass-hi)' : '')}">
    ${tt('这台设备上的数据：') + fmtSize(n) + tt('（浏览器一般允许约 5 MB）')}${full ? tt('。快满了，请导出一份备份，再告诉 AI 帮你把旧流水另存起来。') : ''}</p>`);
}
// 累积大奖的设置（属于奖池规则，跟着「保存设置」和「什么时候生效」走）
function jackpotSetHtml(cur) {
  const j = cur.jackpot || { on: false, step: L.JACKPOT_DEFAULT.step, maxX: L.JACKPOT_DEFAULT.maxX };
  return String(html`<label class="check"><input type="checkbox" id="set-jp-on"${raw(j.on ? ' checked' : '')}>${tt('累积大奖：每抽一次没中')} ${rName('S')}${tt('，它就涨一点；抽中后回到原来的数量')}</label>
    <div class="grid2"><label class="field">${tt('每抽涨多少分钟（日元档 ×10 日元）')}<input type="number" inputmode="numeric" min="0" max="60" id="set-jp-step" value="${j.step}"></label>
    <label class="field">${tt('最多涨到原来的几倍')}<input type="number" inputmode="decimal" min="1" max="5" step="0.5" id="set-jp-max" value="${j.maxX}"></label></div>`);
}
// 奖励方式三选一。换了方式，保存时奖池换成那种方式的推荐奖池（照常问什么时候生效）
function modeHtml(cur) {
  const now = L.rewardMode(cur),
    opts = [
      ['time', '只有游戏时间', '抽到的都是游戏时间。'],
      ['mix', '游戏时间 + 零花钱', '大部分是游戏时间，传说是日元，约 30 抽一次。'],
      ['money', '只有零花钱（不玩游戏）', '抽到的全是日元，界面上不出现游戏时间。'],
    ];
  return String(html`<fieldset class="modepick"><legend>${tt('奖励方式')}</legend>
    ${opts.map(
      ([k, l, d]) => html`<label class="check"><input type="radio" name="set-mode" value="${k}"${raw(now === k ? ' checked' : '')}>
        <span>${tt(l)}<br><span class="small muted">${tt(d)}</span></span></label>`
    )}
    <p class="small muted" style="margin:0">${tt('换了方式，点「保存设置」后奖池会换成那种方式的推荐数值，之后还能再改。')}</p></fieldset>`);
}
// 「关于」里：最近记下的错误（没有就不显示）。可以复制下来发给 AI 查原因
const recentErrors = () => {
  try {
    return JSON.parse(localStorage.getItem('bank-errors') || '[]');
  } catch (e) {
    return [];
  }
};
function errorsHtml() {
  const list = recentErrors();
  if (!list.length) return '';
  return String(html`<p class="small muted" style="margin:0">${tt('最近出过 ') + list.length + tt(' 次问题。想查原因的话，可以复制下面的信息发给 AI。')}</p>
    <div class="row"><button class="btn sm" data-act="err-copy">${tt('复制错误信息')}</button><button class="btn sm ghost" data-act="err-clear">${tt('清除')}</button></div>`);
}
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
    termsHtml() +
    '</section>';
  const mc = L.moneyCfg(S),
    mrow = mc.on ? ' y' : '';
  h +=
    tt('<section class="sec"><h2>奖池</h2>') +
    modeHtml(cur) +
    (mc.on
      ? '<label class="setrow"><span>' +
        tt('每月最多发（日元，0 为不限）') +
        '</span><input type="number" inputmode="numeric" min="0" id="set-moneyCap" value="' +
        mc.cap +
        '"></label><p class="small muted" style="margin:0">' +
        tt('这个月已经发出 ') +
        yen(L.moneyPaid(S)) +
        (mc.noGame
          ? tt('。到了上限就先不能抽，抽奖券会一直留着，下个月再抽。')
          : tt('（抽到的和换到的都算）。到了上限就只会抽到游戏时间的奖，也不能再兑换。')) +
        '</p>' +
        (mc.noGame
          ? ''
          : '<label class="setrow"><span>' +
            tt('兑换：1 小时游戏时间换多少日元（0 为关闭）') +
            '</span><input type="number" inputmode="numeric" min="0" id="set-moneyRate" value="' +
            mc.rate +
            '"></label>') +
        '<label class="setrow"><span>' +
        tt('借钱：最多能借多少日元（0 为关闭）') +
        '</span><input type="number" inputmode="numeric" min="0" id="set-moneyLoan" value="' +
        mc.loan +
        '"></label><p class="small muted" style="margin:0">' +
        tt('借了没有利息，之后进来的钱会先还，不扣券和游戏时间。') +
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
    (mc.on
      ? String(html`<div class="row"><button class="btn sm" data-act="pool-recommend">${tt('填入推荐的零花钱奖池')}</button>
          <span class="small muted">${mc.noGame ? tt('五档都是日元；填好后还要点「保存设置」') : tt('只有传说是日元，约 30 抽一次；填好后还要点「保存设置」')}</span></div>`)
      : '') +
    jackpotSetHtml(cur) +
    whenHtml() +
    tt(
      '<p class="small" id="seterr" style="margin:0;color:var(--warn)"></p><div class="row"><button class="btn primary" data-act="save-settings">保存设置</button><button class="btn ghost" data-act="reset-settings">填回默认值</button></div></section>'
    );
  if (mc.on && !mc.noGame)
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
      '<button class="btn" data-act="export">导出备份</button><label class="btn" for="importfile" tabindex="0">导入备份</label><input type="file" id="importfile" accept=".json,application/json" hidden></div>'
    ) +
    storeHtml() +
    '</section>';
  h += langHtml() + notifyHtml();
  h += ghSettingsHtml();
  if (!L.moneyCfg(S).noGame) h += creditSectionHtml(); // 不玩游戏就没有借着玩
  h += penaltySectionHtml();
  h += attendRewardSectionHtml();
  h +=
    tt('<section class="sec"><h2>关于</h2><p style="margin:0"><b class="num" style="color:var(--brass-hi)">版本 ') +
    APP_VERSION +
    '</b> <span class="small muted">· ' +
    tt('独立版') +
    ' · ' +
    APP_DATE +
    '</span></p>' +
    errorsHtml() +
    '</section>';
  // 比较大的板块做成可以折叠（默认收起，记住打开过的）
  [
    ['奖励数值', 'values'],
    ['奖池', 'pool'],
    ['备份', 'backup'],
    ['同步到 GitHub', 'gh'],
    ['借着玩与信用', 'credit'],
    ['惩罚（可选）', 'penalty'],
    ['出勤奖励（可选）', 'attreward'],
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
// ---------- 可选的惩罚 ----------
const PN_FIELDS = [
  ['perDaily', '每日任务每少完成一项扣'],
  ['capDay', '一天最多扣'],
  ['perWeekly', '每周任务每少完成一项扣'],
  ['restPerWeek', '每周可以「今天休息」几天'],
];
function penaltyNow() {
  const p = S.settings.penalty,
    d = L.moneyCfg(S).noGame ? Object.assign({}, L.PENALTY_DEFAULT, L.PENALTY_DEFAULT_YEN) : L.PENALTY_DEFAULT;
  return Object.assign({}, d, p || {});
}
function penaltySectionHtml() {
  const p = penaltyNow(),
    yenMode = L.moneyCfg(S).noGame,
    unit = k => (k === 'restPerWeek' ? tt('天数') : yenMode ? tt('日元') : tt('分钟'));
  return String(html`<section class="sec"><h2>${tt('惩罚（可选）')}</h2>
    <p class="small muted" style="margin:0">${tt('这个 App 本来只有奖励。如果你觉得有一点压力更能开始，可以打开它：每天凌晨 4 点换日时，前一天每少完成一项每日任务就扣一点；换周时按每周任务扣。默认关着，随时可以关掉。')}</p>
    <ul class="small muted" style="margin:0;padding-left:18px">
      <li>${yenMode ? tt('现在是「只有零花钱」：扣的是零花钱，最多扣到 0。') : tt('扣的是游戏时间，可以扣成欠账，之后的奖励会先还账。')}</li>
      <li>${tt('打开的那一天不算，从第二天开始。好几天没打开 App 的话，中间那些天不会补扣。')}</li>
      <li>${tt('不想做的那天，可以在今天页点「今天休息」，那天的每日任务不扣。')}</li>
    </ul>
    <label class="check"><input type="checkbox" id="pn-on"${raw(p.on ? ' checked' : '')}>${tt('打开惩罚')}</label>
    <div class="grid2">${PN_FIELDS.map(
      ([k, l]) =>
        html`<label class="field">${tt(l)}（${unit(k)}）<input type="number" inputmode="numeric" min="0" id="pn-${k}" value="${p[k]}"></label>`
    )}</div>
    ${raw(whenHtml(null, null, 'pn'))}
    <p class="small" id="pnerr" style="margin:0;color:var(--warn)"></p>
    <div class="row"><button class="btn primary" data-act="save-penalty">${tt('保存惩罚规则')}</button></div></section>`);
}
function savePenalty() {
  const err = $('#pnerr'),
    cur = S.settings.penalty || {},
    c = { on: $('#pn-on').checked };
  PN_FIELDS.forEach(([k]) => {
    const v = $('#pn-' + k).value;
    c[k] = v === '' ? NaN : Math.round(Number(v));
  });
  if (cur.on && c.on && cur.since) c.since = cur.since; // 一直开着：起点不变；刚打开：下次换日时记起点
  const e = L.settingsError(Object.assign({}, S.settings, { penalty: c }));
  if (e) return void (err.textContent = tt(e));
  const w = readWhen(err, 'pn');
  if (!w) return;
  if (!w.at && JSON.stringify(c) === JSON.stringify(Object.assign({ on: false }, cur)))
    return void toast(tt('数值和现在一样，没有需要修改的。'));
  const u = begin(c.on ? tt('修改惩罚规则') : tt('关掉惩罚'));
  if (!w.at) {
    S.settings = Object.assign({}, S.settings, { penalty: c });
    toast(tt('设置已保存，立刻生效。'));
  } else {
    L.schedule(S, w.at, 'settings', { patch: { penalty: c } }, Date.now());
    toast(queuedNote(w.at));
  }
  S.undo = u;
  save();
  renderMain();
}
// ---------- 出勤奖励（可选，默认关闭） ----------
function attendRewardSectionHtml() {
  const c = L.attendRewardCfg(S.settings);
  return String(html`<section class="sec"><h2>${tt('出勤奖励（可选）')}</h2>
    <p class="small muted" style="margin:0">${tt('打开后，在「出勤」页当天把一节课标成出席（或迟到、早退），就发抽奖券。只加奖励，缺席不扣任何东西。')}</p>
    <ul class="small muted" style="margin:0;padding-left:18px">
      <li>${tt('每一节课只发一次；之后改回缺席也不会收回。补记以前的课、导入数据都不发。')}</li>
      <li>${tt('流水里只写「出勤奖励」，不写课程名。')}</li>
    </ul>
    <label class="check"><input type="checkbox" id="ar-on"${raw(c.on ? ' checked' : '')}>${tt('打开出勤奖励')}</label>
    <label class="field">${tt('每节课发几张券')}<input type="number" inputmode="numeric" min="1" max="20" id="ar-tix" value="${c.tix}"></label>
    ${raw(whenHtml(null, null, 'ar'))}
    <p class="small" id="arerr" style="margin:0;color:var(--warn)"></p>
    <div class="row"><button class="btn primary" data-act="save-attend-reward">${tt('保存出勤奖励')}</button></div></section>`);
}
function saveAttendReward() {
  const err = $('#arerr'),
    v = $('#ar-tix').value,
    c = { on: $('#ar-on').checked, tix: v === '' ? NaN : Math.round(Number(v)) };
  const e = L.settingsError(Object.assign({}, S.settings, { attendReward: c }));
  if (e) return void (err.textContent = tt(e));
  const w = readWhen(err, 'ar');
  if (!w) return;
  if (!w.at && JSON.stringify(c) === JSON.stringify(L.attendRewardCfg(S.settings)))
    return void toast(tt('数值和现在一样，没有需要修改的。'));
  const u = begin(c.on ? tt('修改出勤奖励') : tt('关掉出勤奖励'));
  if (!w.at) {
    S.settings = Object.assign({}, S.settings, { attendReward: c });
    toast(tt('设置已保存，立刻生效。'));
  } else {
    L.schedule(S, w.at, 'settings', { patch: { attendReward: c } }, Date.now());
    toast(queuedNote(w.at));
  }
  S.undo = u;
  save();
  renderMain();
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
    pick = document.querySelector('input[name="set-mode"]:checked'),
    mode = pick ? pick.value : L.rewardMode(cur),
    on = mode !== 'time';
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
  if ($('#set-jp-on'))
    s.jackpot = { on: $('#set-jp-on').checked, step: Math.round(Number($('#set-jp-step').value)), maxX: Number($('#set-jp-max').value) };
  if ($('#set-moneyLoan')) s.moneyLoan = $('#set-moneyLoan').value === '' ? NaN : Math.round(Number($('#set-moneyLoan').value));
  if ($('#set-moneyRate')) s.moneyRate = $('#set-moneyRate').value === '' ? NaN : Math.round(Number($('#set-moneyRate').value));
  if ($('#set-moneyCap')) s.moneyCapMonth = $('#set-moneyCap').value === '' ? NaN : Math.round(Number($('#set-moneyCap').value));
  return mode === L.rewardMode(cur) ? s : L.withRewardMode(s, mode); // 换了奖励方式：套用那种方式的推荐奖池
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
    if ((b.state.v || 1) > L.STATE_V) {
      // 更新版本的 App 导出的：这个旧版本看不懂新的数据格式，导入可能会弄坏。先更新 App
      toast(tt('这个备份来自更新版本的 App。请先更新这里的 App（完全关掉再打开），再导入。'), 9000);
      return;
    }
    confirmBox(
      tt('用备份覆盖现在的数据？'),
      tt('备份时间：') +
        esc(b.exported || tt('未知')) +
        tt('<br>备份里的余额：') +
        (b.state.settings.noGame ? yen(b.state.money || 0) : fmtMin(b.state.bank || 0)) +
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
        prepareState(Date.now());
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
