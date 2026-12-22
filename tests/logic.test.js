// 规则测试：node --test tests/
// 只测 logic.js（不需要浏览器）。时间都用东京时间写，方便对照「凌晨 4 点换日」。
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');

const tokyo = s => Date.parse(s + '+09:00'); // tokyo('2026-12-06T10:00') -> 毫秒
const seq = arr => {
  let i = 0;
  return () => arr[i++ % arr.length];
}; // 固定的“随机数”

test('一天从凌晨 4 点开始，一周从周一开始', () => {
  assert.equal(L.dayKey(tokyo('2026-12-06T03:59')), '2026-12-05');
  assert.equal(L.dayKey(tokyo('2026-12-06T04:00')), '2026-12-06');
  assert.equal(L.weekKey(tokyo('2026-12-07T03:59')), '2026-11-30'); // 周一凌晨还算上周
  assert.equal(L.weekKey(tokyo('2026-12-07T04:00')), '2026-12-07');
});

test('新用户：55 分钟、0 张券、一个示例特别任务', () => {
  const s = L.initialState(tokyo('2026-12-06T10:00'));
  assert.equal(s.bank, 55);
  assert.equal(s.tickets, 0);
  assert.equal(s.specials.length, 1);
  assert.equal(L.migrate(s), false, '新数据不需要升级');
});

test('专注 30 分钟：1 张时长券 + 启动奖；重复结算不会多发', () => {
  const s = L.initialState(tokyo('2026-12-06T10:00'));
  L.addStudy(s, 't1', 30 * 60);
  const ev = L.settle(s);
  assert.equal(s.tickets, 2);
  assert.equal(ev.length, 2);
  assert.deepEqual(L.settle(s), []);
  assert.equal(s.tickets, 2);
});

test('余额上限：奖励不会超过上限', () => {
  const s = L.initialState(Date.now());
  s.settings.bankCapMin = 60;
  s.bank = 50;
  s.tickets = 1;
  const r = L.draw(s, seq([0.0, 0.99])); // 第一档 S（120 分钟），不暴击
  assert.equal(r.k, 'S');
  assert.equal(r.got, 10);
  assert.equal(s.bank, 60);
});

test('保底：连续 pityN-1 抽没出 A 以上，下一抽必出 A', () => {
  const s = L.initialState(Date.now());
  s.tickets = 20;
  s.settings.bankCapMin = 0;
  for (let i = 0; i < s.settings.pityN - 1; i++) assert.equal(L.draw(s, seq([0.99, 0.99])).k, 'D');
  const r = L.draw(s, seq([0.99, 0.99]));
  assert.equal(r.k, 'A');
  assert.equal(r.pity, true);
  assert.equal(s.pity, 0);
});

test('暴击翻倍', () => {
  const s = L.initialState(Date.now());
  s.tickets = 1;
  s.settings.bankCapMin = 0;
  const r = L.draw(s, seq([0.99, 0.0])); // D 档 + 暴击
  assert.equal(r.crit, true);
  assert.equal(r.got, 20);
});

test('玩游戏：按 5 分钟取整，余额可以变成负数（欠账）', () => {
  assert.equal(L.playCost(59, 5), 0);
  assert.equal(L.playCost(61, 5), 5);
  assert.equal(L.playCost(11 * 60, 5), 15);
  const s = L.initialState(Date.now());
  s.bank = 10;
  L.spend(s, 30);
  assert.equal(s.bank, -20);
});

test('信用：信用很差时不能借，有余额时不受影响', () => {
  const s = L.initialState(Date.now());
  s.bank = -10;
  s.credit.score = 10;
  assert.equal(L.canBorrow(s).ok, false);
  s.credit.score = 90;
  assert.equal(L.canBorrow(s).ok, true);
});

test('换日：今天的进度清零，排队的修改到日子才生效', () => {
  const d1 = tokyo('2026-12-06T10:00'),
    s = L.initialState(d1);
  L.addStudy(s, 't1', 600);
  L.schedule(s, '2026-12-08', 'task-add', { name: '新任务', group: 'daily' }, d1);
  assert.equal(L.rollover(s, tokyo('2026-12-07T05:00')), true);
  assert.equal(s.today.totalSec, 0);
  assert.equal(
    s.tasks.some(t => t.name === '新任务'),
    false
  );
  L.rollover(s, tokyo('2026-12-08T04:00'));
  assert.equal(
    s.tasks.some(t => t.name === '新任务'),
    true
  );
  assert.equal(s.scheduled.length, 0);
});

