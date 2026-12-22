/* 抽卡银行 · draw.js：游戏页：抽奖
   app 的各个文件按 index.html 里的顺序加载，共用同一个全局作用域（见 AGENTS.md「代码结构」）。 */
/* ---------- 页面：抽奖 ---------- */
function dieSvg(n, rolling) {
  return (
    '<svg class="die' +
    (rolling ? ' roll' : '') +
    tt('" viewBox="0 0 100 100" role="img" aria-label="二十面骰，点数 ') +
    n +
    '">' +
    '<defs><linearGradient id="dieGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1f3f6b"/><stop offset=".55" stop-color="#10213a"/><stop offset="1" stop-color="#0a131f"/></linearGradient></defs>' +
    '<polygon class="body" points="50,3 91,26.5 91,73.5 50,97 9,73.5 9,26.5"/>' +
    '<path class="edge" d="M50 3L50 25M50 25L91 26.5M50 25L9 26.5M77 70L91 26.5M77 70L91 73.5M77 70L50 97M23 70L9 26.5M23 70L9 73.5M23 70L50 97"/>' +
    '<polygon class="face" points="50,25 77,70 23,70"/><text id="dieNum" x="50" y="60">' +
    n +
    '</text></svg>'
  );
}
function pouchSvg(open, dim) {
  return (
    '<svg class="pouch' +
    (open ? ' open' : '') +
    (dim ? ' dim' : '') +
    '" viewBox="0 0 120 134" aria-hidden="true">' +
    '<defs><linearGradient id="bagG" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2e4e7a"/><stop offset=".6" stop-color="#182d4a"/><stop offset="1" stop-color="#0e1a2a"/></linearGradient>' +
    '<radialGradient id="bagGlow"><stop offset="0" stop-color="#c9dcf6" stop-opacity=".95"/><stop offset="1" stop-color="#5892e2" stop-opacity="0"/></radialGradient></defs>' +
    '<ellipse class="glow" cx="60" cy="50" rx="46" ry="30" fill="url(#bagGlow)"/>' +
    '<path class="bag" d="M30 52 C6 78 12 124 60 126 C108 124 114 78 90 52 Z" fill="url(#bagG)" stroke="#5a88c9" stroke-width="1.6" stroke-linejoin="round"/>' +
    '<path class="mouth" d="M28 52 Q44 40 60 47 Q76 40 92 52 Q76 62 60 56 Q44 62 28 52 Z" fill="#091424" stroke="#5a88c9" stroke-width="1.6" stroke-linejoin="round"/>' +
    '<path d="M44 92 L52 80 L60 92 L68 80 L76 92" fill="none" stroke="#5a88c9" stroke-width="1.2" opacity=".55" stroke-linejoin="round"/>' +
    '<line id="pullRope" x1="60" y1="56" x2="60" y2="96" stroke="#7aa4e0" stroke-width="2.4" stroke-linecap="round"/>' +
    '<g id="pullRing" class="pull"><circle cx="60" cy="104" r="26" fill="transparent"/><circle cx="60" cy="102" r="7" fill="none" stroke="#92b8ec" stroke-width="3"/><path d="M52 112 L60 118 L68 112" fill="none" stroke="#92b8ec" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity=".8"/></g></svg>'
  );
}
const PULL_MAX = 34,
  PULL_GO = 22;
