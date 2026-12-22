/* 抽卡银行 · modals.js：弹出窗口、导入任务、模板
   app 的各个文件按 index.html 里的顺序加载，共用同一个全局作用域（见 AGENTS.md「代码结构」）。 */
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
  else if (m.type === 'almost') b = almostHtml(m);
  else if (m.type === 'done') b = doneHtml(m);
  else if (m.type === 'pick') b = pickHtml(m);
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
  else if (m.type === 'borrow') {
    const mc = L.moneyCfg(S),
      room = Math.max(0, mc.loan - (S.debt || 0));
    b =
      tt('<h3>借零花钱</h3><p class="muted small" style="margin:0">没有利息，也不扣券和游戏时间。之后抽到的、任务给的、换到的钱，会先拿来还。现在借了 ') +
      yen(S.debt || 0) +
      tt('，最多还能借 ') +
      yen(room) +
      tt(
        '。</p><label class="field">想借多少日元<input type="number" inputmode="numeric" min="1" id="bo-amt"></label><p class="small" id="merr" style="margin:0;color:var(--warn)"></p><div class="row"><button class="btn primary" data-act="m-borrow">确认借钱</button><button class="btn ghost" data-act="m-close">取消</button></div>'
      );
  } else if (m.type === 'exchange') {
    const mc = L.moneyCfg(S),
      room = L.moneyRoom(S);
    b =
      tt('<h3>游戏时间换成零花钱</h3><p class="muted small" style="margin:0">现在有游戏时间 ') +
      Math.floor(Math.max(0, S.bank) / 60) +
      tt(' 小时 ') +
      (Math.max(0, S.bank) % 60) +
      tt(' 分钟。1 小时换 ') +
      yen(mc.rate) +
      tt('。') +
      (room === Infinity ? '' : tt('这个月还能换 ') + yen(room) + tt('。')) +
      tt(
        '</p><label class="field">想换多少日元<input type="number" inputmode="numeric" min="1" id="ex-amt"></label><p class="small muted" id="ex-prev" style="margin:0"></p><p class="small" id="merr" style="margin:0;color:var(--warn)"></p><div class="row"><button class="btn primary" data-act="m-exchange">确认兑换</button><button class="btn ghost" data-act="m-close">取消</button></div>'
      );
  } else if (m.type === 'spend')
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
  else if (m.type === 'att') b = attModalHtml(m);
  else if (m.type === 'count') b = countHtml(m);
  else if (m.type === 'task') {
    const x = m.task,
      isNew = !m.id,
      g = L.GROUPS.find(q => q.id === x.group),
      per = g.period,
      how = taskHow(x, per);
    const note = '';
    b =
      '<h3>' +
      (isNew ? tt('添加任务到「') + tt(g.name) + tt('」') : tt('修改任务')) +
      '</h3>' +
      tt('<label class="field">名称<input type="text" id="t-name" maxlength="40" value="') +
      esc(x.name) +
      '"></label>' +
      (per !== 'once' ? howSelHtml(how) : '') +
      (how === 'time'
        ? tt('<label class="field">计时方式<select id="t-mode"><option value="up"') +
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
          '"></label></div>'
        : '');
    if (per !== 'once')
      b +=
        (how === 'count'
          ? String(html`<div class="grid2"><label class="field">${tt('每次完成要多少')}<input type="number" inputmode="numeric" min="1" id="t-goal" value="${x.goal || 20}"></label>
              <label class="field">${tt('单位')}<input type="text" id="t-unit" maxlength="4" placeholder="${tt('个、页、道')}" value="${x.unit || ''}"></label></div>`)
          : '') +
        '<div class="grid2">' +
        (how === 'time'
          ? tt('<label class="field">累计多少分钟算完成一次<input type="number" inputmode="numeric" min="1" id="t-th" value="') +
            x.threshold +
            '"></label>'
          : '') +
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
    b += whenHtml(null, null, '', !isNew);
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
// 计数任务：记一下这次做了多少
function countHtml(m) {
  const x = S.tasks.find(q => q.id === m.id);
  if (!x) return '';
  const cap = Math.max(1, x.target) * x.goal,
    left = Math.max(0, cap - L.countUnits(S, x)),
    quick = [...new Set([1, 5, 10, left].filter(n => n > 0 && n <= left))].sort((a, b) => a - b);
  return String(html`<h3>${x.name}</h3>
    <p class="small muted" style="margin:0">${tt('已经记了 ') + L.countUnits(S, x) + ' / ' + cap + ' ' + (x.unit || '')}</p>
    <label class="field">${tt('这次做了多少')}<input type="number" inputmode="numeric" min="1" id="cnt-n" value="${Math.min(left, x.goal) || 1}"></label>
    <div class="row" style="flex-wrap:wrap;gap:6px">${quick.map(n => html`<button class="btn sm" data-act="cnt-quick" data-n="${n}">${n === left ? tt('剩下的 ') + n : n}${x.unit || ''}</button>`)}</div>
    <p class="small" id="merr" style="margin:0;color:var(--warn)"></p>
    <div class="row"><button class="btn primary" data-act="cnt-save">${tt('记上')}</button><button class="btn ghost" data-act="m-close">${tt('取消')}</button></div>`);
}
// 任务怎么记：计时（默认）、打勾（manual）、计数（manual + goal 个）
const taskHow = (x, per) => (per === 'once' || !x.manual ? 'time' : x.goal > 0 ? 'count' : 'check');
const howSelHtml = how =>
  String(
    html`<label class="field">${tt('怎么记')}<select id="t-how">${[
      ['time', '计时（按时间算）'],
      ['check', '打勾（上课这类没法计时的事）'],
      ['count', '计数（背 20 个单词、做 3 道题）'],
    ].map(([k, l]) => html`<option value="${k}"${raw(how === k ? ' selected' : '')}>${tt(l)}</option>`)}</select></label>`
  );
const IMPORT_PROMPT =
  '以后我发任务给你，你就整理成「抽卡银行」能导入的格式。只输出整理好的几行，放在一个代码块里，不要加别的说明。\n' +
  '每行一个任务：分组｜名称｜选项……，字段之间用「｜」隔开，选项可以没有。\n' +
  '分组只能写：每日、每周、非必要、特别、长期。其中「特别」是一次性的事，做完拿奖励；「长期」是要分很多次慢慢推进的大事（读一本书、刷完一套题、整理一堆资料）。\n' +
  '特别任务最常用的写法：特别｜名称｜券数｜日期\n' +
  '券数你按事情大小估：5 到 15 分钟的小事 1 张，30 到 60 分钟 2 张，1 到 2 小时 3 张，更大的 4 到 6 张。写成「2券」。\n' +
  '日期写成「日期今天」「日期明天」「日期后天」，或者「日期12-05」。没有日期就不写。\n' +
  '长期任务的写法：长期｜名称｜共300页｜每30页1券｜截止12-31。只有「共多少」必须写（单位随便：页、章、题、个）；每几个算一格、每格几张券你按总量和难度估，大约分成 6 到 15 格，每格 1 到 2 张券；有死线才写「截止」。不要给长期任务写难度或步骤。\n' +
  '如果长期任务是一节节的课、一章章的内容，而且我给了每一节的标题，就用「分项」写法，不用写「共」：长期｜补课：宏观经济学｜分项第1节课：ガイダンス；第2节课：マクロ経済学とは；第3节课：国民所得の概念｜每格2券｜全部完成奖5券。每一项写成「名称：子标题」，项和项之间用「；」隔开，名称最多 30 个字，子标题最多 40 个字，最多 60 项。\n' +
  '每日、每周、非必要任务，需要时才加选项：倒计时25、番茄钟、打勾（没法计时的事，比如上课）、计数20个（按数量算，比如背 20 个单词、做 3 道题写成计数3道）、每周3次、满10分钟。每日、每周各最多 6 个。\n' +
  '特别任务也可以不写券数，改写难度：难度小（1券）、难度中（2券）、难度大（3券）、难度BOSS（5券）。一件事可以拆成几步，写成「步骤查资料、写初稿、改稿」（用「、」隔开，全部勾完才算完成）。\n' +
  '【限时】是当天要赶在几点前做完的事，会显示倒计时，准时完成多拿 1 张券：限时｜名称｜截止16:00｜难度中。必须写截止时间；日期不写就是今天。\n' +
  '更少用的（需要才写）：特别任务可以加「条件xxx」「每天」；几件特别任务放一组，写同一个「组名xxx」，并可以加「全部完成奖2券」。\n' +
  '如果我说的事比较大、而且我可能会拖着不开始（比如写报告、整理房间、复习一门课），除了完整的一项，再给一个「5 分钟版」，只要我肯开始就能拿奖励：同一个「组名」下写两行，例如：\n特别｜写报告（只做 5 分钟）｜1券｜组名写报告\n特别｜写报告（完整做完）｜3券｜组名写报告\n5 分钟版固定 1 张券，完整版按事情大小估。小事（15 分钟以内）不用拆。\n' +
  '我没说清楚的地方，用最常见的默认值，不要问我。\n' +
  '时间安排不用写，这个 App 不管几点做，只管做完了没有。\n' +
  '例子：\n特别｜交报告｜3券｜日期明天\n特别｜复习笔记｜2券｜日期12-05\n长期｜看完统计学教材｜共300页｜每30页1券｜截止12-31\n每日｜背单词｜计数20个\n每日｜晨读｜倒计时25\n每周｜网课｜打勾｜每周3次\n';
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
        ? t.goal > 0
          ? tt('计数 ') + t.goal + esc(t.unit || '')
          : tt('手动勾选')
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
              '<div>' + tt('第 ') + e.n + tt(' 行：') + esc(e.text) + '<br><span class="muted">' + tt(e.why) + esc(e.bit) + '</span></div>'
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
    '<textarea id="imp-text" rows="8" placeholder="每日｜背单词｜倒计时25｜满20分钟&#10;每周｜网课｜打勾｜每周3次&#10;非必要｜整理书桌｜正计时" style="width:100%;resize:vertical">' +
    esc(m.text || '') +
    '</textarea></label>' +
    tt(
      '<details open><summary class="small">给 AI 的说明</summary><p class="small muted" style="margin:6px 0 0">第一次用：先把这段说明发给 AI。它写得像长期指令，也可以存进 AI 的自定义指令或记忆里，以后直接发任务就行。</p>'
    ) +
    '<textarea id="imp-prompt" readonly rows="7" style="width:100%;margin-top:8px">' +
    esc(importPrompt()) +
    tt('</textarea><div class="row" style="margin-top:6px"><button class="btn sm" data-act="imp-copy">复制说明</button></div></details>') +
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
  if (v('t-how') !== null) {
    t.manual = v('t-how') !== 'time';
    if (v('t-how') === 'count') t.goal = t.goal > 0 ? t.goal : 20;
    else delete t.goal;
  }
  if (v('t-goal') !== null && v('t-how') === 'count') t.goal = Math.max(1, Math.round(Number(v('t-goal')) || t.goal || 20));
  if (v('t-unit') !== null && v('t-how') === 'count') t.unit = v('t-unit').trim();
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
  const how = ($('#t-how') || {}).value || 'time',
    mode = ($('#t-mode') || {}).value || m.task.mode || 'up',
    downMin = Math.max(1, Math.round(Number(($('#t-down') || {}).value) || m.task.downMin || 25));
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
    manual: how !== 'time',
    threshold: Math.max(1, Math.round(Number(($('#t-th') || {}).value) || m.task.threshold || 10)),
    target: Math.max(1, Math.round(Number(($('#t-tg') || {}).value) || 1)),
    goal: how === 'count' ? Math.max(1, Math.min(9999, Math.round(Number($('#t-goal').value) || 20))) : 0,
    unit: how === 'count' ? $('#t-unit').value.trim().slice(0, 4) || '个' : '', // 单位是数据，不翻译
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