test('特别任务：完成发奖，不能重复完成；步骤没勾完不能完成', () => {
  const now = tokyo('2026-12-06T10:00'),
    s = L.initialState(now);
  const g = L.newSpecial(
    s,
    {
      name: '组',
      bonusTix: 2,
      items: [
        { name: 'A', tix: 1, steps: ['一', '二'] },
        { name: 'B', tix: 1 },
      ],
    },
    now
  );
  const [a, b] = g.items;
  assert.deepEqual(L.completeSpecial(s, g.id, a.id, now), [], '步骤没勾完');
  L.toggleStep(s, g.id, a.id, 0, now);
  L.toggleStep(s, g.id, a.id, 1, now);
  assert.equal(L.completeSpecial(s, g.id, a.id, now).length, 1);
  assert.deepEqual(L.completeSpecial(s, g.id, a.id, now), [], '不能重复完成');
  const ev = L.completeSpecial(s, g.id, b.id, now);
  assert.equal(ev.length, 2, '最后一项带上全部完成奖');
  assert.equal(s.tickets, 4);
});

test('每天重复的特别任务：第二天可以再完成', () => {
  const d1 = tokyo('2026-12-06T10:00'),
    s = L.initialState(d1);
  const g = L.newSpecial(s, { repeat: 'daily', items: [{ name: '散步', tix: 1 }] }, d1);
  L.completeSpecial(s, g.id, g.items[0].id, d1);
  assert.deepEqual(L.completeSpecial(s, g.id, g.items[0].id, d1), []);
  assert.equal(L.completeSpecial(s, g.id, g.items[0].id, tokyo('2026-12-07T10:00')).length, 1);
});

test('限时任务：截止前完成多 1 张准时奖，过了也能完成', () => {
  const now = tokyo('2026-12-06T10:00'),
    s = L.initialState(now);
  const g1 = L.newSpecial(s, { dueTime: '16:00', items: [{ name: '交作业', tix: 1 }] }, now);
  assert.equal(L.completeSpecial(s, g1.id, g1.items[0].id, tokyo('2026-12-06T15:59')).length, 2);
  const g2 = L.newSpecial(s, { dueTime: '16:00', items: [{ name: '寄信', tix: 1 }] }, now);
  assert.equal(L.completeSpecial(s, g2.id, g2.items[0].id, tokyo('2026-12-06T16:30')).length, 1);
});

test('长期任务：按格子发奖，只能往前，全部完成发额外奖励', () => {
  const now = Date.now(),
    s = L.initialState(now);
  const g = L.newSpecial(s, { kind: 'progress', mode: 'count', name: '读书', total: 100, step: 10, stepTix: 1, bonusTix: 3 }, now);
  L.progressAdvance(s, g.id, 35, now);
  assert.equal(s.tickets, 3);
  assert.deepEqual(L.progressAdvance(s, g.id, 20, now), [], '不能往回');
  L.progressAdvance(s, g.id, 100, now);
  assert.equal(s.tickets, 10 + 3);
  assert.equal(L.progDone(g), true);
});

test('零花钱：每月上限用完就只抽到游戏时间的档', () => {
  const s = L.initialState(Date.now());
  s.settings.moneyOn = true;
  s.settings.moneyCapMonth = 100;
  s.settings.bankCapMin = 0;
  s.settings.pool[0] = { k: 'S', p: 100, m: 300, u: 'y' };
  s.settings.pool.slice(1).forEach(t => {
    t.p = 0;
  });
  s.settings.pool[4].p = 0;
  s.tickets = 2;
  const r = L.draw(s, seq([0.1, 0.99]));
  assert.equal(r.unit, 'y');
  assert.equal(r.got, 100, '被上限截住');
  assert.equal(L.moneyRoom(s), 0);
  assert.equal(L.canDraw(s), false, '别的档概率都是 0，钱也发满了');
});

