/* 抽卡银行 · records.js：流水、流水修正、本周回顾、统计
   app 的各个文件按 index.html 里的顺序加载，共用同一个全局作用域（见 AGENTS.md「代码结构」）。 */
/* ---------- 页面：流水 ---------- */
function openLedger() {
  const today = L.dayKey(Date.now());
  logChain = logChain
    .then(async () => {
      if (!ledgerKeys) {
        // 整份流水只读一次（以前每一天都重新读一遍整份，用了两年会慢到要等一两秒）
        const all = localLogs(),
          keys = Object.keys(all);
        keys.forEach(k => logCache[k] || cacheLog(k, all[k]));
        if (!keys.includes(today)) keys.push(today);
        ledgerKeys = keys.sort().reverse();
      }
      await loadLog(today);
      sideLoading = false;
      if (logView()) renderMain();
      else renderSide();
    })
    .catch(() => {
      sideLoading = false;
      ledgerKeys = ledgerKeys || [today];
      if (logView()) renderMain();
      else renderSide();
    });
}
function viewLedger() {
  if (!ledgerKeys) return tt('<div class="center"><p class="muted">正在读取流水</p></div>');
  const today = L.dayKey(Date.now());
  let h =
      '<button class="btn sm ghost" data-act="tab" data-tab="' +
      backTo +
      tt('" style="align-self:flex-start">&#8249; 返回</button>') +
      pageHead(tt('流水')) +
      '<div class="row spread"><span></span><span class="row" style="gap:8px"><button class="btn sm ghost" data-act="hist"' +
      (undoList().length > 1 ? '' : ' disabled') +
      tt('>更早的操作</button>') +
      '<button class="btn sm" data-act="undo"' +
      (S.undo ? '' : ' disabled') +
      tt('>撤销上一步</button></span></div>'),
    any = false;
  ledgerKeys.slice(0, 14).forEach(k => {
    const d = logCache[k];
    if (!d || (!d.entries.length && !d.sessions.length)) return;
    any = true;
    const studied = Math.floor(d.sessions.reduce((a, b) => a + (b.sec || 0), 0) / 60);
    h +=
      '<section class="sec"><div class="row spread"><h2>' +
      (k === today ? tt('今天') : k) +
      tt('</h2><span class="small muted">专注 ') +
      fmtMin(studied) +
      '</span></div><div>' +
      d.entries
        .map((e, i) => ({ e, i }))
        .reverse()
        .map(
          ({ e, i }) =>
            '<div class="entry' +
            (e.undone ? ' undone' : '') +
            '"><span class="time">' +
            fmtTime(e.t) +
            '</span><span class="grow">' +
            esc(e.label) +
            (e.note ? '<span class="enote">' + esc(e.note) + '</span>' : '') +
            (!e.fix && fixedSum(e).n ? '<span class="enote">' + tt('已修正') + '</span>' : '') +
            '</span><span class="amt">' +
            amount(e) +
            '</span><button class="notebtn" data-act="note-edit" data-k="' +
            k +
            '" data-i="' +
            i +
            '" aria-label="' +
            tt('改备注或数量') +
            '">' +
            tt('改') +
            '</button></div>'
        )
        .join('') +
      '</div></section>';
  });
  if (!any) h += tt('<p class="muted">还没有记录。完成第一次专注后，每一笔收入和支出都会出现在这里。</p>');
  return h + tt('<p class="small muted">这里显示最近 14 天。更早的记录仍然保存着，导出备份时会一起带上。</p>');
}
// 流水修正：一笔流水的「编号」用 时间:操作编号 表示；修正记录的 fix 字段指向它
const entryKey = e => e.t + ':' + (e.a || 0);
function fixedSum(e) {
  const key = entryKey(e),
    r = { min: 0, tix: 0, yen: 0, n: 0 };
  Object.keys(logCache).forEach(k =>
    ((logCache[k] && logCache[k].entries) || []).forEach(x => {
      if (x.fix === key && !x.undone) {
        r.min += x.min || 0;
        r.tix += x.tix || 0;
        r.yen += x.yen || 0;
        r.n++;
      }
    })
  );
  return r;
}
// 抽奖（不能靠修正重抽）、修正记录本身、已撤销的不能修正
const canFix = e => !e.undone && !e.fix && !/^抽奖 /.test(e.label);
function fixFormHtml(m) {
  const f = (id, label, v) =>
    html`<label class="field" style="flex:1;min-width:90px"
      >${label}<input type="number" inputmode="numeric" step="1" id="${id}" value="${v}"
    /></label>`;
  return String(
    html`<details class="fixbox" ${raw(m.openFix ? ' open' : '')}>
      <summary class="small">${tt('数量记错了？修正')}</summary>
      <p class="small muted" style="margin:6px 0 0">
        ${tt('填上正确的数量（负数是扣掉）。原来那一笔不变，会另记一笔「修正」，余额按差值改。可以撤销。')}
      </p>
      <div class="row" style="flex-wrap:wrap">
        ${f('fix-min', tt('游戏时间（分钟）'), m.cur.min)}${f('fix-tix', tt('抽奖券'), m.cur.tix)}${
          m.hasYen && f('fix-yen', tt('日元'), m.cur.yen)
        }
      </div>
      <p class="small" id="fixerr" style="margin:0;color:var(--warn)"></p>
      <div class="row"><button class="btn" data-act="m-fix">${tt('保存修正')}</button></div>
    </details>`
  );
}
/* ---------- 页面：统计 ---------- */
const SERIES = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#0ca30c', '#9085e9', '#e66767'],
  OTHER = '#6b7084';
