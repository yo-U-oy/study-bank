/* 抽卡银行 · special.js：长期任务、特别任务的新建 / 修改 / 完成确认
   app 的各个文件按 index.html 里的顺序加载，共用同一个全局作用域（见 AGENTS.md「代码结构」）。 */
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
    unit = g.mode === 'count' ? g.unit : tt(' 项');
  return String(
    html`<details class="progtl">
      <summary class="small">${tt('进度记录') + tt('（') + list.length + tt(' 天）')}</summary>
      ${list
        .slice(-30)
        .reverse()
        .map(
          x =>
            html`<div class="tlrow small">
              <span class="num muted">${+x.day.slice(5, 7)}/${+x.day.slice(8, 10)}</span>
              <span class="tlbar"><span style="width:${Math.max(4, Math.round((x.n / max) * 100))}%"></span></span>
              <span class="num">+${x.n}${unit}</span>
            </div>`
        )}
    </details>`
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
      PG_FORMATS.map(f => '<option value="' + f + '"' + (p.gf === f ? ' selected' : '') + '>' + tt(f).replace('#', 'N') + '</option>').join(
        ''
      ) +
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
      (yenOk && (L.moneyCfg(S).on || v === 'yen') ? '<option value="yen"' + (v === 'yen' ? ' selected' : '') + tt('>日元</option>') : '') +
      '</select>';
  if (d.kind === 'progress')
    return (
      '<h3>' +
      (m.editId ? tt('修改特别任务') : tt('新建特别任务')) +
      '</h3>' +
      kindSeg(m) +
      progFormHtml(d, typeSel) +
      whenHtml(d.when, d.whenDate, '', !!m.editId) +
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
  b += whenHtml(d.when, d.whenDate, '', !!m.editId);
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
    (rewardText(total.min, total.tix, total.yen) || '') + (hasBonus ? tt('（含全部完成奖励）') : '') + (capped ? tt('　余额已到上限') : '');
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
  const isCount = x.manual && x.goal > 0 && g.period !== 'once',
    units = isCount ? L.countUnits(S, x) : 0;
  const modeLabel =
    x.manual && g.period !== 'once'
      ? isCount
        ? tt('计数')
        : tt('手动勾选')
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
    const pct = isCount ? units / (x.goal * tgt) : x.manual ? cnt / tgt : Math.min(1, sec / (Math.max(1, x.threshold) * 60 * tgt));
    bar = '<div class="bar"><b style="width:' + Math.round(pct * 100) + '%"></b></div>';
    right = isCount
      ? (g.period === 'day' ? tt('今日 ') : tt('本周 ')) + '<strong>' + units + '/' + x.goal * tgt + '</strong> ' + esc(x.unit || '')
      : (g.period === 'day' ? tt('今日 ') : tt('本周 ')) + '<strong>' + cnt + '/' + tgt + tt('</strong> 次');
  }
  let acts = '';
  if (isCount)
    acts =
      '<button class="btn" data-act="count-open" data-id="' +
      x.id +
      '"' +
      (done ? ' disabled' : '') +
      '>' +
      (done ? tt('已完成') : tt('记数量')) +
      '</button>';
  else if (x.manual && g.period !== 'once')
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