test('设置检查：概率加起来要正好 100%', () => {
  const st = L.defaultSettings();
  assert.equal(L.settingsError(st), null);
  st.pool[0].p = 3;
  assert.match(L.settingsError(st), /100%/);
});

test('旧数据（第 4 版）能升级到现在的版本', () => {
  const s = L.initialState(Date.now());
  s.v = 4;
  delete s.specials;
  delete s.scheduled;
  s.tasks.push({ id: 't9', name: '临时', group: 'temp', mode: 'up', target: 1, threshold: 10, totalSec: 0 });
  assert.equal(L.migrate(s), true);
  assert.ok(Array.isArray(s.specials));
  assert.ok(Array.isArray(s.scheduled));
  assert.equal(
    s.tasks.some(t => t.group === 'temp'),
    false,
    '临时任务并入特别任务'
  );
  assert.equal(L.migrate(s), false, '升级过的不会再升级');
});

test('导入：四种分组都能认出来，看不懂的行说明原因', () => {
  const now = tokyo('2026-12-06T10:00'),
    s = L.initialState(now);
  const r = L.parseTaskImport(
    [
      '每日｜背单词｜满20分钟',
      '特别｜交作业｜奖励2券｜16:00前',
      '长期｜读书｜共300页｜每30页1券',
      '安排｜背单词｜9:00-10:30',
      '乱写｜什么',
    ].join('\n'),
    s,
    now
  );
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].threshold, 20);
  assert.equal(r.specials.length, 1);
  assert.equal(r.specials[0].dueTime, '16:00');
  assert.equal(r.progs.length, 1);
  assert.equal(r.plans.length, 1, '带时间的安排只数一下');
  assert.equal(r.errors.length, 1);
});

test('第 8 版：去掉日历留下的 slots 和 today.plan，其他不变', () => {
  const now = Date.now(),
    s = L.initialState(now);
  s.v = 7;
  s.tasks[0].slots = [{ d: 1, at: '09:00', dur: 60 }];
  s.today.plan = { t1: { at: '09:00', dur: 30 } };
  L.schedule(s, '2099-01-01', 'task-edit', { id: 't1', fields: { name: 'x', slots: [] } }, now);
  const bank = s.bank;
  assert.equal(L.migrate(s), true);
  assert.equal(s.v, 8);
  assert.equal('slots' in s.tasks[0], false);
  assert.equal('plan' in s.today, false);
  assert.equal('slots' in s.scheduled[0].data.fields, false);
  assert.equal(s.bank, bank);
});

test('长期任务的进度记录：按天合计推进了多少', () => {
  const s = L.initialState(Date.now());
  const g = L.newSpecial(s, { kind: 'progress', mode: 'count', name: '读书', total: 300, step: 30, stepTix: 1 }, Date.now());
  L.progressAdvance(s, g.id, 20, tokyo('2026-12-01T10:00'));
  L.progressAdvance(s, g.id, 50, tokyo('2026-12-01T22:00'));
  L.progressAdvance(s, g.id, 80, tokyo('2026-12-03T09:00'));
  assert.deepEqual(L.progTimeline(g), [
    { day: '2026-12-01', n: 50 },
    { day: '2026-12-03', n: 30 },
  ]);
  const h = L.newSpecial(s, { kind: 'progress', mode: 'items', name: '课', items: [{ name: '1' }, { name: '2' }] }, Date.now());
  L.progressTick(s, h.id, h.items[0].id, tokyo('2026-12-02T10:00'));
  assert.deepEqual(L.progTimeline(h), [{ day: '2026-12-02', n: 1 }]);
});

test('心愿单：钱够才能买，买了从零花钱里扣', () => {
  const s = L.initialState(Date.now());
  s.money = 500;
  const w = L.addWish(s, '耳机', 800);
  assert.ok(w);
  assert.equal(L.addWish(s, '', 100), null, '没写名字');
  assert.equal(L.addWish(s, '书', 0), null, '价格要大于 0');
  assert.equal(L.buyWish(s, w.id, Date.now()), 0, '钱不够');
  assert.equal(s.money, 500);
  s.money = 1000;
  assert.equal(L.buyWish(s, w.id, Date.now()), 800);
  assert.equal(s.money, 200);
  assert.equal(L.buyWish(s, w.id, Date.now()), 0, '不能买两次');
  L.removeWish(s, w.id);
  assert.equal(s.wishes.length, 0);
});