let pullDrag = null;
function pullSet(p) {
  const ring = $('#pullRing'),
    rope = $('#pullRope'),
    sv = ring && ring.ownerSVGElement;
  if (!ring) return;
  ring.setAttribute('transform', 'translate(0 ' + p + ')');
  rope.setAttribute('y2', 96 + p);
  if (sv) {
    const g = sv.querySelector('.glow');
    if (g) g.style.opacity = Math.min(1, p / PULL_GO) * 0.9;
  }
}
function pullSpringBack(from) {
  const t0 = performance.now();
  (function step(now) {
    const k = Math.min(1, (now - t0) / 260),
      e = 1 - Math.pow(1 - k, 3),
      over = Math.sin(k * Math.PI) * 4 * (1 - k);
    pullSet(Math.max(0, from * (1 - e) - over));
    if (k < 1) requestAnimationFrame(step);
    else pullSet(0);
  })(t0);
}
document.addEventListener('pointerdown', e => {
  const ring = e.target.closest && e.target.closest('#pullRing');
  if (!ring || !S || phase !== 'ready') return;
  const r = lastDraw,
    locked = (r && r.rolling) || S.tickets <= 0 || L.bankRoom(S) <= 0;
  if (locked) {
    toast(
      S.tickets <= 0 ? tt('没有券了，先去做点事攒一张。') : L.bankRoom(S) <= 0 ? tt('余额已经存满，先去玩一会儿。') : tt('骰子还在转。')
    );
    return;
  }
  e.preventDefault();
  pullDrag = { y: e.clientY, p: 0, tick: 0 };
});
document.addEventListener('pointermove', e => {
  if (!pullDrag) return;
  const sv = $('#pullRing') && $('#pullRing').ownerSVGElement,
    scale = sv ? sv.getBoundingClientRect().height / 134 : 1;
  const p = Math.max(0, Math.min(PULL_MAX, (e.clientY - pullDrag.y) / (scale || 1)));
  pullDrag.p = p;
  pullSet(p);
  const t = Math.floor(p / 8);
  if (t > pullDrag.tick) {
    pullDrag.tick = t;
    try {
      navigator.vibrate && navigator.vibrate(8);
    } catch (x) {}
  } else pullDrag.tick = t;
});
function pullEnd() {
  if (!pullDrag) return;
  const p = pullDrag.p;
  pullDrag = null;
  if (p >= PULL_GO) {
    try {
      navigator.vibrate && navigator.vibrate([20, 30, 40]);
    } catch (x) {}
    pullSet(0);
    doDraw(1);
  } else pullSpringBack(p);
}
document.addEventListener('pointerup', pullEnd);
document.addEventListener('pointercancel', pullEnd);
function viewDraw() {
  const s = S.settings,
    r = lastDraw;
  const mc = L.moneyCfg(S),
    lastMin = mc.noGame ? null : [...s.pool].reverse().find(x => x.u !== 'y'),
    lowYen = mc.noGame ? Math.min(...s.pool.filter(x => x.u === 'y' && x.p > 0).map(x => x.m)) : 0,
    prz = x => (x.unit === 'y' ? yen(x.got) : x.got + tt(' 分钟'));
  let prize = lastMin
      ? tt('<p class="muted">每一抽都有奖，最少 ') + lastMin.m + tt(' 分钟。</p>')
      : lowYen > 0 && lowYen < Infinity
        ? tt('<p class="muted">每一抽都有奖，最少 ') + yen(lowYen) + tt('。</p>')
        : tt('<p class="muted">每一抽都有奖。</p>'),
    face = 20,
    flash = false,
    pulls = '';
  if (r && r.rolling) {
    prize = tt('<p class="muted">骰子在转</p>');
    face = 1 + Math.floor(Math.random() * 20);
  } else if (r) {
    const best = r.results.reduce((a, b) => (b.idx < a.idx ? b : a)),
      totMin = r.results.reduce((a, b) => a + (b.unit === 'y' ? 0 : b.got), 0),
      totYen = r.results.reduce((a, b) => a + (b.unit === 'y' ? b.got : 0), 0),
      lost = r.results.reduce((a, b) => a + (b.unit === 'y' ? 0 : b.min - b.got), 0),
      lostY = r.results.reduce((a, b) => a + (b.unit === 'y' ? b.min - b.got : 0), 0);
    face = best.n;
    flash = best.idx <= 1 || r.results.some(x => x.crit);
    if (r.results.length === 1) {
      prize =
        tt('<div class="reveal"><div class="grade">掷出 ') +
        best.n +
        ' · ' +
        best.k +
        tt(' 赏</div><div class="tier t') +
        best.k +
        '">' +
        rName(best.k) +
        '</div>' +
        (best.crit ? tt('<div class="crit">暴击 翻倍</div>') : '') +
        '<div class="mins">+' +
        prz(best) +
        (best.pity ? tt('（保底）') : '') +
        '</div>' +
        (lost ? tt('<div class="small muted">余额到上限了，有 ') + lost + tt(' 分钟没能存进去</div>') : '') +
        (lostY ? tt('<div class="small muted">本月零花钱到上限了，有 ') + yen(lostY) + tt(' 没能发出来</div>') : '') +
        '</div>';
    } else {
      prize =
        tt('<div class="reveal"><div class="grade">最高 ') +
        rName(best.k) +
        tt(' · 掷出 ') +
        best.n +
        '</div><div class="tier t' +
        best.k +
        '">' +
        [totMin ? '+' + totMin : '', totYen ? '+' + yen(totYen) : ''].filter(Boolean).join(' ') +
        '</div><div class="mins">' +
        r.results.length +
        tt(' 抽共获得 ') +
        [totMin ? fmtMin(totMin) : '', totYen ? yen(totYen) : ''].filter(Boolean).join(' + ') +
        '</div></div>';
      pulls =
        '<div class="pulls">' +
        r.results
          .map(
            x =>
              '<div><b class="t' +
              x.k +
              '">' +
              rName(x.k) +
              '</b>+' +
              (x.unit === 'y' ? yen(x.got) : x.got) +
              (x.crit ? tt(' 暴击') : '') +
              (x.pity ? tt(' 保底') : '') +
              '</div>'
          )
          .join('') +
        '</div>';
    }
  }
  const rolling = r && r.rolling,
    full = !L.canDraw(S);
  let h =
    banners() +
    pageHead(tt('营地')) +
    bankHtml() +
    runningHtml() +
    '<section class="altar' +
    (flash ? ' flash' : '') +
    tt('"><h1>命运之骰</h1>') +
    pouchSvg(rolling, !S.tickets || full) +
    '<p class="small muted pullhint" style="margin:-6px 0 0">' +
    (rolling ? '' : S.tickets && !full ? tt('向下拉开袋口') : '') +
    '</p>' +
    dieSvg(face, rolling) +
    '<div class="prize">' +
    prize +
    '</div>' +
    pulls +
    jackpotHtml() +
    '<div class="row" style="justify-content:center"><button class="btn primary" data-act="draw1"' +
    (S.tickets && !rolling && !full ? '' : ' disabled') +
    tt('>直接掷骰</button>') +
    '<button class="btn" data-act="drawall"' +
    (S.tickets > 1 && !rolling && !full ? '' : ' disabled') +
    tt('>全部掷完（') +
    S.tickets +
    tt('）</button></div>') +
    tt('<p class="small muted" style="margin:0">持有 ') +
    S.tickets +
    tt(' 张券</p>') +
    (full && S.tickets
      ? L.bankRoom(S) <= 0
        ? tt('<p class="small" style="margin:0;color:var(--brass-hi)">余额已经存满 ') +
          fmtMin(S.settings.bankCapMin) +
          tt('。先去玩一会儿再来抽，抽奖券会一直留着。</p>')
        : tt('<p class="small" style="margin:0;color:var(--brass-hi)">本月零花钱已经发满了（上限 ') +
          yen(mc.cap) +
          tt('）。下个月再来，抽奖券会一直留着。</p>')
      : '') +
    (S.tickets ? '' : tt('<p class="small" style="margin:0">没有券了。开始专注 ') + s.startMin + tt(' 分钟就能拿到今天的第一张。</p>')) +
    '</section>';
  h += wishHtml();
  h += recentHtml();
  h +=
    tt(
      '<details class="sec pooldet"><summary><h2 style="display:inline">奖池与概率</h2><span class="small muted">　点开查看</span></summary><div class="tablewrap"><table><thead><tr><th>稀有度</th><th class="n">概率</th><th class="n">'
    ) +
    (s.pool.some(x => x.u === 'y') ? tt('奖励') : tt('游戏时间')) +
    tt('</th></tr></thead><tbody>') +
    s.pool
      .map(p => {
        const off = p.u === 'y' && !mc.on,
          sum = s.pool.reduce((a, x) => a + (x.u === 'y' && !mc.on ? 0 : Number(x.p) || 0), 0),
          pr = off ? 0 : mc.on || !sum ? p.p : Math.round((p.p * 1000) / sum) / 10;
        return (
          '<tr' +
          (off ? ' style="opacity:.5"' : '') +
          '><td><b class="t' +
          p.k +
          '" style="font-family:var(--display)">' +
          rName(p.k) +
          '</b> <span class="muted small num">' +
          p.k +
          '</span></td><td class="n">' +
          pr +
          '%</td><td class="n">' +
          (p.u === 'y' ? yen(p.m) + (mc.on ? '' : tt('（零花钱未开启，抽不到）')) : p.m + tt(' 分钟')) +
          (p === s.pool[0] && L.jackpotNow(S) > 0
            ? '<br><span class="small muted">' + tt('现在 ') + jackpotAmount(p, L.jackpotNow(S)) + '</span>'
            : '') +
          '</td></tr>'
        );
      })
      .join('') +
    tt('</tbody></table></div><p class="small muted" style="margin:0">每一抽有 ') +
    s.critPct +
    tt('% 概率暴击，奖励翻倍。骰面点数只是表现，结果按上表的概率决定。</p></details>');
  return h;
}
// 累积大奖：S 赏现在是多少（打开时才显示）
const jackpotAmount = (top, add) => (top.u === 'y' ? yen(top.m + add) : fmtMin(top.m + add));
function jackpotHtml() {
  if (!L.jackpotCfg(S).on) return '';
  const top = S.settings.pool[0],
    add = L.jackpotNow(S),
    step = L.jackpotStep(S),
    max = L.jackpotMaxAdd(S);
  if (!top || !(max > 0)) return '';
  return String(html`<p class="jackpot small" style="margin:0">${raw(tt('<b class="tS">' + rName('S') + '</b> 现在是 '))}<b class="num">${jackpotAmount(top, add)}</b>
    <span class="muted">${add >= max ? tt('（已经涨到最高）') : tt('（每抽没中涨 ') + (top.u === 'y' ? yen(step) : fmtMin(step)) + tt('，最多 ') + jackpotAmount(top, max) + tt('）')}</span></p>`);
}
function doDraw(n) {
  const results = [],
    ev = [];
  for (let i = 0; i < n; i++) {
    const r = L.draw(S, Math.random);
    if (!r) break;
    r.n = dieNum(r.k);
    results.push(r);
    ev.push({
      label:
        '抽奖 ' +
        (RAR[r.k] || r.k) +
        '（' +
        r.k +
        ' 赏）' +
        (r.jackpot ? '（累积大奖 +' + r.jackpot + (r.unit === 'y' ? ' 日元' : ' 分钟') + '）' : '') +
        (r.crit ? '（暴击）' : '') +
        (r.pity ? '（保底）' : ''),
      min: r.unit === 'y' ? 0 : r.got,
      yen: r.unit === 'y' ? r.got : 0,
      tix: -1,
    });
    if (r.repaid) ev.push({ label: '还借的钱', min: 0, tix: 0, yen: -r.repaid });
  }
  if (!results.length) return;
  S.undo = null;
  S.hist = [];
  S.timerBase = null; // 抽奖不能撤回，也不能越过抽奖往前撤（否则可以靠撤回重抽）
  logAppend(ev);
  save();
  lastDraw = { results, rolling: true };
  renderMain();
  const reduce = calmOn() || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const flick = reduce
    ? null
    : setInterval(() => {
        const n = $('#dieNum');
        if (n) n.textContent = 1 + Math.floor(Math.random() * 20);
      }, 70);
  setTimeout(
    () => {
      if (flick) clearInterval(flick);
      if (lastDraw) lastDraw.rolling = false;
      if (view === 'draw') renderMain();
      const legends = results.filter(x => x.k === 'S');
      if (legends.length)
        setTimeout(
          () => {
            modal = {
              type: 'legend',
              count: legends.length,
              min: legends.reduce((a, b) => a + (b.unit === 'y' ? 0 : b.got), 0),
              yen: legends.reduce((a, b) => a + (b.unit === 'y' ? b.got : 0), 0),
            };
            renderLayer();
          },
          reduce ? 0 : 450
        );
    },
    reduce ? 50 : 1250
  );
}
