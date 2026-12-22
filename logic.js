/* 抽卡银行：纯逻辑（不碰页面），页面和测试共用 */
(function (root) {
  const DAY = 86400000;
  const GROUPS = [
    { id: 'daily', name: '每日', period: 'day' },
    { id: 'weekly', name: '每周', period: 'week' },
    { id: 'extra', name: '非必要', period: 'week' },
  ];

  // 一天从东京时间 4:00 开始；一周从周一 4:00 开始
  function dayKey(ms) {
    return new Date(ms + 5 * 3600e3).toISOString().slice(0, 10);
  }
  function weekKey(ms) {
    const d = new Date(ms + 5 * 3600e3);
    const dow = (d.getUTCDay() + 6) % 7;
    return new Date(d.getTime() - dow * DAY).toISOString().slice(0, 10);
  }
  function nextDayKey(ms) {
    return dayKey(ms + DAY);
  }
  function nextWeekKey(ms) {
    return weekKey(ms + 7 * DAY);
  }

  function defaultSettings() {
    return {
      segMin: 30,
      segReward: 0,
      segTickets: 1,
      segCap: 0,
      bankCapMin: 2880,
      startMin: 10,
      startTickets: 1,
      dailyTaskTickets: 0,
      dailyAllMin: 0,
      dailyAllTickets: 1,
      weeklyAllMin: 0,
      weeklyAllTickets: 5,
      tempTickets: 1,
      tempMinMin: 10,
      pityN: 10,
      critPct: 5,
      roundTo: 5,
      jackpot: { on: true, step: 2, maxX: 2 },
      pool: [
        { k: 'S', p: 2, m: 120 },
        { k: 'A', p: 8, m: 60 },
        { k: 'B', p: 20, m: 30 },
        { k: 'C', p: 30, m: 15 },
        { k: 'D', p: 40, m: 10 },
      ],
    };
  }

  function newTask(id, name, group, extra) {
    return Object.assign(
      {
        id,
        name,
        group,
        mode: 'up',
        downMin: 25,
        target: 1,
        threshold: 10,
        manual: false,
        startDate: null,
        endDate: null,
        totalSec: 0,
      },
      extra || {}
    );
  }

  function freshDay(key) {
    return { key, totalSec: 0, segs: 0, start: false, taskSec: {}, manual: {}, rewarded: {}, allBonus: false, tempReward: false };
  }
  function freshWeek(key) {
    return { key, taskSec: {}, manual: {}, bonus: false };
  }

  function initialState(now) {
    const names = [
      ['每日任务 A', 'daily'],
      ['每日任务 B', 'daily'],
      ['每周任务 A', 'weekly'],
      ['每周任务 B', 'weekly'],
      ['非必要任务 A', 'extra'],
    ];
    const st = {
      v: STATE_V,
      specials: [],
      scheduled: [],
      created: dayKey(now),
      bank: 55,
      tickets: 0,
      pity: 0,
      seq: names.length,
      tasks: names.map((n, i) => newTask('t' + (i + 1), n[0], n[1])),
      settings: defaultSettings(),
      timer: null,
      credit: { score: CREDIT_START, day: dayKey(now), prevBank: 55 },
      today: freshDay(dayKey(now)),
      week: freshWeek(weekKey(now)),
    };
    newSpecial(st, { items: [{ name: '完成一件今天想做的事', tix: 1 }] }, now);
    return st;
  }

  function groupOf(task) {
    return GROUPS.find(g => g.id === task.group) || GROUPS.find(g => g.id === 'extra');
  }

  function periodOf(state, task) {
    const p = groupOf(task).period;
    return p === 'day' ? state.today : p === 'week' ? state.week : null;
  }

  // 任务只在开始日期到结束日期之间算数（都不填就一直算）
  function isActive(state, task) {
    const today = state.today.key;
    return (!task.startDate || task.startDate <= today) && (!task.endDate || task.endDate >= today);
  }
  function isEnded(state, task) {
    return !!task.endDate && task.endDate < state.today.key;
  }

  function taskSec(state, task) {
    const per = periodOf(state, task);
    return per ? per.taskSec[task.id] || 0 : task.totalSec || 0;
  }

  function taskCount(state, task) {
    const per = periodOf(state, task);
    const target = Math.max(1, task.target || 1);
    if (!per) return 0;
    // 计数任务（有 goal）：记的是数量，每满 goal 个算完成一次；打勾任务：每勾一次算一次
    if (task.manual) return Math.min(target, task.goal > 0 ? Math.floor((per.manual[task.id] || 0) / task.goal) : per.manual[task.id] || 0);
    return Math.min(target, Math.floor(taskSec(state, task) / (Math.max(1, task.threshold) * 60)));
  }
  function taskDone(state, task) {
    return taskCount(state, task) >= Math.max(1, task.target || 1);
  }

  // ---------- 信用（借着玩）----------
  // 只看还款趋势：每天 4:00 换日时，按前一天结束时的余额加减分。掉得慢、涨得快；只限制借，不扣已经拿到的东西
  // 没欠 +3；欠着但比前一天少 +1；欠着没变少 -2；欠超过 3 小时再 -2；欠账还清的那天再 +10。分数 0–100，从 70 开始
  const CREDIT_START = 70;
  // 信用规则可以在设置里改（settings.credit）；没有设置时用默认值。三个预设：宽松 / 默认 / 严格
  const CREDIT_PRESETS = {
    loose: {
      borrow: true,
      useCredit: true,
      plusClear: 3,
      plusRepay: 2,
      minusStuck: 1,
      deepMin: 300,
      minusDeep: 1,
      clearBonus: 15,
      watchBelow: 40,
      pauseBelow: 20,
      watchLimit: 180,
      remindMin: 120,
    },
    normal: {
      borrow: true,
      useCredit: true,
      plusClear: 3,
      plusRepay: 1,
      minusStuck: 2,
      deepMin: 180,
      minusDeep: 2,
      clearBonus: 10,
      watchBelow: 50,
      pauseBelow: 30,
      watchLimit: 120,
      remindMin: 120,
    },
    strict: {
      borrow: true,
      useCredit: true,
      plusClear: 2,
      plusRepay: 1,
      minusStuck: 3,
      deepMin: 120,
      minusDeep: 3,
      clearBonus: 8,
      watchBelow: 60,
      pauseBelow: 40,
      watchLimit: 60,
      remindMin: 60,
    },
  };
  function creditCfg(state) {
    return Object.assign({}, CREDIT_PRESETS.normal, (state && state.settings && state.settings.credit) || {});
  }
  function creditError(c) {
    const nums = [
      'plusClear',
      'plusRepay',
      'minusStuck',
      'deepMin',
      'minusDeep',
      'clearBonus',
      'watchBelow',
      'pauseBelow',
      'watchLimit',
      'remindMin',
    ];
    if (nums.some(k => !Number.isFinite(c[k]) || c[k] < 0)) return '有一项数值为空或为负数，请检查。';
    if (!(c.pauseBelow < c.watchBelow && c.watchBelow <= 80)) return '「暂停借款」的分数要低于「注意」，「注意」最高 80。';
    if (c.remindMin < 10) return '提醒间隔至少 10 分钟。';
    return '';
  }
  function ensureCredit(state) {
    if (!state.credit || typeof state.credit.score !== 'number')
      state.credit = { score: CREDIT_START, day: state.today ? state.today.key : null, prevBank: state.bank || 0 };
    return state.credit;
  }
  function creditTier(score, cfg) {
    const k = cfg || CREDIT_PRESETS.normal;
    return score < k.pauseBelow ? 'paused' : score < k.watchBelow ? 'watch' : score >= 80 ? 'great' : 'good';
  }
  function creditDay(c, endBank, k) {
    let d = endBank >= 0 ? k.plusClear : endBank > c.prevBank ? k.plusRepay : -k.minusStuck;
    if (endBank < -k.deepMin) d -= k.minusDeep;
    if (c.prevBank < 0 && endBank >= 0) d += k.clearBonus;
    c.score = Math.max(0, Math.min(100, c.score + d));
    c.prevBank = endBank;
  }
  function updateCredit(state, now) {
    const c = ensureCredit(state),
      today = dayKey(now);
    if (!c.day) {
      c.day = today;
      c.prevBank = state.bank;
      return;
    }
    if (c.day >= today) return;
    const n = Math.min(7, Math.round((Date.parse(today) - Date.parse(c.day)) / DAY)); // 很多天没打开，最多补算 7 天
    const k = creditCfg(state);
    for (let i = 0; i < n; i++) creditDay(c, state.bank, k);
    c.day = today;
  }
  // 能不能借着玩：只在余额 <= 0 时才需要问
  function canBorrow(state) {
    const k = creditCfg(state);
    if (!k.borrow) return { ok: false, why: 'off' };
    if (!k.useCredit) return { ok: true };
    const tier = creditTier(ensureCredit(state).score, k);
    if (tier === 'paused') return { ok: false, why: 'paused' };
    if (tier === 'watch' && state.bank <= -k.watchLimit) return { ok: false, why: 'limit' };
    return { ok: true };
  }

  // 换日 / 换周：重置进度，然后执行到期的"准备生效"修改
  function rollover(state, now) {
    let changed = false;
    const dk = dayKey(now),
      wk = weekKey(now);
    if (state.today.key !== dk) updateCredit(state, now);
    if (state.today.key !== dk) {
      state.today = freshDay(dk);
      changed = true;
    }
    if (state.week.key !== wk) {
      state.week = freshWeek(wk);
      changed = true;
    }
    if (applyScheduled(state, now)) changed = true;
    return changed;
  }

  // ---------- 可选的惩罚（2.0.0-beta45 起，默认关闭）----------
  // settings.penalty = { on, perDaily, perWeekly, capDay, restPerWeek, since }
  // 每天换日时：前一天每少完成一项每日任务扣 perDaily（一天最多 capDay）；换周时：上周每少完成一项每周任务扣 perWeekly。
  // 单位：有游戏时间时是分钟（可以扣成欠账，之后的奖励先还账）；只有零花钱时是日元（最多扣到 0）。
  // 「今天休息」的日子不扣每日任务（每周最多 restPerWeek 天）。打开后的第一次换日只记下起点 since，不扣（打开当天不算）。
  // 只看 App 里记着的那一天：好几天没打开，中间那些天不会补扣。
  // 出勤奖励（2.0.0-beta52，默认关闭）：在出勤页当天把一节课标成出席时发 tix 张券。
  // 流水标签固定写「出勤奖励」，不带课程名：出勤的内容只留在本机，不会通过同步的流水带出去。
  const ATTEND_REWARD_DEFAULT = { on: false, tix: 1 };
  function attendRewardCfg(s) {
    return Object.assign({}, ATTEND_REWARD_DEFAULT, (s && s.attendReward) || {});
  }
  function grantAttend(state) {
    const c = attendRewardCfg(state.settings),
      ev = [];
    if (c.on && Number.isInteger(c.tix) && c.tix > 0) give(state, ev, '出勤奖励', 0, c.tix);
    return ev;
  }
  const PENALTY_DEFAULT = { on: false, perDaily: 10, perWeekly: 30, capDay: 30, restPerWeek: 1 };
  const PENALTY_DEFAULT_YEN = { perDaily: 30, perWeekly: 100, capDay: 100 };
  function penaltyCfg(state) {
    const p = state.settings.penalty;
    if (!p || !p.on) return { on: false };
    const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v)) : d);
    return {
      on: true,
      perDaily: num(p.perDaily, PENALTY_DEFAULT.perDaily),
      perWeekly: num(p.perWeekly, PENALTY_DEFAULT.perWeekly),
      capDay: num(p.capDay, PENALTY_DEFAULT.capDay),
      restPerWeek: num(p.restPerWeek, PENALTY_DEFAULT.restPerWeek),
      since: p.since || null,
      yen: !!state.settings.noGame,
    };
  }
  // 换日前调用（state.today 还是前一天）。会改 state，返回要记进流水的条目（时间固定在新一天的 4:00，两台设备算出来一样，同步时不会冲突）
  function applyPenalty(state, now) {
    const c = penaltyCfg(state),
      dk = dayKey(now),
      wk = weekKey(now);
    if (!c.on || state.today.key === dk) return [];
    if (!c.since) {
      state.settings = Object.assign({}, state.settings, { penalty: Object.assign({}, state.settings.penalty, { since: dk }) });
      return [];
    }
    const t = Date.parse(dk + 'T04:00:00+09:00'),
      ev = [],
      missed = g => state.tasks.filter(x => x.group === g && isActive(state, x) && !taskDone(state, x)).length;
    const take = (amount, label) => {
      if (!(amount > 0)) return;
      let got = amount;
      if (c.yen) {
        got = Math.min(amount, Math.max(0, state.money || 0));
        if (!got) return;
        state.money -= got;
      } else state.bank -= amount;
      ev.push({ t, a: 0, label, min: c.yen ? 0 : -got, tix: 0, yen: c.yen ? -got : 0 });
    };
    if (state.today.key >= c.since && !state.today.rest) {
      const n = missed('daily');
      take(Math.min(c.capDay, n * c.perDaily), '惩罚：每日任务少完成 ' + n + ' 项');
    }
    if (state.week.key !== wk && state.week.key >= weekKey(Date.parse(c.since + 'T04:00:00+09:00'))) {
      const n = missed('weekly');
      take(n * c.perWeekly, '惩罚：每周任务少完成 ' + n + ' 项');
    }
    return ev;
  }
  // 今天休息：这一天不扣每日任务。每周最多 restPerWeek 天
  function restLeft(state) {
    const c = penaltyCfg(state);
    return c.on ? Math.max(0, c.restPerWeek - (state.week.rests || 0)) : 0;
  }
  function takeRest(state) {
    if (state.today.rest || restLeft(state) <= 0) return false;
    state.today.rest = true;
    state.week.rests = (state.week.rests || 0) + 1;
    return true;
  }

  // ---------- 准备生效的修改（排队）----------
  // 每一条：{ id, at: 'YYYY-MM-DD'（那天 4:00 生效）, type, data, made }
  // type：settings / task-add / task-edit / task-del / sp-add / sp-edit / sp-del。可以排好几条，按日期先后执行
  const TASK_FIELDS = ['name', 'mode', 'downMin', 'manual', 'threshold', 'target', 'startDate', 'endDate', 'unit', 'goal'];
  function schedule(state, at, type, data, now) {
    if (!Array.isArray(state.scheduled)) state.scheduled = [];
    state.seq = (state.seq || 0) + 1;
    const q = { id: 'q' + state.seq, at, type, data: JSON.parse(JSON.stringify(data)), made: dayKey(now) };
    state.scheduled.push(q);
    return q;
  }
  function cancelScheduled(state, id) {
    state.scheduled = (state.scheduled || []).filter(q => q.id !== id);
  }
  function applyOne(state, q, now) {
    const d = q.data;
    if (q.type === 'settings')
      state.settings = d.patch
        ? Object.assign({}, state.settings, JSON.parse(JSON.stringify(d.patch)))
        : Object.assign({}, d.settings, keepOwn(state.settings));
    // 整份设置只来自设置页的「保存设置」：显示偏好（余额显示方式、叫法）和自己单独保存的板块（惩罚、借着玩与信用）
    // 不归它管，生效时保留现在的，不然排队以后再改的会被悄悄改回去
    else if (q.type === 'task-add') {
      state.seq = (state.seq || 0) + 1;
      state.tasks.push(newTask('t' + state.seq, d.name, d.group, pickFields(d)));
    } else if (q.type === 'task-edit') {
      const t = state.tasks.find(x => x.id === d.id);
      if (t) Object.assign(t, pickFields(d.fields));
    } else if (q.type === 'task-del') state.tasks = state.tasks.filter(x => x.id !== d.id);
    else if (q.type === 'sp-add') newSpecial(state, d.spec, now);
    else if (q.type === 'sp-edit') updateSpecial(state, d.gid, d.spec, now);
    else if (q.type === 'sp-del') state.specials = (state.specials || []).filter(x => x.id !== d.gid);
  }
  function pickFields(o) {
    const r = {};
    TASK_FIELDS.forEach(f => {
      if (o[f] !== undefined) r[f] = o[f];
    });
    return r;
  }
  const OWN_KEYS = ['bankShow', 'terms', 'penalty', 'credit', 'attendReward'];
  function keepOwn(cur) {
    const o = {};
    OWN_KEYS.forEach(k => {
      if (cur[k] !== undefined) o[k] = cur[k];
    });
    return o;
  }
  function applyScheduled(state, now) {
    const today = dayKey(now),
      list = state.scheduled || [];
    const due = list
      .filter(q => q.at <= today)
      .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : parseInt(a.id.slice(1), 10) - parseInt(b.id.slice(1), 10)));
    if (!due.length) return false;
    state.scheduled = list.filter(q => q.at > today);
    due.forEach(q => applyOne(state, q, now));
    return true;
  }

  function addStudy(state, taskId, sec) {
    if (sec <= 0) return;
    state.today.totalSec += sec;
    const t = state.tasks.find(x => x.id === taskId);
    if (!t) {
      const it = findSpecialItem(state, taskId);
      if (it) it.sec = (it.sec || 0) + sec;
      return;
    }
    const per = periodOf(state, t);
    if (per) per.taskSec[t.id] = (per.taskSec[t.id] || 0) + sec;
    else t.totalSec = (t.totalSec || 0) + sec;
  }

  // 余额上限（0 为不限）：还能再存多少分钟
  function bankRoom(state) {
    const cap = state.settings.bankCapMin || 0;
    return cap > 0 ? Math.max(0, cap - state.bank) : Infinity;
  }
  // 只有零花钱（不玩游戏）时，任务里写的「奖励分钟」按 1 分钟 = 5 日元发成零花钱（和奖池的平均价值差不多），不再进看不到的游戏余额
  const NO_GAME_YEN_PER_MIN = 5;
  function give(state, events, label, min, tix, yen) {
    if (state.settings.noGame && min > 0) {
      yen = (yen || 0) + min * NO_GAME_YEN_PER_MIN;
      min = 0;
    }
    min = Math.min(min, bankRoom(state));
    yen = Math.round(Math.min(yen || 0, moneyRoom(state))); // 直接给的钱也受每月上限限制；没打开零花钱时是 0
    if (!min && !tix && !yen) return;
    state.bank += min;
    state.tickets += tix;
    const repaid = yen ? moneyIn(state, yen) : 0;
    events.push(yen ? { label, min, tix, yen } : { label, min, tix });
    if (repaid) events.push({ label: '还借的钱', min: 0, tix: 0, yen: -repaid });
  }

  // 根据当前累计进度补发所有应得奖励（可重复调用，不会重复发）
  function settle(state) {
    const s = state.settings,
      d = state.today,
      w = state.week,
      ev = [];
    const raw = Math.floor(d.totalSec / (s.segMin * 60)),
      segs = s.segCap > 0 ? Math.min(s.segCap, raw) : raw;
    while (d.segs < segs) {
      d.segs++;
      give(state, ev, '专注满 ' + s.segMin + ' 分钟（今日第 ' + d.segs + ' 张时长券）', s.segReward, s.segTickets);
    }
    if (!d.start && d.totalSec >= s.startMin * 60) {
      d.start = true;
      give(state, ev, '启动奖：今天开始做事了', 0, s.startTickets);
    }

    const daily = state.tasks.filter(t => t.group === 'daily' && isActive(state, t));
    daily.forEach(t => {
      if (!d.rewarded[t.id] && taskDone(state, t)) {
        d.rewarded[t.id] = true;
        give(state, ev, '每日任务完成：' + t.name, 0, s.dailyTaskTickets);
      }
    });
    if (!d.allBonus && daily.length && daily.every(t => taskDone(state, t))) {
      d.allBonus = true;
      give(state, ev, '每日任务全部完成', s.dailyAllMin, s.dailyAllTickets || 0);
    }

    const weekly = state.tasks.filter(t => t.group === 'weekly' && isActive(state, t));
    if (!w.bonus && weekly.length && weekly.every(t => taskDone(state, t))) {
      w.bonus = true;
      give(state, ev, '每周任务全部完成', s.weeklyAllMin, s.weeklyAllTickets);
    }
    return ev;
  }

  // 自定义叫法：settings.terms = { play: '看剧', focus: '学习' }（空的就用默认的「游戏」「专注」）。返回错误文字或 null
  const TERM_DEFAULT = { play: '游戏', focus: '专注' };
  function termsError(t) {
    for (const k of Object.keys(TERM_DEFAULT)) {
      const v = (t && t[k]) || '';
      if (v.length > 4) return '叫法最多 4 个字。';
      if (/[<>&"'\s|｜]/.test(v)) return '叫法里不能有空格和符号。';
    }
    if (t && t.play && t.focus && t.play === t.focus) return '两个叫法不能一样。';
    return null;
  }
  // 打勾一次；计数任务一次记 n 个（最多记到「目标次数 × 每次多少」）
  function manualCheck(state, taskId, n) {
    const t = state.tasks.find(x => x.id === taskId);
    const per = t && periodOf(state, t);
    if (!t || !per || !t.manual) return [];
    const cap = Math.max(1, t.target) * (t.goal > 0 ? t.goal : 1),
      add = t.goal > 0 ? Math.max(1, Math.round(n || 1)) : 1;
    per.manual[t.id] = Math.min(cap, (per.manual[t.id] || 0) + add);
    return settle(state);
  }
  // 计数任务这一天（或这一周）记了多少个
  function countUnits(state, task) {
    const per = periodOf(state, task);
    return per ? per.manual[task.id] || 0 : 0;
  }

  function completeTemp(state, taskId) {
    const t = state.tasks.find(x => x.id === taskId),
      s = state.settings,
      ev = [];
    if (!t || t.group !== 'temp') return ev;
    if (!state.today.tempReward && (t.totalSec || 0) >= s.tempMinMin * 60) {
      state.today.tempReward = true;
      give(state, ev, '临时任务完成：' + t.name, 0, s.tempTickets);
    }
    state.tasks = state.tasks.filter(x => x.id !== taskId);
    return ev;
  }

  /* ---------- 零花钱（2.0.0-beta15）----------
     奖池里的每一档可以是「分钟」（默认）或「日元」（tier.u === 'y'）。日元只在打开零花钱后才会抽到；
     每月发出去的钱有上限（0 为不限），到了上限就只抽分钟的奖。零花钱不会变成负数，没有欠账。 */
  // 打开零花钱时的推荐奖池（2026-12-06 定）：只有传说（S）是日元，平均约 30 抽一次；其余是游戏时间，
  // 专注 1 小时平均约 50 分钟游戏 + 约 100 日元（算上暴击和保底；累积大奖打开时会再多一点）
  const RECOMMEND_MONEY_POOL = [
    { k: 'S', p: 3.5, m: 1000, u: 'y' },
    { k: 'A', p: 8, m: 60 },
    { k: 'B', p: 20, m: 30 },
    { k: 'C', p: 30, m: 20 },
    { k: 'D', p: 38.5, m: 12 },
  ];
  function moneyCfg(state) {
    const s = state.settings || {};
    return {
      on: !!s.moneyOn || !!s.noGame,
      noGame: !!s.noGame,
      cap: s.moneyCapMonth == null ? 3000 : Math.max(0, Math.round(Number(s.moneyCapMonth) || 0)),
      show: s.noGame || s.bankShow === 'money' ? 'money' : 'both',
      rate: s.moneyRate == null ? 100 : Math.max(0, Math.round(Number(s.moneyRate) || 0)),
      loan: s.moneyLoan == null ? 0 : Math.max(0, Math.round(Number(s.moneyLoan) || 0)),
    };
  }
  // ---------- 奖励方式：只有游戏时间 / 游戏时间 + 零花钱 / 只有零花钱（不玩游戏）----------
  // 只有零花钱时 settings.noGame = true：奖池全是日元，奖励里的「游戏分钟」都设成 0，界面上不出现游戏时间
  const RECOMMEND_NO_GAME_POOL = [
    { k: 'S', p: 2, m: 1000, u: 'y' },
    { k: 'A', p: 8, m: 300, u: 'y' },
    { k: 'B', p: 20, m: 100, u: 'y' },
    { k: 'C', p: 30, m: 50, u: 'y' },
    { k: 'D', p: 40, m: 30, u: 'y' },
  ];
  const rewardMode = s => (s.noGame ? 'money' : s.moneyOn ? 'mix' : 'time');
  // 换奖励方式：返回新的设置（不改传进来的）。方式没变就原样返回
  function withRewardMode(settings, mode) {
    const s = JSON.parse(JSON.stringify(settings));
    if (rewardMode(s) === mode) return s;
    const d = defaultSettings();
    if (mode === 'time') {
      s.moneyOn = false;
      delete s.noGame;
      s.pool = d.pool;
    } else if (mode === 'mix') {
      s.moneyOn = true;
      delete s.noGame;
      s.pool = JSON.parse(JSON.stringify(RECOMMEND_MONEY_POOL));
    } else {
      s.moneyOn = true;
      s.noGame = true;
      s.pool = JSON.parse(JSON.stringify(RECOMMEND_NO_GAME_POOL));
      ['segReward', 'dailyAllMin', 'weeklyAllMin'].forEach(k => (s[k] = 0));
    }
    if (mode !== 'time' && s.moneyCapMonth == null) s.moneyCapMonth = 3000;
    if (mode !== 'money' && rewardMode(settings) === 'money') ['dailyAllMin', 'weeklyAllMin', 'segReward'].forEach(k => (s[k] = d[k]));
    return s;
  }
  const monthKeyOf = state => String((state.today && state.today.key) || '').slice(0, 7);
  function moneyPaid(state) {
    const m = state.moneyMonth;
    return m && m.key === monthKeyOf(state) ? m.paid : 0;
  }
  // 这个月还能再发多少钱（没打开零花钱时是 0）
  function moneyRoom(state) {
    const c = moneyCfg(state);
    if (!c.on) return 0;
    return c.cap > 0 ? Math.max(0, c.cap - moneyPaid(state)) : Infinity;
  }
  function tierOk(state, t) {
    if (state.settings.noGame && t.u !== 'y') return false; // 不玩游戏：分钟档抽不到
    return t.u === 'y' ? moneyRoom(state) > 0 : bankRoom(state) > 0;
  }
  function canDraw(state) {
    if (!(state.tickets > 0)) return false;
    return state.settings.pool.reduce((a, t) => a + (tierOk(state, t) ? Number(t.p) || 0 : 0), 0) > 0;
  }
  // 游戏时间换零花钱：想换 yenWant 日元，按兑换比例扣游戏时间（向上取整到分钟）；换到的钱算进每月上限
  function exchangeMoney(state, yenWant) {
    const c = moneyCfg(state),
      y = Math.round(Number(yenWant));
    if (!c.on || c.noGame) return { err: '要先在设置里打开零花钱（并且有游戏时间）' };
    if (!(c.rate > 0)) return { err: '兑换已经关闭' };
    if (!(y > 0)) return { err: '请输入大于 0 的金额' };
    const room = moneyRoom(state);
    if (y > room) return { err: '这个月最多还能换 ' + room + ' 日元', room };
    const min = Math.ceil((y * 60) / c.rate);
    if (min > state.bank) return { err: '游戏时间不够，换 ' + y + ' 日元要 ' + min + ' 分钟', min };
    state.bank -= min;
    const repaid = moneyIn(state, y);
    return { yen: y, min, repaid };
  }
  // ---------- 借零花钱 ----------
  // settings.moneyLoan = 最多能借多少（0 为关闭）。state.debt 是现在借了多少。没有利息，也不扣券和游戏时间；之后进来的钱（抽到的、任务给的、兑换的）先还债。借来的钱不算进每月上限，还款时进来的钱照常算。
  function borrowMoney(state, amt) {
    const c = moneyCfg(state),
      y = Math.round(Number(amt)),
      debt = state.debt || 0;
    if (!c.on) return { err: '要先在设置里打开零花钱' };
    if (!(c.loan > 0)) return { err: '借钱已经关闭' };
    if (!(y > 0)) return { err: '请输入大于 0 的金额' };
    if (debt + y > c.loan) return { err: '最多还能借 ' + Math.max(0, c.loan - debt) + ' 日元', room: Math.max(0, c.loan - debt) };
    state.money = (state.money || 0) + y;
    state.debt = debt + y;
    return { yen: y };
  }
  // 进来一笔钱：先还债，剩下的才进零花钱；整笔都算进每月上限。返回还掉了多少
  function moneyIn(state, yen) {
    const repay = Math.min(yen, state.debt || 0);
    if (repay) state.debt -= repay;
    state.money = (state.money || 0) + yen - repay;
    state.moneyMonth = { key: monthKeyOf(state), paid: moneyPaid(state) + yen };
    return repay;
  }
  function spendMoney(state, yen) {
    const a = Math.max(0, Math.min(Math.round(yen), state.money || 0));
    state.money = (state.money || 0) - a;
    return a;
  }
  function draw(state, rng) {
    const s = state.settings,
      pool = s.pool;
    const ok = pool.map(t => tierOk(state, t)),
      sumP = pool.reduce((a, t, i) => a + (ok[i] ? Number(t.p) || 0 : 0), 0);
    if (state.tickets <= 0 || !(sumP > 0)) return null;
    let idx,
      pity = false;
    if (state.pity >= s.pityN - 1) {
      // 保底：第二档；这一档暂时不能发（比如钱发满了）就找最近的能发的
      const f = [1, 0].concat(pool.map((x, i) => i).slice(2)).find(i => i < pool.length && ok[i]);
      if (f !== undefined) {
        idx = f;
        pity = true;
      }
    }
    if (idx === undefined) {
      const r = rng() * sumP;
      let acc = 0;
      idx = -1;
      for (let i = 0; i < pool.length; i++) {
        if (!ok[i]) continue;
        acc += Number(pool[i].p) || 0;
        idx = i;
        if (r < acc) break;
      }
    }
    const crit = rng() * 100 < s.critPct,
      yen = pool[idx].u === 'y';
    state.pity = idx <= 1 ? 0 : state.pity + 1;
    // 累积大奖：第一档（S）的数量 = 基础 + 累积；抽中 S 后累积清零，没抽中就涨一点
    const jp = jackpotCfg(state),
      bonus = idx === 0 ? jackpotNow(state) : 0;
    if (jp.on) {
      state.jackpot = idx === 0 ? 0 : jackpotNext(state);
      state.jackpotU = topUnit(state);
    }
    const amt = (pool[idx].m + bonus) * (crit ? 2 : 1),
      got = Math.round(Math.min(amt, yen ? moneyRoom(state) : bankRoom(state)));
    state.tickets--;
    let repaid = 0;
    if (yen) repaid = moneyIn(state, got);
    else state.bank += got;
    return { k: pool[idx].k, idx, min: amt, got, crit, pity, unit: yen ? 'y' : 'min', jackpot: bonus, repaid };
  }
  // ---------- 累积大奖 ----------
  // settings.jackpot = { on, step, max }：每抽一次没中 S，S 赏多 step（S 是分钟档就是分钟，是日元档就按 step × 10 日元），最多加到 max 倍基础。
  // 没有这个字段 = 关闭（老数据不变，要自己在设置里打开）。state.jackpot 是现在累积的数量（和 S 档同一单位）
  const JACKPOT_DEFAULT = { on: true, step: 2, maxX: 2 };
  function jackpotCfg(state) {
    const j = state.settings.jackpot;
    if (!j || !j.on) return { on: false, step: 0, maxX: 1 };
    return { on: true, step: Math.max(0, Number(j.step) || 0), maxX: Math.max(1, Number(j.maxX) || 1) };
  }
  // S 档每次涨多少：分钟档按 step 分钟；日元档按 step × 10 日元
  function jackpotStep(state) {
    const j = jackpotCfg(state),
      top = state.settings.pool[0];
    return top && top.u === 'y' ? j.step * 10 : j.step;
  }
  function jackpotMaxAdd(state) {
    const j = jackpotCfg(state),
      top = state.settings.pool[0];
    return top ? Math.round(top.m * (j.maxX - 1)) : 0;
  }
  // 累积的数量记着单位（state.jackpotU：'min' 或 'y'）；传说档从分钟换成日元（或反过来）时，以前累积的不能直接拿来用，从 0 开始
  const topUnit = state => (state.settings.pool[0] && state.settings.pool[0].u === 'y' ? 'y' : 'min');
  function jackpotNow(state) {
    if (!jackpotCfg(state).on || (state.jackpotU || 'min') !== topUnit(state)) return 0;
    return Math.min(jackpotMaxAdd(state), Math.max(0, state.jackpot || 0));
  }
  function jackpotNext(state) {
    return Math.min(jackpotMaxAdd(state), jackpotNow(state) + jackpotStep(state));
  }
  function playCost(sec, roundTo) {
    return sec < 60 ? 0 : Math.ceil(sec / 60 / roundTo) * roundTo;
  }
  function spend(state, min) {
    const a = Math.max(0, Math.round(min));
    state.bank -= a;
    return a;
  } // 允许变成负数（欠账），之后的奖励先还账

  function elapsedSec(timer, now) {
    return Math.max(0, Math.floor((timer.acc + (timer.paused ? 0 : now - timer.startedAt)) / 1000));
  }

  function settingsError(s) {
    const sum = s.pool.reduce((a, b) => a + Number(b.p), 0);
    if (Math.abs(sum - 100) > 1e-9) return '各奖项概率加起来是 ' + sum + '%，需要正好 100%。';
    if (s.noGame && !s.pool.some(t => t.u === 'y' && Number(t.p) > 0)) return '只有零花钱时，奖池里至少要有一档是日元。';
    if (s.penalty && s.penalty.on)
      for (const k of ['perDaily', 'perWeekly', 'capDay', 'restPerWeek'])
        if (!(Number.isInteger(s.penalty[k]) && s.penalty[k] >= 0 && s.penalty[k] <= (k === 'restPerWeek' ? 7 : 100000)))
          return k === 'restPerWeek' ? '每周休息天数要在 0 到 7 之间。' : '惩罚的数值要是 0 或正整数。';
    if (s.attendReward && s.attendReward.on && !(Number.isInteger(s.attendReward.tix) && s.attendReward.tix >= 1 && s.attendReward.tix <= 20))
      return '出勤奖励的券数要在 1 到 20 之间。';
    if (s.jackpot && s.jackpot.on) {
      const j = s.jackpot;
      if (!Number.isInteger(j.step) || j.step < 0 || j.step > 60) return '累积大奖每抽涨的数量要在 0 到 60 之间。';
      if (!(j.maxX >= 1 && j.maxX <= 5)) return '累积大奖最多涨到原来的 1 到 5 倍。';
    }
    const nums = [
      'segMin',
      'segReward',
      'segTickets',
      'segCap',
      'bankCapMin',
      'startMin',
      'startTickets',
      'dailyTaskTickets',
      'dailyAllMin',
      'dailyAllTickets',
      'weeklyAllMin',
      'weeklyAllTickets',
      'tempTickets',
      'tempMinMin',
      'pityN',
      'critPct',
      'roundTo',
    ];
    for (const k of nums) if (!(Number.isFinite(s[k]) && s[k] >= 0)) return '有一项数值为空或为负数，请检查。';
    if (s.segMin < 1 || s.pityN < 2 || s.roundTo < 1 || s.startMin < 1)
      return '每段分钟数、启动分钟数、取整分钟数至少为 1，保底抽数至少为 2。';
    if (s.pool.some(x => !(x.p >= 0) || !(x.m >= 0))) return '奖项的概率和数量不能为负数。';
    if (s.moneyRate != null && !(Number.isFinite(s.moneyRate) && s.moneyRate >= 0 && s.moneyRate <= 100000))
      return '兑换比例要填 0 到 100000 的数字（0 为关闭兑换）。';
    if (s.moneyLoan != null && !(Number.isFinite(s.moneyLoan) && s.moneyLoan >= 0 && s.moneyLoan <= 100000))
      return '借钱的上限要填 0 到 100000 的数字（0 为关闭）。';
    if (s.moneyCapMonth != null && !(Number.isFinite(s.moneyCapMonth) && s.moneyCapMonth >= 0))
      return '每月零花钱上限要填 0 或以上的数字（0 为不限）。';
    return null;
  }

  // 旧数据升级到第 2 版规则：每 30 分钟只发 1 张券；每日任务全部完成才发 1 张券
  // 数据结构的版本号（state.v）。改数据结构时加一，并在 migrate() 里加升级步骤
  const STATE_V = 8;
  // 数据自检：打开 App、导入备份、从 GitHub 下载之后调用。数字变成「不是数字」、券变成负数、缺了列表这类问题就地修好，
  // 返回修了哪些（空数组 = 一切正常）。只修明显坏掉的值，不改正常的数据
  function repairState(state, now) {
    const fixed = [],
      d = defaultSettings();
    const num = (obj, k, def, min, label) => {
      const v = obj[k];
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        obj[k] = def;
        fixed.push(label || k);
      } else if (!Number.isInteger(v) || v < min) {
        obj[k] = Math.max(min, Math.round(v));
        fixed.push(label || k);
      }
    };
    num(state, 'bank', 0, -Infinity);
    num(state, 'tickets', 0, 0);
    num(state, 'pity', 0, 0);
    if ('money' in state) num(state, 'money', 0, 0);
    if ('debt' in state) num(state, 'debt', 0, 0);
    if ('jackpot' in state) num(state, 'jackpot', 0, 0);
    ['tasks', 'specials', 'scheduled'].forEach(k => {
      if (!Array.isArray(state[k])) {
        state[k] = [];
        fixed.push(k);
      }
    });
    if (!state.settings || typeof state.settings !== 'object') {
      state.settings = d;
      fixed.push('settings');
    }
    Object.keys(d).forEach(k => {
      if (typeof d[k] === 'number' && (typeof state.settings[k] !== 'number' || !Number.isFinite(state.settings[k]))) {
        state.settings[k] = d[k];
        fixed.push('settings.' + k);
      }
    });
    const pool = state.settings.pool;
    if (
      !Array.isArray(pool) ||
      pool.length !== d.pool.length ||
      pool.some(t => !t || !Number.isFinite(Number(t.p)) || !Number.isFinite(Number(t.m)))
    ) {
      state.settings.pool = d.pool;
      fixed.push('settings.pool');
    }
    if (!state.today || typeof state.today.key !== 'string') {
      state.today = freshDay(dayKey(now));
      fixed.push('today');
    }
    if (!state.week || typeof state.week.key !== 'string') {
      state.week = freshWeek(weekKey(now));
      fixed.push('week');
    }
    return fixed;
  }
  function migrate(state) {
    const v = state.v || 1;
    if (v >= STATE_V) return false;
    if (v < 7) migrateTo7(state, v);
    // 第 8 版：去掉日历（2.0.0-beta9 删掉的功能）留下的字段：任务的 slots、今天的 plan
    (state.tasks || []).forEach(t => delete t.slots);
    if (state.today) delete state.today.plan;
    (state.scheduled || []).forEach(q => {
      if (q.data && q.data.fields) delete q.data.fields.slots;
      if (q.data && q.type === 'task-add') delete q.data.slots;
    });
    state.v = STATE_V;
    return true;
  }
  function migrateTo7(state, v) {
    if (v < 6) migrateTo6(state, v);
    // 第 7 版：所有延后生效的修改改成排队；任务有开始 / 结束日期
    const now = Date.now();
    if (!Array.isArray(state.scheduled)) state.scheduled = [];
    if (state.pendingSettings) schedule(state, nextWeekKey(now), 'settings', { settings: state.pendingSettings }, now);
    delete state.pendingSettings;
    (state.tasks || []).forEach(t => {
      if (t.pending) {
        const p = t.pending;
        schedule(state, p.from || nextDayKey(now), 'task-edit', { id: t.id, fields: pickFields(p) }, now);
      }
      if (t.endAt) schedule(state, t.endAt, 'task-del', { id: t.id }, now);
      t.startDate = t.activeFrom && t.activeFrom > dayKey(now) ? t.activeFrom : t.startDate || null;
      if (t.endDate === undefined) t.endDate = null;
      delete t.pending;
      delete t.endAt;
      delete t.activeFrom;
    });
    state.v = 7;
  }
  function migrateTo6(state, v) {
    if (!Array.isArray(state.specials)) state.specials = []; // 第 5 版：特别任务
    // 第 6 版：临时任务并入特别任务（保留已学时间，奖励沿用原来的券数）
    const temps = (state.tasks || []).filter(t => t.group === 'temp');
    temps.forEach(t =>
      newSpecial(
        state,
        { items: [{ name: t.name, tix: (state.settings && state.settings.tempTickets) || 1, sec: t.totalSec || 0 }] },
        Date.now()
      )
    );
    state.tasks = (state.tasks || []).filter(t => t.group !== 'temp');
    if (state.timer && temps.some(t => t.id === state.timer.taskId)) {
      const g = state.specials[state.specials.length - temps.length + temps.findIndex(t => t.id === state.timer.taskId)];
      state.timer.taskId = g.items[0].id;
    }
    if (v >= 4) {
      state.v = 6;
      return;
    }
    [state.settings, state.pendingSettings].forEach(s => {
      if (!s) return;
      if (v < 2) {
        s.segReward = 0;
        s.dailyTaskTickets = 0;
        s.dailyAllMin = 0;
        s.dailyAllTickets = 1;
      }
      if (v < 3) {
        s.weeklyAllMin = 0;
        s.weeklyAllTickets = 5;
      } // 第 3 版：每周全清改为 5 张券
      s.segCap = 0;
      s.bankCapMin = 2880; // 第 4 版：时长券不设上限，余额最多 48 小时
    });
    state.v = 6;
  }

  // ---------- 特别任务：自己设的一次性任务，手动确认完成后直接发奖励 ----------
  // 结构：{ id, name, date|null, bonusMin, bonusTix, bonusDone, created, items: [{ id, name, min, tix, cond, done, doneAt }] }
  // ---------- 进度型特别任务（一本书、一门课）----------
  // mode 'count'：按数量（页、题），每 step 个单位一格，每格奖励 stepMin / stepTix；marks 是章节，读到 at 时额外奖励
  // mode 'items'：按条目（第几章、第几节课），每一条单独打勾领奖励
  // date 是开始日期，due 是截止日期（只用来显示，过了不扣东西、不消失）；hist 记下每次进度和时间
  function isProgress(g) {
    return !!g && g.kind === 'progress';
  }
  function progCells(g) {
    return g.mode === 'count' ? Math.ceil(g.total / Math.max(1, g.step)) : g.items.length;
  }
  function progReached(g, cur) {
    return cur >= g.total ? progCells(g) : Math.floor(cur / Math.max(1, g.step));
  }
  function progDone(g) {
    return g.mode === 'count' ? g.cur >= g.total : g.items.length > 0 && g.items.every(x => x.done);
  }
  function progFields(g, spec) {
    g.name = spec.name || '';
    g.unit = spec.unit || (g.mode === 'count' ? '页' : '');
    g.total = Math.max(1, Math.round(spec.total || 1));
    g.step = Math.max(1, Math.round(spec.step || 1));
    g.stepMin = spec.stepMin || 0;
    g.stepTix = spec.stepTix || 0;
    g.stepYen = spec.stepYen || 0;
    g.bonusMin = spec.bonusMin || 0;
    g.bonusTix = spec.bonusTix || 0;
    g.bonusYen = spec.bonusYen || 0;
    g.date = spec.date || null;
    g.due = spec.due || null;
  }
  function newProgress(state, spec, now) {
    if (!Array.isArray(state.specials)) state.specials = [];
    state.seq = (state.seq || 0) + 1;
    const g = {
      id: 's' + state.seq,
      kind: 'progress',
      mode: spec.mode === 'items' ? 'items' : 'count',
      cur: 0,
      paid: 0,
      marks: [],
      items: [],
      hist: [],
      bonusDone: false,
      created: dayKey(now),
      doneAt: null,
      repeat: null,
    };
    progFields(g, spec);
    let n = 0;
    (spec.marks || []).forEach(m => {
      n++;
      g.marks.push({ id: g.id + '-m' + n, name: m.name, at: Math.round(m.at), min: m.min || 0, tix: m.tix || 0, doneAt: null });
    });
    (spec.items || []).forEach(it => {
      n++;
      g.items.push({
        id: g.id + '-' + n,
        name: it.name,
        note: it.note || '',
        min: it.min || 0,
        tix: it.tix || 0,
        yen: it.yen || 0,
        done: false,
        doneAt: null,
      });
    });
    g.marks.sort((a, b) => a.at - b.at);
    state.specials.push(g);
    return g;
  }
  function updateProgress(g, spec) {
    progFields(g, spec);
    let n = [...g.marks, ...g.items].reduce((a, x) => Math.max(a, parseInt(String(x.id).split(/-m?/).pop(), 10) || 0), 0);
    g.marks = (spec.marks || [])
      .map(m => {
        const o = m.id && g.marks.find(x => x.id === m.id);
        if (o) {
          o.name = m.name;
          o.at = Math.round(m.at);
          o.min = m.min || 0;
          o.tix = m.tix || 0;
          return o;
        }
        n++;
        return { id: g.id + '-m' + n, name: m.name, at: Math.round(m.at), min: m.min || 0, tix: m.tix || 0, doneAt: null };
      })
      .sort((a, b) => a.at - b.at);
    if (g.mode === 'items')
      g.items = (spec.items || []).map(it => {
        const o = it.id && g.items.find(x => x.id === it.id);
        if (o) {
          o.name = it.name;
          o.note = it.note || '';
          o.min = it.min || 0;
          o.tix = it.tix || 0;
          o.yen = it.yen || 0;
          return o;
        }
        n++;
        return {
          id: g.id + '-' + n,
          name: it.name,
          note: it.note || '',
          min: it.min || 0,
          tix: it.tix || 0,
          yen: it.yen || 0,
          done: false,
          doneAt: null,
        };
      });
    if (g.mode === 'count') {
      g.cur = Math.min(g.cur, g.total);
      g.paid = Math.min(g.paid, progReached(g, g.cur));
    }
    if (!progDone(g)) g.doneAt = null;
    else if (!g.doneAt) g.doneAt = Date.now();
    return g;
  }
  // 按数量：进度推到 to（只能往前），把中间跨过的格子、章节奖励一起发
  function progressAdvance(state, gid, to, now) {
    const ev = [],
      g = (state.specials || []).find(x => x.id === gid);
    if (!isProgress(g) || g.mode !== 'count') return ev;
    to = Math.max(0, Math.min(g.total, Math.round(to)));
    if (to <= g.cur) return ev;
    const reached = progReached(g, to),
      k = reached - g.paid;
    if (k > 0)
      give(state, ev, '特别任务：' + g.name + ' ' + to + '/' + g.total + g.unit, k * g.stepMin, k * g.stepTix, k * (g.stepYen || 0));
    g.paid = Math.max(g.paid, reached);
    g.marks.forEach(m => {
      if (!m.doneAt && m.at <= to) {
        m.doneAt = now;
        give(state, ev, '特别任务：' + g.name + ' · ' + m.name, m.min, m.tix);
      }
    });
    g.cur = to;
    (g.hist = g.hist || []).push({ t: now, to });
    progFinish(state, g, ev, now);
    return ev;
  }
  // 按条目：勾掉一条
  function progressTick(state, gid, iid, now) {
    const ev = [],
      g = (state.specials || []).find(x => x.id === gid);
    if (!isProgress(g) || g.mode !== 'items') return ev;
    const it = g.items.find(x => x.id === iid);
    if (!it || it.done) return ev;
    it.done = true;
    it.doneAt = now;
    give(state, ev, '特别任务：' + g.name + ' · ' + it.name, it.min, it.tix, it.yen);
    progFinish(state, g, ev, now);
    return ev;
  }
  // 长期任务每天推进了多少：按数量的用 hist（每次记进度的 { t, to }），按条目的用每一项的 doneAt。返回 [{ day, n }]，日期从早到晚
  function progTimeline(g) {
    const by = {};
    if (g.mode === 'count') {
      let prev = 0;
      (g.hist || [])
        .slice()
        .sort((a, b) => a.t - b.t)
        .forEach(h => {
          const n = h.to - prev;
          prev = Math.max(prev, h.to);
          if (n > 0) by[dayKey(h.t)] = (by[dayKey(h.t)] || 0) + n;
        });
    } else
      (g.items || []).forEach(x => {
        if (x.done && x.doneAt) by[dayKey(x.doneAt)] = (by[dayKey(x.doneAt)] || 0) + 1;
      });
    return Object.keys(by)
      .sort()
      .map(day => ({ day, n: by[day] }));
  }
  // ---------- 心愿单（零花钱）：想买的东西和价格，攒够了就能「买了」（从零花钱里扣，记进流水）----------
  const WISH_MAX = 20;
  function addWish(state, name, price) {
    name = String(name || '')
      .trim()
      .slice(0, 40);
    price = Math.round(Number(price));
    if (!name || !(price > 0)) return null;
    if (!Array.isArray(state.wishes)) state.wishes = [];
    if (state.wishes.filter(w => !w.doneAt).length >= WISH_MAX) return null;
    state.seq = (state.seq || 0) + 1;
    const w = { id: 'w' + state.seq, name, price, doneAt: null };
    state.wishes.push(w);
    return w;
  }
  function removeWish(state, id) {
    state.wishes = (state.wishes || []).filter(w => w.id !== id);
  }
  // 买了：钱够才扣，返回扣掉的日元（不够返回 0，什么都不改）
  function buyWish(state, id, now) {
    const w = (state.wishes || []).find(x => x.id === id);
    if (!w || w.doneAt || (state.money || 0) < w.price) return 0;
    const a = spendMoney(state, w.price);
    w.doneAt = now;
    return a;
  }
  // ---------- 流水修正：记错了的一笔，事后改成正确的数量 ----------
  // 不改原来那一笔，而是另记一笔「修正：…」，数量是差值。d = { min, tix, yen }（差值）。返回错误文字或 null
  function fixError(state, d) {
    if (![d.min, d.tix, d.yen].every(x => Number.isInteger(x))) return '请填整数。';
    if (!d.min && !d.tix && !d.yen) return '数量和原来一样，不用修正。';
    if (state.tickets + d.tix < 0) return '抽奖券不够扣（可能已经用掉了）。';
    if ((state.money || 0) + d.yen < 0) return '零花钱不够扣（可能已经花掉了）。';
    return null;
  }
  function applyFix(state, d) {
    const err = fixError(state, d);
    if (err) return err;
    state.bank += d.min;
    state.tickets += d.tix;
    if (d.yen) state.money = (state.money || 0) + d.yen;
    return null;
  }
  function progFinish(state, g, ev, now) {
    if (!progDone(g) || g.doneAt) return;
    g.doneAt = now;
    if (!g.bonusDone && (g.bonusMin || g.bonusTix || g.bonusYen)) {
      g.bonusDone = true;
      give(state, ev, '特别任务全部完成：' + g.name, g.bonusMin, g.bonusTix, g.bonusYen);
    }
  }
  // 还剩几项（用来显示"还剩 N 项"）：进度任务没完成算 1 项

  // ---------- 步骤清单、难度档位 ----------
  const TIERS = { 小: 1, 中: 2, 大: 3, BOSS: 5 }; // 难度档位对应的抽奖券数
  const STEP_MAX = 12;
  // 把步骤名字列表合进任务项：同名的步骤保留原来的勾选状态；没有步骤就不留 steps 字段
  function withSteps(item, names, old) {
    const list = (names || [])
      .map(x => String(x == null ? '' : x.name != null ? x.name : x).trim())
      .filter(Boolean)
      .slice(0, STEP_MAX);
    if (!list.length) {
      delete item.steps;
      return item;
    }
    item.steps = list.map(n => {
      const o = (old || []).find(q => q.name === n);
      return o || { name: n, done: false, doneDay: null };
    });
    return item;
  }
  function stepDone(g, st, now) {
    return perDay(g) ? st.doneDay === dayKey(now) : !!st.done;
  }
  function stepsLeft(g, it, now) {
    return (it.steps || []).filter(st => !stepDone(g, st, now)).length;
  }
  // 勾选 / 取消勾选一个步骤；任务项已经完成、或还没到开始日期，不能再改
  function toggleStep(state, gid, iid, idx, now) {
    const g = (state.specials || []).find(x => x.id === gid);
    if (!g) return false;
    const it = g.items.find(x => x.id === iid),
      st = it && it.steps && it.steps[idx];
    if (!st || specialDone(g, it, now) || !specialStarted(g, now)) return false;
    if (stepDone(g, st, now)) {
      st.done = false;
      st.doneDay = null;
    } else if (perDay(g)) st.doneDay = dayKey(now);
    else st.done = true;
    return true;
  }
  /* ---------- 时间写法（导入文字里的「9:00」「9:00-10:30」）----------
     App 里不排时间（时间安排放在作者自己的日历里），这里只用来认出这类文字、
     以及给「今日限时」的截止时间排序。一天从 4:00 开始，所以"分钟数"都是从当天 4:00 算起的 0..1439。 */
  const DAY0 = 4 * 60;
  const CAL_DEF_DUR = 60,
    CAL_MIN_DUR = 5,
    CAL_MAX_DUR = 600;
  function hmToMin(x) {
    const m = /^(\d{1,2})[:：](\d{2})$/.exec(String(x == null ? '' : x).trim());
    if (!m || +m[1] > 23 || +m[2] > 59) return null;
    return (+m[1] * 60 + +m[2] - DAY0 + 1440) % 1440;
  }
  function minToHm(v) {
    const t = ((((Math.round(v) % 1440) + 1440) % 1440) + DAY0) % 1440;
    return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
  }
  const hmNorm = x => {
    const v = hmToMin(x);
    return v === null ? '' : minToHm(v);
  };
  const calDur = v => Math.max(CAL_MIN_DUR, Math.min(CAL_MAX_DUR, Math.round(+v || CAL_DEF_DUR)));

  function newSpecial(state, spec, now) {
    if (spec.kind === 'progress') return newProgress(state, spec, now);
    state.seq = (state.seq || 0) + 1;
    const g = {
      id: 's' + state.seq,
      name: spec.name || '',
      date: spec.date || null,
      repeat: spec.repeat || null,
      bonusMin: spec.bonusMin || 0,
      bonusTix: spec.bonusTix || 0,
      bonusYen: spec.bonusYen || 0,
      bonusDone: false,
      bonusDay: null,
      created: dayKey(now),
      items: [],
    };
    if (spec.dueTime && /^\d{2}:\d{2}$/.test(spec.dueTime) && !g.repeat) {
      g.dueTime = spec.dueTime;
      if (!g.date) g.date = dayKey(now);
    }
    if (g.repeat === 'gap') {
      g.gapDays = spec.gapDays || 3;
      g.gapMin = spec.gapMin || 0;
      g.gapTix = spec.gapTix || 0;
      g.lastDay = null;
    }
    spec.items.forEach((it, i) =>
      g.items.push(
        withSteps(
          {
            id: g.id + '-' + (i + 1),
            name: it.name,
            min: it.min || 0,
            tix: it.tix || 0,
            yen: it.yen || 0,
            cond: it.cond || '',
            sec: it.sec || 0,
            done: false,
            doneAt: null,
          },
          it.steps,
          null
        )
      )
    );
    if (!Array.isArray(state.specials)) state.specials = [];
    state.specials.push(g);
    return g;
  }
  // 显示规则：有日期的显示到当天结束；没日期的显示到全部完成后的那一天结束。过期不扣任何东西
  function findSpecialItem(state, id) {
    for (const g of state.specials || []) {
      const it = g.items.find(x => x.id === id);
      if (it) return it;
    }
    return null;
  }
  // 每天重复的特别任务：date 表示从哪天开始，完成状态按天记（doneDay），第二天自动重新出现
  // 重复类特别任务有两种：'daily' 每天一次；'gap' 也是每天最多一次，但奖励按"距上次完成隔了几天"分档：在 gapDays 天之内再次完成拿高档，超过了拿基本档
  function perDay(g) {
    return g.repeat === 'daily' || g.repeat === 'gap';
  }
  function specialDone(g, it, now) {
    return perDay(g) ? it.doneDay === dayKey(now) : !!it.done;
  }
  function specialStarted(g, now) {
    return (!perDay(g) && !isProgress(g)) || !g.date || g.date <= dayKey(now);
  }
  function specialVisible(g, now) {
    if (isProgress(g)) return true; // 长期任务做完后继续显示，直到自己删除
    const today = dayKey(now);
    if (perDay(g)) return true;
    if (g.date) return g.date >= today;
    if (!g.items.every(x => x.done)) return true;
    const last = Math.max(...g.items.map(x => x.doneAt || 0));
    return dayKey(last) >= today;
  }
  // 只记录时间（不发奖、不算进今天的专注时间）：按条目的进度任务记在条目上，按数量的记在任务上
  function recordSec(state, id, sec) {
    if (!(sec > 0)) return;
    const it = findSpecialItem(state, id);
    if (it) {
      it.sec = (it.sec || 0) + sec;
      return;
    }
    const g = (state.specials || []).find(x => x.id === id && isProgress(x));
    if (g) g.sec = (g.sec || 0) + sec;
  }
  // 一个进度任务一共记了多少秒
  function progSec(g) {
    return (g.sec || 0) + (g.items || []).reduce((a, x) => a + (x.sec || 0), 0);
  }
  // 距上次完成过了几天；还没完成过返回 null
  function specialGap(g, now) {
    if (!g.lastDay) return null;
    return Math.round((Date.parse(dayKey(now)) - Date.parse(g.lastDay)) / DAY);
  }
  // 这一次完成能拿到的奖励：'gap' 任务里，距上次不超过 gapDays 天（或第一次）拿高档，否则拿基本档
  function specialReward(g, it, now) {
    if (g.repeat === 'gap') {
      const gap = specialGap(g, now);
      if (gap === null || gap <= (g.gapDays || 0)) return { min: g.gapMin || 0, tix: g.gapTix || 0, yen: 0 };
    }
    return { min: it.min || 0, tix: it.tix || 0, yen: it.yen || 0 };
  }
  // ---------- 限时任务：给当天的特别任务定一个截止时间，赶在这之前完成多拿 1 张抽奖券（过了时间照样能完成，只是没有这张，不扣任何东西）----------
  const ONTIME_TIX = 1;
  function isLimited(g) {
    return !isProgress(g) && !!g.dueTime && !g.repeat;
  }
  // 截止时刻（毫秒）：一天从凌晨 4 点开始，所以 0:00 到 3:59 的截止时间算在这一天的"夜里"，也就是日历上的第二天
  function dueMs(g) {
    if (!g.dueTime || !g.date) return null;
    const h = +g.dueTime.slice(0, 2),
      m = +g.dueTime.slice(3, 5);
    return Date.parse(g.date + 'T00:00:00Z') - 9 * 3600e3 + (h * 60 + m + (h < 4 ? 1440 : 0)) * 60e3;
  }
  function completeSpecial(state, gid, iid, now) {
    const ev = [],
      g = (state.specials || []).find(x => x.id === gid);
    if (!g) return ev;
    const it = g.items.find(x => x.id === iid);
    if (!it || specialDone(g, it, now) || !specialStarted(g, now) || stepsLeft(g, it, now) > 0) return ev;
    const r = specialReward(g, it, now);
    if (perDay(g)) it.doneDay = dayKey(now);
    else it.done = true;
    if (g.repeat === 'gap') g.lastDay = dayKey(now);
    it.doneAt = now;
    give(state, ev, '特别任务：' + it.name, r.min, r.tix, r.yen);
    if (isLimited(g) && now <= dueMs(g)) give(state, ev, '准时奖：' + it.name, 0, ONTIME_TIX);
    const bonusTaken = perDay(g) ? g.bonusDay === dayKey(now) : g.bonusDone;
    if (g.items.length > 1 && !bonusTaken && g.items.every(x => specialDone(g, x, now)) && (g.bonusMin || g.bonusTix || g.bonusYen)) {
      if (perDay(g)) g.bonusDay = dayKey(now);
      else g.bonusDone = true;
      give(state, ev, '特别任务全部完成' + (g.name ? '：' + g.name : ''), g.bonusMin, g.bonusTix, g.bonusYen);
    }
    return ev;
  }

  // 修改已建好的特别任务：保留每一项的编号、完成状态、已学时间；新增的项给新编号
  function updateSpecial(state, gid, spec, now) {
    const g = (state.specials || []).find(x => x.id === gid);
    if (!g) return null;
    if (isProgress(g)) return updateProgress(g, spec);
    const wasPer = perDay(g),
      today = dayKey(now),
      old = g.items;
    g.name = spec.name || '';
    g.date = spec.date || null;
    g.repeat = spec.repeat || null;
    g.bonusMin = spec.bonusMin || 0;
    g.bonusTix = spec.bonusTix || 0;
    g.bonusYen = spec.bonusYen || 0;
    if (spec.dueTime && /^\d{2}:\d{2}$/.test(spec.dueTime) && !g.repeat) {
      g.dueTime = spec.dueTime;
      if (!g.date) g.date = dayKey(now);
    } else delete g.dueTime;
    if (g.repeat === 'gap') {
      g.gapDays = spec.gapDays || 3;
      g.gapMin = spec.gapMin || 0;
      g.gapTix = spec.gapTix || 0;
      if (!g.lastDay) g.lastDay = null;
    }
    let n = old.reduce((a, x) => Math.max(a, parseInt(String(x.id).split('-').pop(), 10) || 0), 0);
    g.items = spec.items.map(it => {
      const o = it.id && old.find(x => x.id === it.id);
      if (o) {
        o.name = it.name;
        o.min = it.min || 0;
        o.tix = it.tix || 0;
        o.yen = it.yen || 0;
        o.cond = it.cond || '';
        return withSteps(o, it.steps, o.steps);
      }
      n++;
      return withSteps(
        {
          id: g.id + '-' + n,
          name: it.name,
          min: it.min || 0,
          tix: it.tix || 0,
          yen: it.yen || 0,
          cond: it.cond || '',
          sec: 0,
          done: false,
          doneAt: null,
        },
        it.steps,
        null
      );
    });
    const nowPer = perDay(g);
    g.items.forEach(o => {
      if (nowPer && !wasPer && o.done && o.doneAt) o.doneDay = dayKey(o.doneAt);
      if (!nowPer && wasPer && o.doneDay === today) o.done = true;
    });
    return g;
  }

  // ---------- 批量导入任务（AI 写好一段文字，粘贴进来）----------
  // 每行一个任务：分组｜名称｜选项｜选项……。分组：每日 / 每周 / 非必要。
  // 选项：正计时、倒计时25、番茄钟、手动、满10分钟、每天2次、每周3次、开始2026-12-10、结束2026-12-31
  const IMPORT_GROUPS = {
    每日: 'daily',
    每天: 'daily',
    daily: 'daily',
    每周: 'weekly',
    weekly: 'weekly',
    非必要: 'extra',
    extra: 'extra',
    特别: 'special',
    特别任务: 'special',
    special: 'special',
    限时: 'limited',
    限时任务: 'limited',
    安排: 'plan',
    长期: 'long',
    长期任务: 'long',
    进度: 'long',
  };
  const GROUP_CAP = 6; // 每日、每周任务各最多 6 个（和手动添加时的限制一致）
  function validDate(s) {
    const d = new Date(s + 'T00:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === s;
  }
  // 日期可以写 2026-12-05、12-05、12月5日，或者 今天、明天、后天（按 App 里的"今天"算）
  function importDate(x, todayKey) {
    if (!x || !todayKey) return null;
    const add = n => new Date(Date.parse(todayKey + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
    if (x === '今天') return todayKey;
    if (x === '明天') return add(1);
    if (x === '后天') return add(2);
    if (/^\d{4}-\d{2}-\d{2}$/.test(x)) return validDate(x) ? x : null;
    const m = x.match(/^(\d{1,2})[-\/月](\d{1,2})日?$/);
    if (!m) return null;
    const pad = n => String(n).padStart(2, '0');
    let y = +todayKey.slice(0, 4),
      d = y + '-' + pad(m[1]) + '-' + pad(m[2]);
    if (!validDate(d)) return null;
    if (d < todayKey) {
      y++;
      d = y + '-' + pad(m[1]) + '-' + pad(m[2]);
    }
    return validDate(d) ? d : null;
  }
  function parseTaskImport(text, state, now) {
    const progs = [],
      items = [],
      specials = [],
      errors = [],
      skipped = [],
      used = {},
      names = {},
      spByKey = {},
      today = (state.today && state.today.key) || '';
    const moneyOn = !!(state.settings && state.settings.moneyOn);
    const plans = []; // 带时间的安排：只数一下，界面里提示「已忽略」
    // 今天的时间：「时间9:00-10:30」「时间9:00」（默认 1 小时）「时长90分钟」。返回 { at, dur } / { dur } / null
    function timeOpt(k) {
      let m;
      if ((m = k.match(/^(?:时间)?(\d{1,2}[:：]\d{2})(?:[-~～－—–至到](\d{1,2}[:：]\d{2}))?$/))) {
        const at = hmNorm(m[1]),
          a0 = hmToMin(at);
        if (!at) return { bad: m[1] };
        let dur = CAL_DEF_DUR;
        if (m[2]) {
          const b0 = hmToMin(m[2]);
          if (b0 === null) return { bad: m[2] };
          dur = b0 > a0 ? b0 - a0 : b0 + 1440 - a0;
          if (dur > CAL_MAX_DUR) return { bad: m[1] + '-' + m[2] };
        }
        return { at, dur, ranged: !!m[2] };
      }
      if ((m = k.match(/^(?:时长|用时)(\d+)(分钟|分|min)?$/))) return { dur: calDur(+m[1]) };
      return null;
    }
    GROUPS.forEach(g => {
      const cur = (state.tasks || []).filter(x => x.group === g.id && !isEnded(state, x));
      used[g.id] = cur.length + (state.scheduled || []).filter(q => q.type === 'task-add' && q.data.group === g.id).length;
      names[g.id] = new Set(cur.map(x => x.name));
    });

    // 特别任务：特别｜名称｜2券｜奖励30分钟｜日期2026-12-02｜每天｜条件……｜组名……｜全部完成奖2券
    // 没有「组名」的行各自成一组；组名相同的行放进同一组。没写奖励时按 1 张抽奖券。
    function parseSpecialLine(parts, name, n, bad, limited) {
      const it = { name, min: 0, tix: 0, cond: '' };
      let gname = '',
        date = null,
        start = null,
        repeat = null,
        bMin = 0,
        bTix = 0,
        m,
        dueTime = null,
        tm;
      const ignored = [],
        plan = {};
      let yenN = 0,
        bYen = 0;
      for (const o of parts.slice(2)) {
        const k = o.replace(/\s+/g, '');
        if (!k) continue;
        if ((m = k.match(/^(\d+)(张)?(抽奖)?券$/))) {
          it.tix = +m[1];
          if (it.tix < 1 || it.tix > 99) return bad('抽奖券要在 1 到 99 张之间');
        } else if ((m = k.match(/^奖励(\d+)(分钟|分)?$/))) {
          it.min = +m[1];
          if (it.min < 1 || it.min > 999) return bad('奖励的分钟数要在 1 到 999 之间');
        } else if ((m = o.match(/^\s*条件\s*[:：]?\s*(.+)$/))) {
          it.cond = m[1].trim();
          if (it.cond.length > 60) return bad('条件太长了（最多 60 个字）');
        } else if ((m = o.match(/^\s*(组名|组)\s*[:：]?\s*(.+)$/))) gname = m[2].trim();
        else if ((m = k.match(/^全部完成再?奖(励)?(\d+)(张)?(抽奖)?(券|分钟|分)$/))) {
          if (/券$/.test(k)) bTix = +m[2];
          else bMin = +m[2];
          if (+m[2] < 1 || +m[2] > 999) return bad('全部完成的奖励要在 1 到 999 之间');
        } else if ((m = k.match(/^全部完成再?奖(励)?(\d+)(日元|円|元|yen)$/i))) {
          if (!moneyOn) return bad('要先在设置里打开零花钱，才能奖励日元');
          bYen = +m[2];
          if (bYen < 1 || bYen > 100000) return bad('全部完成的日元奖励要在 1 到 100000 之间');
        } else if ((m = k.match(/^(?:奖励)?(\d+)(日元|円|元|yen)$/i))) {
          if (!moneyOn) return bad('要先在设置里打开零花钱，才能奖励日元');
          yenN = +m[1];
          if (yenN < 1 || yenN > 100000) return bad('日元奖励要在 1 到 100000 之间');
        } else if ((m = k.match(/^难度(小|中|大|BOSS)$/i))) it.tix = TIERS[m[1].toUpperCase() === 'BOSS' ? 'BOSS' : m[1]];
        else if ((m = o.match(/^\s*步骤\s*[:：]?\s*(.+)$/))) {
          it.steps = m[1]
            .split(/[、;；\/]/)
            .map(x => x.trim())
            .filter(Boolean);
          if (!it.steps.length) return bad('步骤后面要写内容，用「、」隔开');
          if (it.steps.length > STEP_MAX) return bad('步骤最多 12 个');
        } else if ((m = k.match(/^(?:(?:截止|限时|到)(\d{1,2})[:：](\d{2})|(\d{1,2})[:：](\d{2})前)$/))) {
          const hh = +(m[1] || m[3]),
            mm = +(m[2] || m[4]);
          if (hh > 23 || mm > 59) return bad('时间不对：', o);
          dueTime = String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
        } else if (/^每天$/.test(k)) repeat = 'daily';
        else if ((m = k.match(/^(日期|到期|结束|到|截止)[:：]?(\d{4}-\d{2}-\d{2}|今天|明天|后天|\d{1,2}[-/月]\d{1,2}日?)$/))) {
          date = importDate(m[2], today);
          if (!date) return bad('日期不对：', m[2]);
        } else if ((m = k.match(/^(开始|从)[:：]?(\d{4}-\d{2}-\d{2}|今天|明天|后天|\d{1,2}[-/月]\d{1,2}日?)$/))) {
          start = importDate(m[2], today);
          if (!start) return bad('日期不对：', m[2]);
        } else if (
          /^(手动|手动勾选|打勾|计数\d+\S{0,4}|manual|正计时|up|番茄钟?|pomo|倒计时(\d+)?(分钟|分|min)?|down|(满|累计|阈值)\d+(分钟|分)?|(每天|每周|目标)?\d+次)$/i.test(
            k
          )
        )
          continue; // 特别任务用不上，当作没写
        else if ((tm = timeOpt(k))) {
          if (tm.bad) return bad('时间不对：', tm.bad);
          if (tm.at) {
            plan.at = tm.at;
            plan.dur = tm.dur;
          } else plan.dur = tm.dur;
        } else ignored.push(o);
      }
      if (!date) date = start;
      if (limited && !dueTime) return bad('限时任务要写截止时间，比如：截止16:00');
      if (dueTime && repeat) return bad('限时任务不能和「每天」一起用');
      if (dueTime && !date) date = today;
      if (date && date < today) return bad('这个日期已经过去了，选今天或以后的日子');
      if (yenN) {
        if (it.min || it.tix) return bad('一个任务只写一种奖励：券、分钟或日元');
        it.yen = yenN;
      }
      if (bYen && (bMin || bTix)) return bad('全部完成的奖励只写一种：券、分钟或日元');
      const defaulted = !it.min && !it.tix && !it.yen;
      if (defaulted) it.tix = 1;
      const key = gname || '#' + n;
      let sp = spByKey[key];
      if (sp) {
        if (date && sp.date && date !== sp.date) return bad('同一组的日期要一样');
        if (!!repeat !== !!sp.repeat && repeat) sp.repeat = 'daily';
        if (date && !sp.date) sp.date = date;
        if (dueTime && !sp.dueTime) sp.dueTime = dueTime;
        if (bMin || bTix || bYen) {
          sp.bonusMin = bMin || sp.bonusMin;
          sp.bonusTix = bTix || sp.bonusTix;
          sp.bonusYen = bYen || sp.bonusYen || 0;
        }
      } else
        sp = spByKey[key] = { name: gname, date, repeat, bonusMin: bMin, bonusTix: bTix, bonusYen: bYen, dueTime, items: [], fresh: true };
      const dupe =
        (state.specials || []).some(
          g => !g.repeat === !sp.repeat && (g.date || null) === (sp.date || null) && g.items.some(x => x.name === name)
        ) || sp.items.some(x => x.name === name);
      if (dupe) {
        skipped.push({ n, name, why: '已经有同名任务' });
        return;
      }
      it.defaulted = defaulted;
      it.ignored = ignored;
      if (plan.at) {
        if (sp.date && sp.date !== today) it.ignored.push('时间（只能安排今天）');
        else plans.push({ name, n });
      }
      sp.items.push(it);
      if (sp.fresh) {
        sp.fresh = false;
        specials.push(sp);
      }
    }
    // 长期（进度）任务：长期｜名称｜共300页｜每30页1券｜截止12-31｜开始12-01｜全部完成奖3券
    // 只有「共多少」是必须的；没写每几页一格就分成 10 格；没写奖励每格 1 张券。
    function parseLongLine(parts, name, n, bad) {
      const sp = {
        kind: 'progress',
        mode: 'count',
        name,
        total: 0,
        step: 0,
        unit: '',
        stepMin: 0,
        stepTix: 0,
        stepYen: 0,
        bonusMin: 0,
        bonusTix: 0,
        bonusYen: 0,
        date: null,
        due: null,
      };
      let m;
      let list = null;
      for (const o of parts.slice(2)) {
        const k = o.replace(/\s+/g, '');
        if (!k) continue;
        if (/^(?:分项目|分项)/.test(o.trim())) {
          const body = o.trim().replace(/^(?:分项目|分项)\s*[:：]?\s*/, '');
          list = body
            .split(/\s*[；;]\s*/)
            .map(x => x.trim())
            .filter(Boolean)
            .map(x => {
              const c = x.search(/[:：]/);
              return c > 0 ? { name: x.slice(0, c).trim(), note: x.slice(c + 1).trim() } : { name: x, note: '' };
            });
          if (!list.length) return bad('「分项」后面要写每一项，用「；」隔开');
          if (list.length > 60) return bad('分项最多 60 项');
          if (list.some(x => x.name.length > 30 || x.note.length > 40)) return bad('分项的名称最多 30 个字，备注最多 40 个字');
        } else if ((m = k.match(/^共(\d+)(\D*)$/))) {
          sp.total = +m[1];
          if (m[2]) sp.unit = m[2];
          if (sp.total < 1 || sp.total > 9999) return bad('总量要在 1 到 9999 之间');
        } else if ((m = k.match(/^每(\d+)([^\d每格奖励]*?)(?:一格)?$/))) {
          sp.step = +m[1];
          if (m[2]) sp.unit = sp.unit || m[2];
        } else if ((m = k.match(/^每(\d+)([^\d每格奖励]*?)(\d+)(?:张)?(?:抽奖)?券$/))) {
          sp.step = +m[1];
          if (m[2]) sp.unit = sp.unit || m[2];
          sp.stepTix = +m[3];
        } else if ((m = k.match(/^每(\d+)([^\d每格奖励]*?)奖励(\d+)(?:分钟|分)?$/))) {
          sp.step = +m[1];
          if (m[2]) sp.unit = sp.unit || m[2];
          sp.stepMin = +m[3];
        } else if ((m = k.match(/^每(\d+)([^\d每格奖励]*?)(?:奖励)?(\d+)(日元|円|元|yen)$/i))) {
          if (!moneyOn) return bad('要先在设置里打开零花钱，才能奖励日元');
          sp.step = +m[1];
          if (m[2]) sp.unit = sp.unit || m[2];
          sp.stepYen = +m[3];
        } else if ((m = k.match(/^每格(?:各|得)?(?:奖励)?(\d+)(日元|円|元|yen)$/i))) {
          if (!moneyOn) return bad('要先在设置里打开零花钱，才能奖励日元');
          sp.stepYen = +m[1];
        } else if ((m = k.match(/^全部完成再?奖(励)?(\d+)(日元|円|元|yen)$/i))) {
          if (!moneyOn) return bad('要先在设置里打开零花钱，才能奖励日元');
          sp.bonusYen = +m[2];
        } else if ((m = k.match(/^每格(?:各|得)?(\d+)(?:张)?(?:抽奖)?券$/))) sp.stepTix = +m[1];
        else if ((m = k.match(/^每格(?:各|得)?奖励(\d+)(?:分钟|分)?$/))) sp.stepMin = +m[1];
        else if ((m = k.match(/^全部完成再?奖(励)?(\d+)(张)?(抽奖)?(券|分钟|分)$/))) {
          if (/券$/.test(k)) sp.bonusTix = +m[2];
          else sp.bonusMin = +m[2];
        } else if ((m = k.match(/^(截止|到期|结束|到)[:：]?(\d{4}-\d{2}-\d{2}|今天|明天|后天|\d{1,2}[-/月]\d{1,2}日?)$/))) {
          sp.due = importDate(m[2], today);
          if (!sp.due) return bad('日期不对：', m[2]);
        } else if ((m = k.match(/^(开始|从)[:：]?(\d{4}-\d{2}-\d{2}|今天|明天|后天|\d{1,2}[-/月]\d{1,2}日?)$/))) {
          sp.date = importDate(m[2], today);
          if (!sp.date) return bad('日期不对：', m[2]);
        } else if (/^(难度(小|中|大|BOSS)|\d+(张)?券|奖励\d+(分钟|分)?)$/i.test(k)) {
          const t = k.match(/^(\d+)(张)?券$/),
            mm = k.match(/^奖励(\d+)/);
          if (t) sp.stepTix = +t[1];
          else if (mm) sp.stepMin = +mm[1];
          else return bad('长期任务不用写难度，写「共300页」「每30页1券」这样的就行');
        } else return bad('看不懂这一项：', o);
      }
      if (list) {
        if (sp.stepYen && (sp.stepMin || sp.stepTix)) return bad('每格的奖励只写一种：券、分钟或日元');
        if (!sp.stepMin && !sp.stepTix && !sp.stepYen) sp.stepTix = 1;
        if (sp.stepTix > 99 || sp.stepMin > 999 || sp.stepYen > 100000) return bad('每格的奖励太大了');
        if (sp.due && sp.due < today) return bad('截止日期已经过去了，选今天或以后的日子');
        if (sp.date && sp.due && sp.due < sp.date) return bad('截止日期不能早于开始日期');
        if ((state.specials || []).some(g => g.kind === 'progress' && g.name === name) || progs.some(x => x.name === name)) {
          skipped.push({ n, name, why: '已经有同名任务' });
          return;
        }
        sp.mode = 'items';
        sp.unit = '';
        sp.total = list.length;
        sp.step = 1;
        sp.items = list.map(x => ({ name: x.name, note: x.note, min: sp.stepMin, tix: sp.stepTix, yen: sp.stepYen }));
        progs.push(sp);
        return;
      }
      if (!sp.total) return bad('长期任务要写总量，比如：共300页');
      if (!sp.unit) sp.unit = '格';
      if (!sp.step) sp.step = Math.max(1, Math.ceil(sp.total / 10));
      if (sp.step > sp.total) sp.step = sp.total;
      if (Math.ceil(sp.total / sp.step) > 60) return bad('格子太多了（最多 60 格），把「每几页一格」写大一点');
      if (sp.stepYen && (sp.stepMin || sp.stepTix)) return bad('每格的奖励只写一种：券、分钟或日元');
      if (!sp.stepMin && !sp.stepTix && !sp.stepYen) sp.stepTix = 1;
      if (sp.stepTix > 99 || sp.stepMin > 999 || sp.stepYen > 100000) return bad('每格的奖励太大了');
      if (sp.due && sp.due < today) return bad('截止日期已经过去了，选今天或以后的日子');
      if (sp.date && sp.due && sp.due < sp.date) return bad('截止日期不能早于开始日期');
      const dupe = (state.specials || []).some(g => g.kind === 'progress' && g.name === name) || progs.some(x => x.name === name);
      if (dupe) {
        skipped.push({ n, name, why: '已经有同名任务' });
        return;
      }
      progs.push(sp);
    }
    String(text || '')
      .split(/\r?\n/)
      .forEach((raw, i) => {
        let s = raw.trim();
        if (!s || /^(```|#|\/\/)/.test(s)) return;
        s = s.replace(/^([-*•·]|\d+[.、)）])\s*/, '');
        const bad = (why, bit) => errors.push({ n: i + 1, text: raw.trim(), why, bit: bit || '' });
        const parts = s.split(/\s*[|｜\t]\s*/).map(x => x.trim());
        if (parts.length < 2 || !parts[1]) return bad('至少要写「分组｜名称」');
        const group = IMPORT_GROUPS[parts[0].toLowerCase()];
        if (!group) return bad('分组要写「每日」「每周」「非必要」或「特别」');
        const name = parts[1];
        if (name.length > 40) return bad('名称太长了（最多 40 个字）');
        if (group === 'plan') {
          plans.push({ name, n: i + 1 });
          return;
        } // 「安排」行是给日历用的，这里忽略
        if (group === 'long') return parseLongLine(parts, name, i + 1, bad);
        if (group === 'special' || group === 'limited') return parseSpecialLine(parts, name, i + 1, bad, group === 'limited');
        const t = {
          group,
          name,
          mode: 'up',
          downMin: 25,
          manual: false,
          threshold: 10,
          target: 1,
          startDate: null,
          endDate: null,
        };
        for (const o of parts.slice(2)) {
          const k = o.replace(/\s+/g, '');
          let m;
          if (!k) continue;
          {
            const x = /^(课表|每|开始|结束|满|累计|倒计时|番茄|手动|正计时|目标|从|到|截止|阈值)/.test(k) ? null : timeOpt(k);
            if (x) {
              if (x.bad) return bad('时间不对：', x.bad);
              if (x.at) {
                t.planAt = x.at;
                t.planDur = x.dur;
              }
              continue;
            }
          }
          if (/^(正计时|up)$/i.test(k)) t.mode = 'up';
          else if (/^(番茄钟?|pomo)$/i.test(k)) t.mode = 'pomo';
          else if ((m = k.match(/^(倒计时|down)(\d+)?(分钟|分|min)?$/i))) {
            t.mode = 'down';
            if (m[2]) t.downMin = +m[2];
            if (t.downMin < 1 || t.downMin > 999) return bad('倒计时要在 1 到 999 分钟之间');
          } else if (/^(手动|手动勾选|打勾|manual)$/i.test(k)) t.manual = true;
          else if ((m = k.match(/^计数(\d+)(\S{0,4})$/))) {
            t.manual = true;
            t.goal = +m[1];
            t.unit = m[2] || '个';
            if (t.goal < 1 || t.goal > 9999) return bad('计数要在 1 到 9999 之间');
          } else if ((m = k.match(/^(满|累计|阈值)(\d+)(分钟|分)?$/))) {
            t.threshold = +m[2];
            if (t.threshold < 1 || t.threshold > 999) return bad('「满多少分钟」要在 1 到 999 之间');
          } else if ((m = k.match(/^(每天|每周|目标)?(\d+)次$/))) {
            t.target = +m[2];
            if (t.target < 1 || t.target > 99) return bad('目标次数要在 1 到 99 之间');
          } else if (/^课表/.test(k)) {
            plans.push({ name, n: i + 1 });
            continue;
          } // 课表时间不在 App 里做，忽略
          else if ((m = k.match(/^(开始|从)[:：]?(\d{4}-\d{2}-\d{2}|今天|明天|后天|\d{1,2}[-/月]\d{1,2}日?)$/))) {
            t.startDate = importDate(m[2], today);
            if (!t.startDate) return bad('开始日期不对：', m[2]);
          } else if ((m = k.match(/^(结束|到|截止)[:：]?(\d{4}-\d{2}-\d{2}|今天|明天|后天|\d{1,2}[-/月]\d{1,2}日?)$/))) {
            t.endDate = importDate(m[2], today);
            if (!t.endDate) return bad('结束日期不对：', m[2]);
          } else return bad('看不懂这一项：', o);
        }
        if (t.startDate && t.endDate && t.endDate < t.startDate) return bad('结束日期不能早于开始日期');
        if (names[group].has(name)) {
          skipped.push({ n: i + 1, name, why: '已经有同名任务' });
          return;
        }
        if ((group === 'daily' || group === 'weekly') && used[group] >= GROUP_CAP)
          return bad('这个分组已经放满了（每日、每周任务各最多 6 个）');
        used[group]++;
        names[group].add(name);
        items.push(t);
        if (t.planAt) plans.push({ name, n: i + 1 });
      });
    return {
      items,
      progs,
      specials: specials
        .filter(g => g.items.length)
        .map(g => {
          delete g.fresh;
          return g;
        }),
      plans,
      errors,
      skipped,
    };
  }

  const api = {
    exchangeMoney,
    borrowMoney,
    RECOMMEND_MONEY_POOL,
    RECOMMEND_NO_GAME_POOL,
    rewardMode,
    NO_GAME_YEN_PER_MIN,
    penaltyCfg,
    applyPenalty,
    restLeft,
    takeRest,
    PENALTY_DEFAULT,
    PENALTY_DEFAULT_YEN,
    ATTEND_REWARD_DEFAULT,
    attendRewardCfg,
    grantAttend,
    withRewardMode,
    moneyCfg,
    moneyPaid,
    moneyRoom,
    canDraw,
    spendMoney,
    isLimited,
    dueMs,
    ONTIME_TIX,
    TIERS,
    stepDone,
    stepsLeft,
    toggleStep,
    parseTaskImport,
    migrate,
    repairState,
    STATE_V,
    bankRoom,
    GROUPS,
    dayKey,
    weekKey,
    nextDayKey,
    nextWeekKey,
    defaultSettings,
    newTask,
    initialState,
    isActive,
    taskSec,
    taskCount,
    taskDone,
    rollover,
    addStudy,
    settle,
    manualCheck,
    countUnits,
    termsError,
    jackpotCfg,
    jackpotNow,
    jackpotMaxAdd,
    jackpotStep,
    JACKPOT_DEFAULT,
    TERM_DEFAULT,
    completeTemp,
    draw,
    playCost,
    spend,
    elapsedSec,
    settingsError,
    newSpecial,
    specialVisible,
    completeSpecial,
    findSpecialItem,
    specialDone,
    specialStarted,
    specialGap,
    specialReward,
    updateSpecial,
    isEnded,
    schedule,
    cancelScheduled,
    ensureCredit,
    creditTier,
    canBorrow,
    creditCfg,
    creditError,
    CREDIT_PRESETS,
    isProgress,
    recordSec,
    progSec,
    progCells,
    progDone,
    progressAdvance,
    progressTick,
    progTimeline,
    addWish,
    removeWish,
    buyWish,
    fixError,
    applyFix,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Logic = api;
})(typeof window !== 'undefined' ? window : globalThis);