test('流水修正：按差值改余额；券和零花钱不能扣成负数', () => {
  const s = L.initialState(Date.now());
  s.bank = 30;
  s.tickets = 1;
  s.money = 0;
  assert.equal(L.applyFix(s, { min: -45, tix: 0, yen: 0 }), null);
  assert.equal(s.bank, -15, '游戏时间可以变成欠账');
  assert.match(L.applyFix(s, { min: 0, tix: -2, yen: 0 }), /抽奖券/);
  assert.equal(s.tickets, 1, '出错时什么都不改');
  assert.match(L.applyFix(s, { min: 0, tix: 0, yen: -1 }), /零花钱/);
  assert.match(L.applyFix(s, { min: 0, tix: 0, yen: 0 }), /一样/);
  assert.match(L.applyFix(s, { min: 1.5, tix: 0, yen: 0 }), /整数/);
});

test('计数任务：记数量，每满 goal 个算完成一次，最多记到目标', () => {
  const now = tokyo('2026-12-06T10:00'),
    s = L.initialState(now);
  const t = s.tasks[0];
  Object.assign(t, { manual: true, goal: 20, unit: '个', target: 1 });
  L.manualCheck(s, t.id, 12);
  assert.equal(L.countUnits(s, t), 12);
  assert.equal(L.taskDone(s, t), false);
  L.manualCheck(s, t.id, 15);
  assert.equal(L.countUnits(s, t), 20, '最多记到 20');
  assert.equal(L.taskDone(s, t), true);
  assert.equal(s.today.rewarded[t.id], true, '算作完成，照常结算每日任务奖励');
});

test('打勾任务：每次 +1，不受数量影响', () => {
  const s = L.initialState(Date.now()),
    t = s.tasks[0];
  Object.assign(t, { manual: true, target: 2 });
  L.manualCheck(s, t.id, 50);
  assert.equal(L.taskCount(s, t), 1);
});

test('导入：计数20个 / 打勾', () => {
  const now = tokyo('2026-12-06T10:00'),
    s = L.initialState(now);
  const r = L.parseTaskImport('每日｜背单词｜计数20个\n每日｜上课｜打勾', s, now);
  assert.equal(r.errors.length, 0);
  assert.deepEqual([r.items[0].manual, r.items[0].goal, r.items[0].unit], [true, 20, '个']);
  assert.equal(r.items[1].manual, true);
});

test('叫法：检查长度和符号；排队的整份设置生效时不会把叫法改回去', () => {
  assert.equal(L.termsError({ play: '看剧', focus: '学习' }), null);
  assert.match(L.termsError({ play: '看很多很多剧' }), /4 个字/);
  assert.match(L.termsError({ play: '<b>' }), /符号/);
  assert.match(L.termsError({ play: '学习', focus: '学习' }), /不能一样/);
  const now = tokyo('2026-12-06T10:00'),
    s = L.initialState(now);
  L.schedule(s, '2026-12-08', 'settings', { settings: JSON.parse(JSON.stringify(s.settings)) }, now);
  s.settings.terms = { play: '看剧' };
  L.rollover(s, tokyo('2026-12-08T05:00'));
  assert.deepEqual(s.settings.terms, { play: '看剧' });
});

test('排队的整份设置生效时，不会把之后单独打开的惩罚、改过的借着玩规则改回去', () => {
  const now = tokyo('2026-12-06T10:00'),
    s = L.initialState(now);
  const queued = Object.assign(JSON.parse(JSON.stringify(s.settings)), { segMin: 50 });
  L.schedule(s, '2026-12-08', 'settings', { settings: queued }, now);
  s.settings.penalty = Object.assign({}, L.PENALTY_DEFAULT, { on: true, since: '2026-12-07' });
  s.settings.credit = Object.assign({}, L.CREDIT_PRESETS.strict);
  L.rollover(s, tokyo('2026-12-08T05:00'));
  assert.equal(s.settings.segMin, 50, '排队的修改照常生效');
  assert.equal(s.settings.penalty.on, true, '惩罚还开着');
  assert.equal(s.settings.penalty.since, '2026-12-07');
  assert.deepEqual(s.settings.credit, L.CREDIT_PRESETS.strict);
});