const HEAT = ['#104281', '#1c5cab', '#3987e5', '#86b6ef'];
const kms = k => Date.parse(k + 'T00:00:00Z'),
  kadd = (k, n) => new Date(kms(k) + n * 86400000).toISOString().slice(0, 10);
/* ---------- 本周回顾：只写做到了什么，不和计划比，不写「少了」 ---------- */
// 周日、周一在今天页上放一张小卡片；看过这一周的就不再显示（bank-review-seen 记周一的日期，只存本机）
function reviewWeek(now) {
  const dow = (new Date(kms(L.dayKey(now))).getUTCDay() + 6) % 7; // 0 = 周一
  return dow === 6 ? L.weekKey(now) : dow === 0 ? kadd(L.weekKey(now), -7) : null;
}
// 这一周有没有可以回顾的东西（专注过、或者拿到过券），没有就不放卡片。每周只算一次
const weekData = {};
function weekHasData(wk) {
  if (!(wk in weekData)) {
    const logs = localLogs();
    let any = false;
    for (let i = 0; i < 7 && !any; i++) {
      const d = logs[kadd(wk, i)];
      any = !!d && ((d.sessions || []).length > 0 || (d.entries || []).some(e => e.tix > 0 || /^抽奖 /.test(e.label)));
    }
    weekData[wk] = any;
  }
  return weekData[wk];
}
function reviewCardHtml(now) {
  const wk = reviewWeek(now);
  let seen = '';
  try {
    seen = localStorage.getItem('bank-review-seen') || '';
  } catch (e) {}
  if (!wk || seen === wk || !weekHasData(wk)) return '';
  return String(
    html`<section class="sec reviewcard">
      <div class="row spread">
        <span>${tt('这一周的回顾准备好了。')}</span>
        <button class="btn sm" data-act="review" data-off="${wk === L.weekKey(now) ? 0 : -1}">${tt('看看')}</button>
      </div>
    </section>`
  );
}
function weekStats(wk) {
  const r = { sec: 0, n: 0, days: 0, tix: 0, min: 0, yen: 0, draws: 0, best: null, specials: 0, top: null, play: 0 };
  const by = {},
    order = ['S', 'A', 'B', 'C', 'D'];
  for (let i = 0; i < 7; i++) {
    const d = logCache[kadd(wk, i)];
    if (!d) continue;
    let daySec = 0;
    d.sessions.forEach(x => {
      r.sec += x.sec || 0;
      r.n++;
      daySec += x.sec || 0;
      const name = nm(x.name || '自由计时');
      by[name] = (by[name] || 0) + (x.sec || 0);
    });
    if (daySec >= 60) r.days++;
    d.entries.forEach(e => {
      if (e.tix > 0) r.tix += e.tix;
      if (e.min > 0) r.min += e.min;
      if (e.yen > 0) r.yen += e.yen;
      if (/^玩游戏 /.test(e.label)) r.play += -e.min || 0;
      if (/^特别任务：/.test(e.label)) r.specials++;
      const m = /^抽奖 .*（([SABCD]) 赏）/.exec(e.label);
      if (m) {
        r.draws++;
        if (!r.best || order.indexOf(m[1]) < order.indexOf(r.best)) r.best = m[1];
      }
    });
  }
  Object.keys(by).forEach(k => {
    if (!r.top || by[k] > by[r.top]) r.top = k;
  });
  return r;
}
function reviewHtml(off) {
  if (!ledgerKeys)
    return String(
      html`<h3>${tt('本周回顾')}</h3>
        <p class="muted">${tt('正在读取')}</p>`
    );
  const wk = kadd(L.weekKey(Date.now()), off * 7),
    r = weekStats(wk),
    prev = weekStats(kadd(wk, -7)),
    md = k => +k.slice(5, 7) + '/' + +k.slice(8, 10),
    line = (label, value) => html`<div class="row spread"><span class="muted">${label}</span><b>${value}</b></div>`,
    got = [r.tix ? r.tix + tt(' 张券') : '', r.min ? fmtMin(r.min) : '', r.yen ? yen(r.yen) : ''].filter(Boolean).join(tt('、')),
    more = Math.floor((r.sec - prev.sec) / 60),
    empty = !r.n && !r.tix && !r.draws;
  return String(
    html`<h3>${off === 0 ? tt('本周回顾') : tt('回顾')} <span class="small muted num">${md(wk)} – ${md(kadd(wk, 6))}</span></h3>
      ${
        empty
          ? html`<p class="muted" style="margin:0">${tt('这一周还没有记录。')}</p>`
          : html`<div class="review">
              ${
                !!r.n && [
                  line(tt('专注'), fmtMin(Math.floor(r.sec / 60))),
                  line(tt('专注的次数 / 天数'), r.n + ' / ' + r.days),
                  r.top && line(tt('专注最多的'), r.top),
                ]
              }
              ${!!r.specials && line(tt('完成的特别任务'), r.specials)} ${got && line(tt('拿到'), got)}
              ${!!r.draws && line(tt('抽奖'), r.draws + tt(' 次') + (r.best ? tt('，最好的是') + rName(r.best) : ''))}
              ${!!r.play && line(tt('玩了'), fmtMin(r.play))}
            </div>
            ${
              !!prev.n &&
              more > 0 &&
              html`<p class="small" style="margin:0;color:var(--brass-hi)">${tt('比上一周多专注了 ') + fmtMin(more) + tt('。')}</p>`
            }
            <p class="small muted" style="margin:0">${tt('这一周辛苦了。')}</p>`
      }
      <div class="row">
        <button class="btn sm ghost" data-act="review" data-off="${off - 1}">${tt('上一周')}</button>
        ${off < 0 && html`<button class="btn sm ghost" data-act="review" data-off="${off + 1}">${tt('下一周')}</button>`}
        <span class="grow"></span><button class="btn" data-act="m-close">${tt('关闭')}</button>
      </div>`
  );
}
function allSessions() {
  const out = [];
  (ledgerKeys || []).forEach(k => {
    const d = logCache[k];
    if (d) d.sessions.forEach(x => out.push({ day: k, name: nm(x.name || '自由计时'), start: x.start || kms(k), sec: x.sec || 0 }));
  });
  return out;
}
// 颜色跟着任务走：按第一次出现的先后固定分配，第 9 个起归入「其他」
function colorMap(all) {
  const first = {};
  all.forEach(x => {
    if (!(x.name in first) || x.start < first[x.name]) first[x.name] = x.start;
  });
  const m = {};
  Object.keys(first)
    .sort((a, b) => first[a] - first[b])
    .forEach((n, i) => {
      m[n] = i < SERIES.length ? SERIES[i] : null;
    });
  return m;
}
function statRange(T) {
  if (stat.mode === 'day') {
    const k = kadd(T, stat.off);
    return { start: k, end: k, label: k };
  }
  if (stat.mode === 'week') {
    const mon = kadd(T, -((new Date(kms(T)).getUTCDay() + 6) % 7)),
      st = kadd(mon, 7 * stat.off);
    return { start: st, end: kadd(st, 6), label: st + ' ~ ' + kadd(st, 6) };
  }
  return monthRange(T, stat.off);
}
function monthRange(T, off) {
  const d = new Date(kms(T));
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + off);
  const st = d.toISOString().slice(0, 10);
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return { start: st, end: d.toISOString().slice(0, 10), label: st.slice(0, 7) };
}
/* ---------- 每天的变化：只画图，不分析、不提醒 ---------- */
// 某一天的数值：游戏分钟 / 专注分钟 / 完成的任务数（特别任务、临时任务，加上计时达标的每日任务）
function dayMetric(k, metric) {
  const d = logCache[k];
  if (!d) return 0;
  if (metric === 'play')
    return d.entries.reduce((a, e) => a + ((/^玩游戏 /.test(e.label) || e.label === '手动扣除游戏时间') && e.min < 0 ? -e.min : 0), 0);
  if (metric === 'study') return Math.round(d.sessions.reduce((a, x) => a + (x.sec || 0), 0) / 60);
  let n = d.entries.filter(e => /^特别任务：|^临时任务完成：/.test(e.label)).length;
  const per = {};
  d.sessions.forEach(x => {
    if (x.taskId) per[x.taskId] = (per[x.taskId] || 0) + (x.sec || 0);
  });
  S.tasks.forEach(t => {
    if (t.group === 'daily' && !t.manual && per[t.id] >= t.threshold * 60) n++;
  });
  return n;
}
const trendFmt = (v, metric) => (metric === 'done' ? tt('# 个').replace('#', v) : fmtMin(Math.round(v)));
function trendHtml(T) {
  const n = stat.td,
    metric = stat.tm,
    first = (ledgerKeys || []).reduce((a, k) => (k < a ? k : a), T);
  const days = [];
  for (let i = n - 1; i >= 0; i--) {
    const k = kadd(T, -i);
    days.push({ k, v: k < first ? null : dayMetric(k, metric) });
  }
  // 平均值只算已经过完的、有记录以来的日子（今天还没过完，不算进去）
  const base = days.filter(x => x.v !== null && x.k < T).map(x => x.v),
    mean = base.length ? base.reduce((a, b) => a + b, 0) / base.length : 0;
  const sd = base.length ? Math.sqrt(base.reduce((a, b) => a + (b - mean) * (b - mean), 0) / base.length) : 0,
    enough = base.length >= 7;
  // "明显多"：比平均值高出两个标准差以上，而且至少是平均值的 1.5 倍
  const high = x => enough && x.v !== null && x.v > 0 && x.v >= mean + 2 * sd && x.v >= mean * 1.5;
  const W = 336,
    H = 132,
    top = 14,
    bottom = 104,
    step = W / n,
    bw = Math.max(2, Math.min(14, step * 0.7));
  const maxV = Math.max(1, mean * 1.3, ...days.map(x => x.v || 0)),
    y = v => bottom - (v / maxV) * (bottom - top);
  let bars = '';
  days.forEach((x, i) => {
    if (x.v === null) return;
    const hgt = x.v ? Math.max(2, bottom - y(x.v)) : 0,
      bx = i * step + (step - bw) / 2;
    const tip =
      mdLabel(x.k) + tt('：') + trendFmt(x.v, metric) + (base.length ? tt('（平时约 #）').replace('#', trendFmt(mean, metric)) : '');
    bars +=
      '<rect class="tb' +
      (high(x) ? ' hi' : '') +
      (x.k === T ? ' today' : '') +
      '" x="' +
      bx.toFixed(1) +
      '" y="' +
      (bottom - hgt).toFixed(1) +
      '" width="' +
      bw.toFixed(1) +
      '" height="' +
      Math.max(hgt, 0).toFixed(1) +
      '" rx="1.5"><title>' +
      esc(tip) +
      '</title></rect>' +
      '<rect x="' +
      (i * step).toFixed(1) +
      '" y="0" width="' +
      step.toFixed(1) +
      '" height="' +
      bottom +
      '" fill="transparent" data-act="trend-tip" data-tip="' +
      esc(tip) +
      '"/>';
  });
  const lbl = [0, Math.floor((n - 1) / 2), n - 1]
    .map(
      i =>
        '<text x="' +
        (i * step + step / 2).toFixed(1) +
        '" y="' +
        (bottom + 16) +
        '" text-anchor="' +
        (i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle') +
        '">' +
        (days[i].k === T ? tt('今天') : mdLabel(days[i].k)) +
        '</text>'
    )
    .join('');
  const avg = base.length
    ? '<line class="tavg" x1="0" x2="' + W + '" y1="' + y(mean).toFixed(1) + '" y2="' + y(mean).toFixed(1) + '"/>'
    : '';
  const his = days.filter(high);
  let h =
    '<section class="sec"><h2>' +
    tt('每天的变化') +
    '</h2>' +
    '<div class="segctl trendm">' +
    [
      ['play', '游戏时间'],
      ['study', '专注时间'],
      ['done', '完成的任务'],
    ]
      .map(([k, l]) => '<button data-act="trend-m" data-m="' + k + '" aria-pressed="' + (metric === k) + '">' + tt(l) + '</button>')
      .join('') +
    '</div>' +
    '<div class="segctl">' +
    [14, 30, 90]
      .map(
        d => '<button data-act="trend-d" data-d="' + d + '" aria-pressed="' + (n === d) + '">' + tt('# 天').replace('#', d) + '</button>'
      )
      .join('') +
    '</div>' +
    '<div class="trend"><svg viewBox="0 0 ' +
    W +
    ' ' +
    H +
    '" role="img" aria-label="' +
    tt('每天的变化') +
    '"><line class="tbase" x1="0" x2="' +
    W +
    '" y1="' +
    (bottom + 0.5) +
    '" y2="' +
    (bottom + 0.5) +
    '"/>' +
    bars +
    avg +
    lbl +
    '<text x="0" y="10" class="tmax">' +
    trendFmt(maxV, metric) +
    '</text></svg></div>' +
    '<p class="small muted" id="trendtip" style="margin:0">' +
    (stat.ttip || tt('点一根柱子可以看那天的数值。')) +
    '</p>' +
    '<p class="small muted" style="margin:0"><i class="sw tswavg"></i>' +
    tt('虚线：这段时间的平均值（不算今天）') +
    (base.length ? tt('，约 #').replace('#', trendFmt(mean, metric)) : '') +
    tt('。') +
    ' <i class="sw tswhi"></i>' +
    tt('颜色亮的柱子：比平时明显多的日子。') +
    '</p>';
  if (!enough) h += '<p class="small muted" style="margin:0">' + tt('有 7 天以上的记录之后，才会标出明显多的日子。') + '</p>';
  else if (his.length)
    h +=
      '<div class="small">' +
      his
        .map(
          x =>
            '<div class="lrow"><i class="sw tswhi"></i><span class="grow">' +
            mdLabel(x.k) +
            '</span><span class="num">' +
            trendFmt(x.v, metric) +
            '</span><span class="muted num">' +
            tt('平时约 #').replace('#', trendFmt(mean, metric)) +
            '</span></div>'
        )
        .join('') +
      '</div>';
  if (metric === 'done')
    h +=
      '<p class="small muted" style="margin:0">' +
      tt('完成的任务：当天完成的特别任务，加上计时达标的每日任务（按现在的任务设置估算）。') +
      '</p>';
  return h + '</section>';
}
const tile = (label, value) => '<div><span>' + label + '</span><b class="num">' + value + '</b></div>';
function viewStats() {
  if (!ledgerKeys) return tt('<div class="center"><p class="muted">正在读取计时记录</p></div>');
  const T = L.dayKey(Date.now()),
    all = allSessions(),
    cm = colorMap(all);
  const sum = list => list.reduce((a, b) => a + b.sec, 0),
    mins = sec => fmtMin(Math.floor(sec / 60));
  let h =
    '<button class="btn sm ghost" data-act="tab" data-tab="' +
    backTo +
    tt('" style="align-self:flex-start">&#8249; 返回</button>') +
    pageHead(tt('冒险记录')) +
    '<div class="row"><button class="btn sm" data-act="review" data-off="0">' +
    tt('本周回顾') +
    '</button></div>';
  if (!all.length)
    return (
      h +
      tt(
        '<section class="sec"><p style="margin:0">还没有计时记录。完成第一次计时后，这里会显示你的累计时长、各任务的时间分布和每月的日历。</p></section>'
      ) +
      drawStatsHtml()
    );
  const firstDay = all.reduce((a, b) => (b.day < a ? b.day : a), T),
    days = Math.max(1, Math.round((kms(T) - kms(firstDay)) / 86400000) + 1);
  const today = all.filter(x => x.day === T);
  h +=
    tt('<section class="sec"><h2>累计专注</h2><div class="tiles">') +
    tile(tt('次数'), all.length) +
    tile(tt('时长'), mins(sum(all))) +
    tile(tt('日均时长'), mins(sum(all) / days)) +
    '</div></section>';
  h +=
    tt('<section class="sec"><h2>今日专注</h2><div class="tiles two">') +
    tile(tt('次数'), today.length) +
    tile(tt('时长'), mins(sum(today))) +
    '</div></section>';
  h += trendHtml(T);

  // 时长分布：细分段条 + 带色块的列表
  const r = statRange(T),
    inR = all.filter(x => x.day >= r.start && x.day <= r.end),
    by = {};
  inR.forEach(x => {
    const key = cm[x.name] ? x.name : tt('其他');
    by[key] = (by[key] || 0) + x.sec;
  });
  const rows = Object.keys(by)
      .map(n => ({ n, sec: by[n], c: cm[n] || OTHER }))
      .sort((a, b) => b.sec - a.sec),
    tot = sum(inR);
  const lastDay = r.end < T ? r.end : T,
    elapsed = Math.max(1, Math.round((kms(lastDay) - kms(r.start)) / 86400000) + 1);
  h +=
    tt(
      '<section class="sec"><div class="row spread"><h2>专注时长分布</h2><div class="row" style="gap:4px"><button class="icon" data-act="stat-nav" data-d="-1" aria-label="上一段">&#8249;</button><button class="icon" data-act="stat-nav" data-d="1" aria-label="下一段"'
    ) +
    (stat.off >= 0 ? ' disabled style="opacity:.3"' : '') +
    '>&#8250;</button></div></div>' +
    '<div class="row spread"><div class="segctl">' +
    [
      ['day', tt('日')],
      ['week', tt('周')],
      ['month', tt('月')],
    ]
      .map(m => '<button data-act="stat-mode" data-m="' + m[0] + '" aria-pressed="' + (stat.mode === m[0]) + '">' + m[1] + '</button>')
      .join('') +
    '</div><span class="small muted num">' +
    r.label +
    '</span></div>';
  if (!tot) h += tt('<p class="muted" style="margin:0">这段时间没有计时记录。</p>');
  else {
    h +=
      tt('<div class="split" role="img" aria-label="各任务时长占比">') +
      rows
        .map(
          x =>
            '<i style="width:' +
            ((x.sec / tot) * 100).toFixed(2) +
            '%;background:' +
            x.c +
            '" title="' +
            esc(x.n) +
            ' ' +
            mins(x.sec) +
            '"></i>'
        )
        .join('') +
      '</div>' +
      tt('<p class="small" style="margin:0">总计 <strong>') +
      mins(tot) +
      '</strong>' +
      (stat.mode === 'day' ? '' : tt('　日均 <strong>') + mins(tot / elapsed) + '</strong>') +
      '</p><div>' +
      rows
        .map(
          x =>
            '<div class="lrow"><i class="sw" style="background:' +
            x.c +
            '"></i><span class="grow">' +
            esc(x.n) +
            '</span><span>' +
            mins(x.sec) +
            '</span><span class="muted num" style="min-width:3.6em;text-align:right">' +
            ((x.sec / tot) * 100).toFixed(1) +
            '%</span></div>'
        )
        .join('') +
      '</div>';
  }
  h += '</section>';

  // 月历热力图 + 时段分布
  const mr = monthRange(T, stat.moff),
    inM = all.filter(x => x.day >= mr.start && x.day <= mr.end),
    perDay = {},
    hrs = new Array(24).fill(0);
  inM.forEach(x => {
    perDay[x.day] = (perDay[x.day] || 0) + x.sec;
    let t = x.start,
      left = x.sec;
    while (left > 0) {
      const loc = t + 9 * 3600e3,
        use = Math.min(left, 3600 - Math.floor((loc % 3600e3) / 1000));
      hrs[new Date(loc).getUTCHours()] += use;
      left -= use;
      t += use * 1000;
    }
  });
  const maxDay = Math.max(0, ...Object.values(perDay)),
    lead = (new Date(kms(mr.start)).getUTCDay() + 6) % 7,
    nDays = Number(mr.end.slice(8));
  let cal =
    (window.LANG === 'en' ? ['M', 'T', 'W', 'T', 'F', 'S', 'S'] : ['一', '二', '三', '四', '五', '六', '日'])
      .map(w => '<span class="wd">' + w + '</span>')
      .join('') + '<span class="wd"></span>'.repeat(lead);
  for (let i = 1; i <= nDays; i++) {
    const k = mr.start.slice(0, 8) + pad(i),
      sec = perDay[k] || 0,
      lv = sec ? Math.max(1, Math.ceil((sec / maxDay) * 4)) : 0,
      tip = k + tt('：') + (sec ? mins(sec) : tt('没有记录'));
    cal +=
      '<button class="h' +
      lv +
      '" data-act="stat-tip" data-tip="' +
      tip +
      '" title="' +
      tip +
      '"' +
      (lv ? ' style="background:' + HEAT[lv - 1] + '"' : '') +
      '>' +
      i +
      '</button>';
  }
  h +=
    '<section class="sec"><div class="row spread"><h2>' +
    mr.label +
    tt(
      ' 日历</h2><div class="row" style="gap:4px"><button class="icon" data-act="stat-mnav" data-d="-1" aria-label="上个月">&#8249;</button><button class="icon" data-act="stat-mnav" data-d="1" aria-label="下个月"'
    ) +
    (stat.moff >= 0 ? ' disabled style="opacity:.3"' : '') +
    '>&#8250;</button></div></div>' +
    '<div class="cal">' +
    cal +
    '</div><div class="row spread small muted"><span id="stattip">' +
    (stat.tip || tt('点某一天可以看当天的时长')) +
    tt('</span><span class="row" style="gap:3px">少') +
    HEAT.map(c => '<i class="sw" style="background:' + c + '"></i>').join('') +
    tt('多</span></div>');
  const maxH = Math.max(...hrs);
  if (maxH > 0) {
    const W = 336,
      H = 110,
      bw = 10,
      step = W / 24,
      peak = hrs.indexOf(maxH);
    let bars = '';
    hrs.forEach((v, i) => {
      const bh = v ? Math.max(2, (v / maxH) * 80) : 0,
        x = i * step + (step - bw) / 2;
      if (bh)
        bars +=
          '<rect x="' +
          x.toFixed(1) +
          '" y="' +
          (90 - bh).toFixed(1) +
          '" width="' +
          bw +
          '" height="' +
          bh.toFixed(1) +
          '" rx="2" fill="' +
          SERIES[0] +
          '"><title>' +
          i +
          tt(' 点：') +
          mins(v) +
          '</title></rect>';
      if (i % 6 === 0 || i === 23) bars += '<text x="' + (x + bw / 2).toFixed(1) + '" y="106" text-anchor="middle">' + i + '</text>';
    });
    h +=
      tt('<h2 style="font-size:17px">这个月在哪些时段专注</h2><div class="hours"><svg viewBox="0 0 ') +
      W +
      ' ' +
      H +
      tt('" role="img" aria-label="按一天 24 小时统计的专注时长"><line x1="0" y1="90.5" x2="') +
      W +
      '" y2="90.5"/>' +
      bars +
      '</svg></div>' +
      tt('<p class="small muted" style="margin:0">横轴是几点（东京时间）。学得最多的是 ') +
      peak +
      tt(' 点到 ') +
      (peak + 1) +
      tt(' 点，共 ') +
      mins(maxH) +
      tt('。</p>');
  }
  return h + '</section>' + drawStatsHtml();
}
// 抽奖记录：从流水里数每个稀有度出了几次（只是好玩的数据，不显示保底进度）
function drawStatsHtml() {
  const cnt = { S: 0, A: 0, B: 0, C: 0, D: 0 },
    order = ['S', 'A', 'B', 'C', 'D'];
  let total = 0,
    crit = 0,
    best = null;
  (ledgerKeys || []).forEach(k => {
    const d = logCache[k];
    (d ? d.entries : []).forEach(e => {
      const m = /^抽奖 .*（([SABCD]) 赏）/.exec(e.label);
      if (!m) return;
      total++;
      cnt[m[1]]++;
      if (e.label.indexOf('（暴击）') >= 0) crit++;
      if (!best || order.indexOf(m[1]) < order.indexOf(best)) best = m[1];
    });
  });
  if (!total) return '';
  return String(
    html`<section class="sec">
      <h2>${tt('抽奖记录')}</h2>
      <div class="tiles">${raw(tile(tt('一共抽了'), total) + tile(tt('暴击次数'), crit) + tile(tt('最好的一次'), rName(best)))}</div>
      <div class="drawbars">
        ${order.map(
          k =>
            html`<div class="row spread small">
              <b class="t${k}" style="font-family:var(--display)">${rName(k)}</b>
              <span class="num">${cnt[k]}${tt(' 次')} <span class="muted">${Math.round((cnt[k] / total) * 100)}%</span></span>
            </div>`
        )}
      </div>
    </section>`
  );
}
