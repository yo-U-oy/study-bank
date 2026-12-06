// 随机操作测试：用固定的随机种子，模拟很多天乱七八糟的使用（计时、打勾、抽奖、花时间、花钱、改奖励方式、惩罚……），
// 每一步之后检查「不应该发生的事」：数字变成 NaN、券变成负数、零花钱变成负数、一个月发的钱超过上限、
// 以及 App 自己算出来的数据被 repairState 认为是坏的（说明规则和修复规则对不上）。
// 失败时会打印种子和第几步，用同一个种子可以重现。
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');

function rng(seed) {
  // mulberry32：小而稳定的伪随机数
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function badNumbers(o, path, out) {
  if (typeof o === 'number' && !Number.isFinite(o)) out.push(path);
  else if (o && typeof o === 'object') for (const k of Object.keys(o)) badNumbers(o[k], path + '.' + k, out);
  return out;
}

function run(seed, steps) {
  const r = rng(seed),
    pick = a => a[Math.floor(r() * a.length)];
  let now = Date.parse('2026-01-05T10:00:00+09:00');
  let state = L.initialState(now);
  const ops = {
    study() {
      const t = pick(state.tasks.concat([{ id: 'nope' }]));
      L.addStudy(state, t.id, Math.floor(r() * 3600));
      L.settle(state);
    },
    check() {
      const t = pick(state.tasks);
      if (t) {
        t.manual = true;
        L.manualCheck(state, t.id, 1 + Math.floor(r() * 3));
      }
    },
    draw() {
      if (L.canDraw(state)) assert.ok(L.draw(state, r), '能抽却没抽到');
      else assert.equal(L.draw(state, r), null, '不能抽却抽到了');
    },
    tickets() {
      state.tickets += Math.floor(r() * 5);
    },
    play() {
      L.spend(state, L.playCost(Math.floor(r() * 7200), 5));
    },
    money() {
      L.spendMoney(state, Math.floor(r() * 2000));
    },
    wish() {
      const w = L.addWish(state, '想要的东西', 1 + Math.floor(r() * 3000));
      if (w && r() < 0.5) L.buyWish(state, w.id, now);
    },
    mode() {
      state.settings = L.withRewardMode(state.settings, pick(['time', 'mix', 'money']));
    },
    jackpot() {
      state.settings = Object.assign({}, state.settings, { jackpot: r() < 0.7 ? Object.assign({}, L.JACKPOT_DEFAULT) : { on: false } });
    },
    penalty() {
      state.settings = Object.assign({}, state.settings, {
        penalty: r() < 0.7 ? Object.assign({}, L.PENALTY_DEFAULT, { on: true }) : { on: false },
      });
    },
    rest() {
      L.takeRest(state);
    },
    cap() {
      state.settings = Object.assign({}, state.settings, { moneyCapMonth: pick([0, 3000, 20000]), bankCapMin: pick([0, 300, 600]) });
    },
    time() {
      now += Math.floor(r() * 30 * 3600 * 1000); // 最多往后 30 小时：会跨日、跨周、跨月
      L.applyPenalty(state, now);
      L.rollover(state, now);
      L.settle(state);
    },
    special() {
      const kind = pick(['once', 'daily', 'gap', 'limit']);
      const spec = { name: '', items: [{ name: '事', min: Math.floor(r() * 30), tix: Math.floor(r() * 3), yen: pick([0, 0, 200]) }] };
      if (kind === 'daily') spec.repeat = 'daily';
      if (kind === 'gap') spec.repeat = 'gap';
      if (kind === 'limit') spec.dueTime = pick(['16:00', '23:30', '02:00']);
      if (r() < 0.3) L.schedule(state, L.dayKey(now + 86400000 * (1 + Math.floor(r() * 3))), 'sp-add', { spec }, now);
      else L.newSpecial(state, spec, now);
    },
    finish() {
      const g = pick(state.specials || []);
      if (!g) return;
      if (L.isProgress(g)) L.progressAdvance(state, g.id, (g.cur || 0) + Math.floor(r() * 4), now);
      else if (g.items.length) L.completeSpecial(state, g.id, pick(g.items).id, now);
    },
    long() {
      L.newSpecial(state, { kind: 'progress', mode: 'count', name: '长期', total: 10 + Math.floor(r() * 50), step: 5, stepTix: 1 }, now);
    },
    queue() {
      const s = Object.assign({}, state.settings, { segMin: pick([25, 30, 50]), segTickets: pick([1, 2]) });
      L.schedule(state, L.dayKey(now + 86400000 * (1 + Math.floor(r() * 7))), 'settings', { settings: s }, now);
    },
    fix() {
      const d = { min: Math.floor(r() * 21) - 10, tix: Math.floor(r() * 5) - 2, yen: pick([0, 0, -100, 100]) };
      const tix = state.tickets,
        money = state.money || 0;
      const err = L.applyFix(state, d);
      if (err) assert.ok(state.tickets === tix && (state.money || 0) === money, '修正被拒绝却改了数字');
    },
    sync() {
      state = JSON.parse(JSON.stringify(state)); // 同步、存进 localStorage 再读出来
    },
  };
  const names = Object.keys(ops);
  for (let i = 0; i < steps; i++) {
    const op = pick(names);
    const where = '种子 ' + seed + ' 第 ' + i + ' 步（' + op + '）';
    const moneyBefore = L.moneyPaid(state);
    ops[op]();
    assert.deepEqual(badNumbers(state, 'state', []), [], where + '：出现了不是数字的值');
    assert.ok(Number.isInteger(state.tickets) && state.tickets >= 0, where + '：券数不对 ' + state.tickets);
    assert.ok((state.money || 0) >= 0, where + '：零花钱变成负数 ' + state.money);
    const cap = L.moneyCfg(state).cap;
    if (op === 'draw' && cap > 0 && L.moneyPaid(state) > moneyBefore)
      assert.ok(L.moneyPaid(state) <= cap, where + '：这个月发的钱超过上限 ' + L.moneyPaid(state) + ' > ' + cap);
    const copy = JSON.parse(JSON.stringify(state));
    const fixed = L.repairState(copy, now);
    assert.deepEqual(fixed, [], where + '：App 自己算出来的数据被当成坏数据修了：' + fixed.join('、'));
  }
}

test('随机操作 300 种 × 400 步：不出现坏数字、负数、超上限', () => {
  for (let seed = 1; seed <= 300; seed++) run(seed, 400);
});