test('累积大奖：没中 S 就涨，最多涨到 2 倍；抽中 S 拿到累积的部分后清零', () => {
  const s = L.initialState(Date.now());
  s.settings.bankCapMin = 0;
  s.tickets = 200;
  assert.equal(L.jackpotCfg(s).on, true, '新用户默认打开');
  for (let i = 0; i < 5; i++) L.draw(s, seq([0.99, 0.99])); // D 档
  assert.equal(L.jackpotNow(s), 10, '5 抽没中：+10 分钟');
  const r = L.draw(s, seq([0.0, 0.99])); // S 档
  assert.equal(r.k, 'S');
  assert.equal(r.got, 130);
  assert.equal(r.jackpot, 10);
  assert.equal(L.jackpotNow(s), 0, '抽中后清零');
  s.pity = -1000; // 不让保底干扰
  for (let i = 0; i < 100; i++) L.draw(s, seq([0.99, 0.99]));
  assert.equal(L.jackpotNow(s), 120, '最多涨到 2 倍（+120）');
});

test('累积大奖：老数据没有这项设置时是关着的；S 是日元档时按 10 倍日元涨', () => {
  const s = L.initialState(Date.now());
  delete s.settings.jackpot;
  s.tickets = 10;
  s.settings.bankCapMin = 0;
  L.draw(s, seq([0.99, 0.99]));
  assert.equal(L.jackpotNow(s), 0);
  s.settings.jackpot = { on: true, step: 2, maxX: 2 };
  s.settings.moneyOn = true;
  s.settings.moneyCapMonth = 100000;
  s.settings.pool[0] = { k: 'S', p: 2, m: 1000, u: 'y' };
  L.draw(s, seq([0.99, 0.99]));
  assert.equal(L.jackpotNow(s), 20, '日元档：每抽 +20 日元');
  assert.match(L.settingsError(Object.assign({}, s.settings, { jackpot: { on: true, step: 99, maxX: 2 } })), /0 到 60/);
});

test('推荐的零花钱奖池：概率加起来 100%，只有传说是日元', () => {
  const st = Object.assign(L.defaultSettings(), { pool: JSON.parse(JSON.stringify(L.RECOMMEND_MONEY_POOL)), moneyOn: true });
  assert.equal(L.settingsError(st), null);
  assert.deepEqual(
    st.pool.filter(x => x.u === 'y').map(x => x.k),
    ['S']
  );
});

test('奖励方式：只有零花钱时奖池全是日元、游戏分钟奖励是 0；换回来会恢复', () => {
  const s = L.initialState(Date.now());
  assert.equal(L.rewardMode(s.settings), 'time');
  s.settings = L.withRewardMode(s.settings, 'money');
  assert.equal(L.rewardMode(s.settings), 'money');
  assert.ok(s.settings.pool.every(x => x.u === 'y'));
  assert.equal(s.settings.dailyAllMin, 0);
  assert.equal(L.moneyCfg(s).show, 'money');
  assert.equal(L.settingsError(s.settings), null);
  s.tickets = 5;
  s.settings.moneyCapMonth = 0;
  const r = L.draw(s, seq([0.5, 0.99]));
  assert.equal(r.unit, 'y');
  // 分钟档在只有零花钱时抽不到
  s.settings.pool[4] = { k: 'D', p: 40, m: 10 };
  for (let i = 0; i < 4; i++) assert.equal(L.draw(s, seq([0.99, 0.99])).unit, 'y');
  s.settings = L.withRewardMode(s.settings, 'mix');
  assert.equal(L.rewardMode(s.settings), 'mix');
  assert.deepEqual(
    s.settings.pool.filter(x => x.u === 'y').map(x => x.k),
    ['S']
  );
  s.settings = L.withRewardMode(s.settings, 'time');
  assert.ok(s.settings.pool.every(x => x.u !== 'y'));
});

test('只有零花钱时：特别任务里的奖励分钟按 1 分钟 = 5 日元发成零花钱', () => {
  const now = tokyo('2026-12-07T10:00'),
    s = L.initialState(now);
  s.settings = L.withRewardMode(s.settings, 'money');
  s.settings.moneyCapMonth = 0;
  const bank = s.bank;
  const g = L.newSpecial(s, { items: [{ name: '寄信', min: 10, tix: 0 }] }, now);
  const ev = L.completeSpecial(s, g.id, g.items[0].id, now);
  assert.equal(s.bank, bank, '游戏余额不变');
  assert.equal(s.money, 50);
  assert.equal(ev[0].yen, 50);
});

test('累积大奖：传说档的单位换了，以前累积的从 0 开始', () => {
  const s = L.initialState(Date.now());
  s.settings.bankCapMin = 0;
  s.tickets = 10;
  for (let i = 0; i < 5; i++) L.draw(s, seq([0.99, 0.99]));
  assert.equal(L.jackpotNow(s), 10);
  s.settings = L.withRewardMode(s.settings, 'money');
  assert.equal(L.jackpotNow(s), 0, '分钟换成日元：不把 10 分钟当成 10 日元');
  L.draw(s, seq([0.99, 0.99]));
  assert.equal(L.jackpotNow(s), 20, '之后按日元涨');
});

test('惩罚：默认关着；打开后第一次换日只记起点，之后每少完成一项每日任务扣分钟，一天有上限', () => {
  const d = k => tokyo(k + 'T05:00');
  const s = L.initialState(d('2026-12-07'));
  assert.deepEqual(L.applyPenalty(s, d('2026-12-08')), [], '默认关着');
  s.settings.penalty = { on: true, perDaily: 10, perWeekly: 30, capDay: 15, restPerWeek: 1 };
  assert.deepEqual(L.applyPenalty(s, d('2026-12-08')), [], '第一次换日：只记起点');
  L.rollover(s, d('2026-12-08'));
  const bank = s.bank;
  const ev = L.applyPenalty(s, d('2026-12-09')); // 12/8 两项每日任务都没做
  assert.equal(ev.length, 1);
  assert.equal(ev[0].min, -15, '2 项 × 10 = 20，一天最多 15');
  assert.equal(s.bank, bank - 15);
  assert.equal(ev[0].t, Date.parse('2026-12-09T04:00:00+09:00'), '时间固定在新一天 4:00（两台设备算出来一样）');
});

test('惩罚：今天休息不扣每日任务；做完了不扣；只有零花钱时扣日元、最多扣到 0', () => {
  const d = k => tokyo(k + 'T05:00');
  const s = L.initialState(d('2026-12-07'));
  s.settings.penalty = { on: true, perDaily: 10, perWeekly: 30, capDay: 30, restPerWeek: 1, since: '2026-12-07' };
  assert.equal(L.takeRest(s), true);
  assert.equal(L.takeRest(s), false, '每周只能休息 1 天');
  assert.deepEqual(L.applyPenalty(s, d('2026-12-08')), []);
  L.rollover(s, d('2026-12-08'));
  s.tasks
    .filter(t => t.group === 'daily')
    .forEach(t => {
      t.manual = true;
      L.manualCheck(s, t.id);
    });
  assert.deepEqual(L.applyPenalty(s, d('2026-12-09')), [], '都做完了');
  L.rollover(s, d('2026-12-09'));
  s.settings = L.withRewardMode(s.settings, 'money');
  s.settings.penalty = { on: true, perDaily: 30, perWeekly: 100, capDay: 100, restPerWeek: 1, since: '2026-12-07' };
  s.money = 20;
  s.tasks
    .filter(t => t.group === 'daily')
    .forEach(t => {
      t.manual = false;
    });
  const ev = L.applyPenalty(s, d('2026-12-10'));
  assert.equal(ev[0].yen, -20, '只有 20 日元：扣到 0');
  assert.equal(s.money, 0);
});

test('惩罚：换周时按每周任务扣', () => {
  const s = L.initialState(tokyo('2026-12-07T05:00')); // 周一
  s.settings.penalty = { on: true, perDaily: 0, perWeekly: 30, capDay: 0, restPerWeek: 0, since: '2026-12-07' };
  L.rollover(s, tokyo('2026-12-13T05:00')); // 周日
  const ev = L.applyPenalty(s, tokyo('2026-12-14T05:00')); // 下周一
  const w = ev.find(e => /每周任务/.test(e.label));
  assert.ok(w);
  assert.equal(w.min, -60, '两项每周任务 × 30');
});

test('数据自检：正常的数据不动；坏掉的数字修好并说明修了哪些', () => {
  const now = Date.now(),
    s = L.initialState(now);
  const before = JSON.stringify(s);
  assert.deepEqual(L.repairState(s, now), []);
  assert.equal(JSON.stringify(s), before, '正常的数据一点都不改');
  s.bank = null;
  s.tickets = -3;
  s.money = 12.6;
  s.specials = undefined;
  s.settings.segMin = null;
  s.settings.pool = 'x';
  const fixed = L.repairState(s, now);
  assert.deepEqual(fixed.sort(), ['bank', 'money', 'settings.pool', 'settings.segMin', 'specials', 'tickets'].sort());
  assert.equal(s.bank, 0);
  assert.equal(s.tickets, 0);
  assert.equal(s.money, 13);
  assert.deepEqual(s.specials, []);
  assert.equal(s.settings.segMin, 30);
  assert.equal(s.settings.pool.length, 5);
  assert.equal(s.bank > -Infinity, true);
  const debt = L.initialState(now);
  debt.bank = -40;
  assert.deepEqual(L.repairState(debt, now), [], '欠账（负数余额）是正常的，不修');
});

test('出勤奖励：默认关闭；打开后发 tix 张券，流水标签不带课程名；规则改动要走生效时间的校验', () => {
  const st = L.initialState(Date.now());
  assert.deepEqual(L.attendRewardCfg(st.settings), { on: false, tix: 1 });
  assert.deepEqual(L.grantAttend(st), []);
  st.settings.attendReward = { on: true, tix: 2 };
  const t0 = st.tickets;
  const ev = L.grantAttend(st);
  assert.equal(st.tickets, t0 + 2);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].label, '出勤奖励');
  assert.ok(L.settingsError(Object.assign({}, st.settings, { attendReward: { on: true, tix: 0 } })));
  assert.ok(L.settingsError(Object.assign({}, st.settings, { attendReward: { on: true, tix: 21 } })));
  assert.ok(!L.settingsError(Object.assign({}, st.settings, { attendReward: { on: true, tix: 3 } })));
});

// ---------- 游戏时间兑换成零花钱 ----------
test('兑换：1 小时 100 日元，换 150 日元扣 90 分钟，钱算进每月上限', () => {
  const s = L.initialState(tokyo('2026-12-06T10:00'));
  s.settings.moneyOn = true;
  s.settings.moneyCapMonth = 3000;
  s.bank = 600;
  const r = L.exchangeMoney(s, 150);
  assert.deepEqual([r.yen, r.min, s.bank, s.money, s.moneyMonth.paid], [150, 90, 510, 150, 150]);
});
test('兑换：没打开零花钱、比例为 0、时间不够、超过上限、金额为 0、只有零花钱模式都不能换', () => {
  const mk = () => {
    const s = L.initialState(tokyo('2026-12-06T10:00'));
    s.settings.moneyOn = true;
    s.settings.moneyCapMonth = 3000;
    s.bank = 600;
    return s;
  };
  let s = mk();
  s.settings.moneyOn = false;
  assert.ok(L.exchangeMoney(s, 100).err);
  s = mk();
  s.settings.moneyRate = 0;
  assert.ok(L.exchangeMoney(s, 100).err);
  s = mk();
  s.bank = 30;
  assert.ok(L.exchangeMoney(s, 100).err);
  s = mk();
  s.moneyMonth = { key: s.today.key.slice(0, 7), paid: 2950 };
  const e = L.exchangeMoney(s, 100);
  assert.ok(e.err && e.room === 50);
  assert.equal(s.bank, 600);
  s = mk();
  assert.ok(L.exchangeMoney(s, 0).err);
  s = mk();
  s.settings.noGame = true;
  assert.ok(L.exchangeMoney(s, 100).err);
});
test('兑换：比例可以改，设置里的比例不能是负数', () => {
  const s = L.initialState(tokyo('2026-12-06T10:00'));
  s.settings.moneyOn = true;
  s.settings.moneyRate = 200;
  s.bank = 600;
  assert.equal(L.exchangeMoney(s, 100).min, 30);
  assert.ok(L.settingsError(Object.assign({}, L.defaultSettings(), { moneyRate: -5 })));
});

// ---------- 借零花钱 ----------
test('借钱：借到的钱进零花钱，不算进每月上限，不扣券和游戏时间', () => {
  const s = L.initialState(tokyo('2026-12-06T10:00'));
  s.settings.moneyOn = true;
  s.settings.moneyCapMonth = 3000;
  s.settings.moneyLoan = 1500;
  s.tickets = 2;
  s.bank = 100;
  const r = L.borrowMoney(s, 900);
  assert.equal(r.yen, 900);
  assert.deepEqual([s.money, s.debt, s.tickets, s.bank, L.moneyPaid(s)], [900, 900, 2, 100, 0]);
});
test('借钱：超过上限、已关闭、没打开零花钱、金额为 0 都不能借', () => {
  const mk = () => {
    const s = L.initialState(tokyo('2026-12-06T10:00'));
    s.settings.moneyOn = true;
    s.settings.moneyLoan = 1500;
    return s;
  };
  let s = mk();
  assert.ok(L.borrowMoney(s, 1600).err);
  L.borrowMoney(s, 1000);
  const e = L.borrowMoney(s, 600);
  assert.ok(e.err && e.room === 500);
  assert.equal(s.debt, 1000);
  s = mk();
  s.settings.moneyLoan = 0;
  assert.ok(L.borrowMoney(s, 100).err);
  s = mk();
  s.settings.moneyOn = false;
  assert.ok(L.borrowMoney(s, 100).err);
  s = mk();
  assert.ok(L.borrowMoney(s, 0).err);
  assert.ok(L.settingsError(Object.assign({}, L.defaultSettings(), { moneyLoan: -1 })));
});
test('借钱：之后进来的钱先还债（抽奖、任务奖励、兑换），整笔都算进每月上限，还完才进零花钱', () => {
  const s = L.initialState(tokyo('2026-12-06T10:00'));
  s.settings.moneyOn = true;
  s.settings.moneyCapMonth = 3000;
  s.settings.moneyLoan = 1500;
  s.bank = 600;
  L.borrowMoney(s, 500);
  // 任务奖励 300 日元：全部拿去还债
  const ev = [];
  const g = L.newSpecial(s, { items: [{ name: 'a', yen: 300 }] }, s.today.start || Date.now());
  const evs = L.completeSpecial(s, g.id, g.items[0].id, Date.now());
  assert.ok(evs.some(e => e.yen === 300) && evs.some(e => e.yen === -300));
  assert.deepEqual([s.money, s.debt, L.moneyPaid(s)], [500, 200, 300]);
  // 兑换 250 日元：先还剩下的 200，另外 50 进零花钱
  const x = L.exchangeMoney(s, 250);
  assert.deepEqual([x.yen, x.repaid, s.money, s.debt, L.moneyPaid(s)], [250, 200, 550, 0, 550]);
  assert.equal(ev.length, 0);
});
test('借钱：抽到日元也先还债', () => {
  const s = L.initialState(tokyo('2026-12-06T10:00'));
  s.settings.moneyOn = true;
  s.settings.moneyCapMonth = 3000;
  s.settings.moneyLoan = 1500;
  s.settings.critPct = 0;
  s.settings.pool = [
    { k: 'S', p: 100, m: 400, u: 'y' },
    { k: 'A', p: 0, m: 60 },
    { k: 'B', p: 0, m: 30 },
    { k: 'C', p: 0, m: 15 },
    { k: 'D', p: 0, m: 10 },
  ];
  s.tickets = 1;
  L.borrowMoney(s, 1000);
  const r = L.draw(s, () => 0);
  assert.deepEqual([r.got, r.repaid, s.money, s.debt], [400, 400, 1000, 600]);
});
