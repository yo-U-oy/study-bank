/* 抽卡银行 · attendance.js：出勤的纯规则（不碰界面、不碰存储），和 logic.js 一样可以在 Node 里直接测试。
 * 浏览器里挂在 window.ATT。数据存在这台设备（localStorage 的 bank-attendance），不进 state；
 * 同步到私有仓库里单独的 attendance.json（js/attsync.js）；规则和补丁格式见 AGENTS.md「4.8 出勤」。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ATT = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const APP_VERSION = '1.2.0';
  const SCHEMA = 'attendance/v1';
  const PATCH_FORMAT = 'attendance-patch/v1';
  const APP_NAME = '出勤';
  // 旧版本写的是「前缀-attendance/v1」，现在不再带前缀；读的时候两种都认
  const isSchema = v => /^([a-z]+-)?attendance\/v1/.test(String(v || ''));
  const isPatchFormat = v => /^([a-z]+-)?attendance-patch\/v1$/.test(String(v || ''));
  const TZ = 'Asia/Tokyo';

  /* ---------- 状态定义 ---------- */
  const STATUSES = ['none', 'present', 'absent', 'late', 'early', 'excused', 'cancelled', 'expected'];
  const STATUS_LABEL = {
    none: '未记录', present: '出席', absent: '缺席', late: '迟到',
    early: '早退', excused: '请假', cancelled: '停课', expected: '预计缺席'
  };
  const ALIASES = {
    none: ['none', 'unrecorded', 'pending', '未记录', '未記録', '未记', '-', '—', ''],
    present: ['present', 'attend', 'attended', 'ok', '出席', '出勤', '○', '✓'],
    absent: ['absent', 'abs', '缺席', '欠席', '×', '✕'],
    late: ['late', 'tardy', '迟到', '遅刻', '遲到'],
    early: ['early', 'early_leave', 'earlyleave', 'leave_early', '早退'],
    excused: ['excused', '请假', '請假', '公欠', '休暇'],
    cancelled: ['cancelled', 'canceled', 'cancel', 'no_class', '停课', '停課', '休講', '休讲'],
    expected: ['expected', 'expected_absent', 'planned_absent', '预计缺席', '預計缺席', '予定欠席', '预计']
  };
  const ALIAS_MAP = {};
  Object.keys(ALIASES).forEach(k => ALIASES[k].forEach(a => { ALIAS_MAP[a.toLowerCase()] = k; }));
  function normStatus(v) {
    if (v === null || v === undefined) return null;
    const k = String(v).trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(ALIAS_MAP, k) ? ALIAS_MAP[k] : null;
  }

  const COLORS = ['pink', 'lavender', 'mint', 'peach', 'sky', 'lemon'];

  /* ---------- 工具 ---------- */
  const clone = o => JSON.parse(JSON.stringify(o));
  const pad = n => String(n).padStart(2, '0');
  function stable(o) {
    if (Array.isArray(o)) return '[' + o.map(stable).join(',') + ']';
    if (o && typeof o === 'object') {
      return '{' + Object.keys(o).sort().map(k => JSON.stringify(k) + ':' + stable(o[k])).join(',') + '}';
    }
    return JSON.stringify(o === undefined ? null : o);
  }
  function uid(prefix) {
    return (prefix || 'x') + '-' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
  }
  const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z'));
  const isTime = s => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  function addDays(dateStr, n) {
    const d = new Date(dateStr + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }
  const WD = ['日', '一', '二', '三', '四', '五', '六'];
  const weekdayIdx = dateStr => new Date(dateStr + 'T00:00:00Z').getUTCDay();
  const weekdayLabel = dateStr => '周' + WD[weekdayIdx(dateStr)];
  function nowJST(d) {
    const s = new Intl.DateTimeFormat('sv-SE', {
      timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).format(d || new Date());
    return { date: s.slice(0, 10), time: s.slice(11, 16) };
  }
  const normLabel = s => String(s || '').toLowerCase().replace(/[^a-z0-9一-鿿]/g, '');
  const sortSessions = list => list.slice().sort((a, b) =>
    (a.date + ' ' + (a.start || '')).localeCompare(b.date + ' ' + (b.start || '')) ||
    (a.slot || '').localeCompare(b.slot || ''));
  function isPastSession(s, now) {
    return (s.date + ' ' + (s.start || '00:00')) < (now.date + ' ' + now.time);
  }

  /* ---------- 默认结构 ---------- */
  function normPolicy(p) {
    p = p || {};
    let mode = ['unset', 'fixed', 'fraction'].includes(p.mode) ? p.mode : null;
    let fixed = p.fixed !== undefined && p.fixed !== null && p.fixed !== '' ? Math.max(0, Math.floor(Number(p.fixed))) : null;
    if (p.maxAbsences !== undefined && p.maxAbsences !== null && p.maxAbsences !== '') {
      fixed = Math.max(0, Math.floor(Number(p.maxAbsences)));
      if (!mode) mode = 'fixed';
    }
    if (Number.isNaN(fixed)) fixed = null;
    if (!mode) mode = 'unset';
    let ratio = Array.isArray(p.ratio) && p.ratio.length === 2 ? p.ratio.map(x => Math.max(1, Math.floor(Number(x)) || 1)) : [1, 3];
    const le = Math.max(0, Math.floor(Number(p.lateEquivalent)) || 0);
    return { mode, fixed, ratio, lateEquivalent: le, excusedCountsAsAbsence: !!p.excusedCountsAsAbsence };
  }
  function emptyData() {
    return {
      schema: SCHEMA,
      meta: { app: APP_NAME, term: '', timezone: TZ, rev: 0, updatedAt: null },
      courses: [],
      tombstones: {}
    };
  }
  function sessionId(courseId, s) {
    if (s.week !== null && s.week !== undefined && s.week !== '') {
      return courseId + '-w' + pad(s.week) + (s.slot ? '-' + String(s.slot).toLowerCase() : '');
    }
    return courseId + '-d' + String(s.date).replace(/-/g, '') + (s.start ? '-' + s.start.replace(':', '') : '');
  }
  function newSession(courseId, raw, now) {
    const s = {
      id: '', date: raw.date, start: raw.start || '', end: raw.end || '',
      label: raw.label || '', room: raw.room || '', week: raw.week === undefined || raw.week === '' ? null : raw.week,
      slot: raw.slot || '', status: raw.status || 'none', note: raw.note || '',
      tentative: !!raw.tentative, guess: !!raw.guess, updatedAt: now
    };
    s.id = raw.id || sessionId(courseId, s);
    return s;
  }
  function slugify(name) {
    const s = String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return s || '';
  }
  const FUZZY_STATUS = ['absent', 'present', 'late'];
  function normFuzzy(list, now) {
    if (!Array.isArray(list)) return [];
    const used = new Set();
    return list.map(f => {
      if (!f || typeof f !== 'object') return null;
      const st = normStatus(f.status);
      const count = Math.max(1, Math.floor(Number(f.count)) || 1);
      if (!FUZZY_STATUS.includes(st)) return null;
      let id = f.id ? String(f.id) : uid('fz');
      while (used.has(id)) id = uid('fz');
      used.add(id);
      return { id, status: st, count, note: f.note == null ? '' : String(f.note), updatedAt: f.updatedAt || now || new Date().toISOString() };
    }).filter(Boolean);
  }
  function newCourse(raw, d, now) {
    const used = new Set(d.courses.map(c => c.id));
    let id = raw.id || slugify(raw.name) || uid('c');
    if (!raw.id) { let base = id, n = 2; while (used.has(id)) id = base + '-' + (n++); }
    return {
      id, name: raw.name || '未命名课程', short: raw.short || '', code: raw.code || '', teacher: raw.teacher || '', room: raw.room || '',
      color: COLORS.includes(raw.color) ? raw.color : COLORS[d.courses.length % COLORS.length],
      note: raw.note || '', order: typeof raw.order === 'number' ? raw.order : d.courses.length,
      archived: !!raw.archived, policy: normPolicy(raw.policy), fuzzy: normFuzzy(raw.fuzzy, now), sessions: [], updatedAt: now
    };
  }
  const courseCore = c => { const o = clone(c); delete o.sessions; delete o.updatedAt; return o; };
  const sessionCore = s => { const o = clone(s); delete o.updatedAt; return o; };

  /* ---------- 规范化 / 校验 ---------- */
  function normalizeData(input) {
    const warnings = [];
    let raw = input;
    if (typeof raw === 'string') raw = JSON.parse(raw);
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.courses)) throw new Error('不是有效的出勤数据：缺少 courses 数组');
    if (raw.schema && !isSchema(raw.schema)) warnings.push('数据 schema 版本为 ' + raw.schema + '，可能不兼容');
    const now = new Date().toISOString();
    const d = emptyData();
    d.meta = Object.assign(d.meta, raw.meta || {});
    d.meta.app = APP_NAME; // 旧数据里的应用名一律换成现在的
    d.meta.rev = Number(d.meta.rev) || 0;
    d.tombstones = raw.tombstones && typeof raw.tombstones === 'object' ? clone(raw.tombstones) : {};
    const usedC = new Set();
    raw.courses.forEach((rc, ci) => {
      if (!rc || typeof rc !== 'object') { warnings.push('第 ' + (ci + 1) + ' 门课程格式错误，已跳过'); return; }
      const c = newCourse(Object.assign({}, rc, { id: rc.id }), { courses: d.courses.slice() }, rc.updatedAt || now);
      if (usedC.has(c.id)) { warnings.push('课程 ID 重复：' + c.id + '，已跳过'); return; }
      usedC.add(c.id);
      c.order = typeof rc.order === 'number' ? rc.order : ci;
      c.updatedAt = rc.updatedAt || now;
      const usedS = new Set();
      (Array.isArray(rc.sessions) ? rc.sessions : []).forEach((rs, si) => {
        if (!rs || !isDate(rs.date)) { warnings.push(c.name + ' 第 ' + (si + 1) + ' 个课次日期无效，已跳过'); return; }
        let st = rs.status === undefined ? 'none' : normStatus(rs.status);
        if (!st) { warnings.push(c.name + ' ' + rs.date + ' 状态无法识别（' + rs.status + '），按未记录处理'); st = 'none'; }
        const s = newSession(c.id, Object.assign({}, rs, { status: st, start: isTime(rs.start) ? rs.start : '', end: isTime(rs.end) ? rs.end : '', week: rs.week === undefined || rs.week === null || rs.week === '' ? null : Number(rs.week), note: rs.note == null ? '' : String(rs.note) }), rs.updatedAt || now);
        if (usedS.has(s.id)) { s.id = uid(c.id + '-s'); warnings.push(c.name + ' 课次 ID 重复，已重新生成'); }
        usedS.add(s.id);
        c.sessions.push(s);
      });
      d.courses.push(c);
    });
    return { data: d, warnings };
  }

  /* ---------- 统计 ---------- */
  function computeStats(course, now) {
    now = now || nowJST();
    const n = { none: 0, present: 0, absent: 0, late: 0, early: 0, excused: 0, cancelled: 0, expected: 0 };
    let pendingPast = 0;
    course.sessions.forEach(s => {
      n[s.status] = (n[s.status] || 0) + 1;
      if (s.status === 'none' && isPastSession(s, now)) pendingPast++;
    });
    const p = normPolicy(course.policy);
    const fz = { absent: 0, present: 0, late: 0 };
    (course.fuzzy || []).forEach(f => { fz[f.status] = (fz[f.status] || 0) + f.count; });
    const fuzzyTotal = fz.absent + fz.present + fz.late;
    pendingPast = Math.max(0, pendingPast - fuzzyTotal);
    const total = course.sessions.length;
    const scheduled = total - n.cancelled;
    const held = n.present + n.absent + n.late + n.early + (p.excusedCountsAsAbsence ? n.excused : 0) + fuzzyTotal;
    const attended = n.present + n.late + n.early + fz.present + fz.late;
    const rate = held > 0 ? attended / held : null;
    const lateUnits = n.late + n.early + fz.late;
    const lateAsAbsence = p.lateEquivalent > 0 ? Math.floor(lateUnits / p.lateEquivalent) : 0;
    const effAbsent = n.absent + fz.absent + (p.excusedCountsAsAbsence ? n.excused : 0) + lateAsAbsence;
    let maxAbsent = null;
    if (p.mode === 'fixed' && p.fixed !== null) maxAbsent = p.fixed;
    else if (p.mode === 'fraction') maxAbsent = Math.floor(scheduled * p.ratio[0] / p.ratio[1]);
    const remainAllow = maxAbsent === null ? null : maxAbsent - effAbsent;
    const projected = maxAbsent === null ? null : maxAbsent - effAbsent - n.expected;
    let risk;
    if (maxAbsent === null) risk = { level: 'unset', label: '未设置' };
    else if (effAbsent > maxAbsent) risk = { level: 'over', label: '超过上限' };
    else if (remainAllow === 0 || projected < 0) risk = { level: 'danger', label: remainAllow === 0 ? '到上限了' : '计划后会超过' };
    else if (remainAllow <= 1 || projected <= 0 || (maxAbsent > 0 && effAbsent / maxAbsent >= 0.7)) risk = { level: 'warn', label: '接近上限' };
    else risk = { level: 'safe', label: '还有余地' };
    return {
      total, scheduled, present: n.present, absent: n.absent, late: n.late, early: n.early,
      excused: n.excused, cancelled: n.cancelled, expected: n.expected, unrecorded: n.none,
      remaining: n.none + n.expected, pendingPast, held, attended, rate,
      lateUnits, lateAsAbsence, lateEquivalent: p.lateEquivalent,
      lateToNext: p.lateEquivalent > 0 ? p.lateEquivalent - (lateUnits % p.lateEquivalent) : null,
      effAbsent, maxAbsent, remainAllow, projected, risk, policy: p,
      fuzzy: fz, fuzzyTotal, guessCount: course.sessions.filter(s => s.guess && s.status !== 'none').length
    };
  }

  /* ---------- 总览统计 ---------- */
  function overallStats(data, now) {
    now = now || nowJST();
    const cs = data.courses.filter(c => !c.archived);
    const rows = cs.map(c => ({ id: c.id, name: c.name, short: c.short, color: c.color, st: computeStats(c, now) }));
    const sum = k => rows.reduce((n, r) => n + (r.st[k] || 0), 0);
    const held = sum('held'), attended = sum('attended');
    const absent = rows.reduce((n, r) => n + r.st.absent + r.st.fuzzy.absent + (r.st.policy.excusedCountsAsAbsence ? r.st.excused : 0), 0);
    const months = {};
    const since = addDays(now.date, -28);
    let rHeld = 0, rAtt = 0;
    cs.forEach(c => {
      const ex = normPolicy(c.policy).excusedCountsAsAbsence;
      c.sessions.forEach(x => {
        const att = x.status === 'present' || x.status === 'late' || x.status === 'early';
        const abs = x.status === 'absent' || (ex && x.status === 'excused');
        if (!att && !abs) return;
        const ym = x.date.slice(0, 7);
        const m = months[ym] || (months[ym] = { ym, held: 0, attended: 0, absent: 0 });
        m.held++; if (att) m.attended++; else m.absent++;
        if (x.date >= since && x.date <= now.date) { rHeld++; if (att) rAtt++; }
      });
    });
    const monthList = Object.keys(months).sort().map(k => Object.assign(months[k], { rate: months[k].held ? months[k].attended / months[k].held : null }));
    return {
      courses: rows.length, held, attended, absent,
      rate: held ? attended / held : null,
      recentRate: rHeld ? rAtt / rHeld : null, recentHeld: rHeld,
      remaining: sum('remaining'), pendingPast: sum('pendingPast'), fuzzyTotal: sum('fuzzyTotal'), guessCount: sum('guessCount'),
      rows, months: monthList
    };
  }

  /* ---------- 补丁 ---------- */
  function findCourse(d, ref) {
    if (ref && typeof ref === 'object') ref = ref.id || ref.name;
    if (ref === undefined || ref === null || ref === '') return null;
    const q = String(ref).trim().toLowerCase();
    return d.courses.find(c => c.id.toLowerCase() === q) ||
      d.courses.find(c => c.code && c.code.toLowerCase() === q) ||
      d.courses.find(c => c.name.toLowerCase() === q) || null;
  }
  function describeMatch(m) { return typeof m === 'string' ? m : JSON.stringify(m); }
  function findSessions(course, m) {
    if (m === undefined || m === null) throw new Error('缺少 match');
    let res;
    if (typeof m === 'string') {
      const q = m.toLowerCase(), ql = normLabel(m);
      res = course.sessions.filter(s => s.id.toLowerCase() === q || (s.label && normLabel(s.label) === ql));
    } else {
      const keys = ['id', 'label', 'date', 'week', 'slot', 'start'].filter(k => m[k] !== undefined && m[k] !== null && m[k] !== '');
      if (!keys.length) throw new Error('match 至少需要 id / label / date / week+slot 之一');
      res = course.sessions.filter(s => keys.every(k => {
        if (k === 'label') return normLabel(s.label) === normLabel(m.label);
        if (k === 'week') return Number(s.week) === Number(m.week);
        if (k === 'slot') return String(s.slot || '').toLowerCase() === String(m.slot).toLowerCase();
        return s[k] === m[k];
      }));
    }
    if (!res.length) throw new Error('找不到课次 ' + describeMatch(m) + '（课程 ' + course.name + '）');
    if (res.length > 1) throw new Error('课次 ' + describeMatch(m) + ' 匹配到 ' + res.length + ' 个，请改用 id');
    return res[0];
  }
  const fmtShort = s => s.date.slice(5).replace('-', '/') + ' ' + weekdayLabel(s.date);
  const sLabel = s => (s.label || fmtShort(s));

  const SESSION_FIELDS = ['date', 'start', 'end', 'room', 'label', 'week', 'slot', 'status', 'note', 'tentative', 'guess'];
  function cleanFields(raw, partial) {
    const out = {};
    if ('date' in raw) { if (!isDate(raw.date)) throw new Error('日期格式应为 YYYY-MM-DD：' + raw.date); out.date = raw.date; }
    ['start', 'end'].forEach(k => {
      if (k in raw) { if (raw[k] !== '' && raw[k] !== null && !isTime(raw[k])) throw new Error('时间格式应为 HH:MM：' + raw[k]); out[k] = raw[k] || ''; }
    });
    if ('room' in raw) out.room = raw.room == null ? '' : String(raw.room);
    if ('label' in raw) out.label = raw.label == null ? '' : String(raw.label);
    if ('week' in raw) out.week = raw.week === null || raw.week === '' ? null : Number(raw.week);
    if ('slot' in raw) out.slot = raw.slot == null ? '' : String(raw.slot);
    if ('status' in raw) { const st = normStatus(raw.status); if (!st) throw new Error('无法识别的状态：' + raw.status); out.status = st; }
    if ('note' in raw) out.note = raw.note == null ? '' : String(raw.note);
    if ('tentative' in raw) out.tentative = !!raw.tentative;
    if ('guess' in raw) out.guess = !!raw.guess;
    if (!partial && !('date' in out)) throw new Error('课次缺少 date');
    return out;
  }
  function applyFields(s, fields, now, lines, label) {
    const before = sessionCore(s);
    SESSION_FIELDS.forEach(k => { if (k in fields) s[k] = fields[k]; });
    if (stable(before) !== stable(sessionCore(s))) {
      s.updatedAt = now;
      const bits = [];
      if (before.status !== s.status) bits.push(STATUS_LABEL[before.status] + ' → ' + STATUS_LABEL[s.status]);
      if (before.note !== s.note) bits.push('备注：' + (s.note || '(清空)'));
      ['date', 'start', 'end', 'room', 'label', 'week', 'slot', 'tentative', 'guess'].forEach(k => { if (before[k] !== s[k]) bits.push(k + ' ' + before[k] + ' → ' + s[k]); });
      lines.push(label + '：' + bits.join('；'));
      return true;
    }
    return false;
  }
  function upsertSessionInto(d, course, raw, now, lines) {
    if (!raw || typeof raw !== 'object') throw new Error('课次格式错误');
    let target = null;
    if (raw.id) target = course.sessions.find(s => s.id === raw.id) || null;
    const fields = cleanFields(raw, !!target || (!raw.id && !raw.date));
    if (!target && !raw.id && raw.date) {
      const f = course.sessions.filter(s => s.date === raw.date && (!raw.start || s.start === raw.start));
      if (f.length === 1) target = f[0];
      else if (f.length > 1) throw new Error(raw.date + ' 有多个课次，请提供 id');
    }
    if (!target && !raw.id && !raw.date && raw.label) target = findSessions(course, raw.label);
    if (target) {
      return applyFields(target, fields, now, lines, sLabel(target)) ? 'updated' : 'noop';
    }
    if (!('date' in fields)) throw new Error('新增课次需要 date');
    const dupe = course.sessions.find(s => s.date === fields.date && (s.start || '') === (fields.start || ''));
    if (dupe) throw new Error('已存在相同日期时间的课次 ' + sLabel(dupe) + '（id ' + dupe.id + '），请使用该 id 修改');
    const s = newSession(course.id, Object.assign({}, fields, { id: raw.id }), now);
    if (course.sessions.some(x => x.id === s.id)) s.id = uid(course.id + '-s');
    course.sessions.push(s);
    delete d.tombstones[course.id + '/' + s.id];
    lines.push('新增 ' + sLabel(s) + ' ' + s.date + (s.start ? ' ' + s.start : '') + '（' + STATUS_LABEL[s.status] + '）');
    return 'created';
  }
  function mergeNote(s, op, fields) {
    if (op.note !== undefined) fields.note = op.note == null ? '' : String(op.note);
    if (op.appendNote) fields.note = (fields.note !== undefined ? fields.note : s.note) ? (fields.note !== undefined ? fields.note : s.note) + '；' + op.appendNote : String(op.appendNote);
  }
  function needCourse(d, op) {
    const c = findCourse(d, op.course);
    if (!c) throw new Error('找不到课程：' + (typeof op.course === 'object' ? JSON.stringify(op.course) : op.course));
    return c;
  }
  const COURSE_FIELDS = ['name', 'short', 'code', 'teacher', 'room', 'color', 'note', 'order', 'archived'];

  function runOp(d, op, now) {
    if (!op || typeof op !== 'object') throw new Error('操作格式错误');
    const lines = [];
    switch (op.op) {
      case 'set_status': {
        const c = needCourse(d, op);
        const list = Array.isArray(op.matches) ? op.matches : (op.match !== undefined ? [op.match] : null);
        if (!list || !list.length) throw new Error('set_status 需要 match 或 matches');
        const st = normStatus(op.status);
        if (op.status !== undefined && !st) throw new Error('无法识别的状态：' + op.status);
        const targets = list.map(m => findSessions(c, m));
        let changed = 0;
        targets.forEach(s => {
          const f = {};
          if (st) f.status = st;
          if ('guess' in op) f.guess = !!op.guess;
          mergeNote(s, op, f);
          if (applyFields(s, f, now, lines, sLabel(s) + ' (' + fmtShort(s) + ')')) changed++;
        });
        return { text: c.name + '：更新 ' + changed + ' 个课次' + (changed < targets.length ? '（' + (targets.length - changed) + ' 个无变化）' : ''), noop: !changed, lines };
      }
      case 'update_session': {
        const c = needCourse(d, op);
        const s = findSessions(c, op.match);
        const f = cleanFields(op.set || {}, true);
        mergeNote(s, op, f);
        const ch = applyFields(s, f, now, lines, sLabel(s) + ' (' + fmtShort(s) + ')');
        return { text: c.name + '：' + (ch ? '修改 ' : '无变化 ') + sLabel(s), noop: !ch, lines };
      }
      case 'upsert_session': {
        const c = needCourse(d, op);
        const r = upsertSessionInto(d, c, op.session, now, lines);
        return { text: c.name + '：' + ({ created: '新增课次', updated: '修改课次', noop: '课次无变化' })[r], noop: r === 'noop', lines };
      }
      case 'delete_session': {
        const c = needCourse(d, op);
        const s = findSessions(c, op.match);
        c.sessions = c.sessions.filter(x => x.id !== s.id);
        d.tombstones[c.id + '/' + s.id] = now;
        lines.push('删除 ' + sLabel(s) + ' ' + s.date + '（原状态 ' + STATUS_LABEL[s.status] + '）');
        return { text: c.name + '：删除课次 ' + sLabel(s), lines };
      }
      case 'upsert_course': {
        const rc = op.course;
        if (!rc || typeof rc !== 'object') throw new Error('upsert_course 需要 course 对象');
        let c = rc.id ? findCourse(d, rc.id) : (rc.name ? findCourse(d, rc.name) : null);
        let created = false, changed = false;
        if (!c) {
          if (!rc.name) throw new Error('新课程需要 name');
          c = newCourse(rc, d, now);
          d.courses.push(c);
          delete d.tombstones[c.id];
          created = true; changed = true;
          lines.push('新增课程 ' + c.name + '（id ' + c.id + '）');
        } else {
          const before = stable(courseCore(c));
          COURSE_FIELDS.forEach(k => { if (k in rc) c[k] = rc[k]; });
          if (rc.color && !COLORS.includes(rc.color)) c.color = COLORS[0];
          if (rc.policy) c.policy = normPolicy(Object.assign({}, c.policy, rc.policy));
          if (Array.isArray(rc.fuzzy)) c.fuzzy = normFuzzy(rc.fuzzy, now);
          if (before !== stable(courseCore(c))) { c.updatedAt = now; changed = true; lines.push('更新课程信息 ' + c.name); }
        }
        let cr = 0, up = 0, same = 0;
        if (Array.isArray(rc.sessions)) {
          rc.sessions.forEach(rs => {
            const r = upsertSessionInto(d, c, rs, now, lines);
            if (r === 'created') cr++; else if (r === 'updated') up++; else same++;
          });
          if (cr || up) changed = true;
        }
        const parts = [];
        if (Array.isArray(rc.sessions)) parts.push('课次 新增 ' + cr + ' / 更新 ' + up + ' / 无变化 ' + same);
        return { text: (created ? '新增课程 ' : '课程 ') + c.name + (parts.length ? '：' + parts.join('，') : changed ? '：已更新' : '：无变化'), noop: !changed, lines };
      }
      case 'set_policy': {
        const c = needCourse(d, op);
        const before = stable(c.policy);
        c.policy = normPolicy(Object.assign({}, c.policy, op.policy || {}));
        const ch = before !== stable(c.policy);
        if (ch) { c.updatedAt = now; lines.push('规则：' + policyText(c.policy)); }
        return { text: c.name + '：' + (ch ? '更新出勤规则' : '规则无变化'), noop: !ch, lines };
      }
      case 'add_fuzzy': {
        const c = needCourse(d, op);
        const list = normFuzzy([{ id: op.id, status: op.status, count: op.count, note: op.note }], now);
        if (!list.length) throw new Error('add_fuzzy 需要 status（absent/present/late）和 count');
        c.fuzzy = (c.fuzzy || []).concat(list);
        c.updatedAt = now;
        lines.push('记不清的记录：' + STATUS_LABEL[list[0].status] + ' 约 ' + list[0].count + ' 次' + (list[0].note ? '（' + list[0].note + '）' : ''));
        return { text: c.name + '：新增记不清的记录', lines };
      }
      case 'remove_fuzzy': {
        const c = needCourse(d, op);
        const before = (c.fuzzy || []).length;
        c.fuzzy = (c.fuzzy || []).filter(f => f.id !== op.id);
        if (c.fuzzy.length === before) return { text: c.name + '：没有找到该记录', noop: true, lines };
        c.updatedAt = now;
        lines.push('移除记不清的记录 ' + op.id);
        return { text: c.name + '：移除记不清的记录', lines };
      }
      case 'delete_course': {
        const c = needCourse(d, op);
        d.courses = d.courses.filter(x => x.id !== c.id);
        d.tombstones[c.id] = now;
        lines.push('删除课程 ' + c.name + '（含 ' + c.sessions.length + ' 个课次）');
        return { text: '删除课程 ' + c.name, lines };
      }
      default:
        throw new Error('未知操作：' + op.op);
    }
  }

  function applyPatch(data, patch, opts) {
    opts = opts || {};
    const now = opts.nowIso || new Date().toISOString();
    if (!patch || typeof patch !== 'object' || !Array.isArray(patch.ops)) throw new Error('补丁缺少 ops 数组');
    let d = clone(data);
    const report = [];
    patch.ops.forEach((op, i) => {
      const r = { i, op: op && op.op, status: 'ok', message: '', lines: [] };
      const trial = clone(d);
      try {
        const out = runOp(trial, op, now);
        r.message = out.text; r.lines = out.lines || [];
        if (out.noop) r.status = 'noop';
        d = trial;
      } catch (e) { r.status = 'error'; r.message = e.message; }
      report.push(r);
    });
    if (report.some(r => r.status === 'ok')) { d.meta.rev = (d.meta.rev || 0) + 1; d.meta.updatedAt = now; }
    return { data: d, report, summary: summarizeReport(report) };
  }
  function summarizeReport(report) {
    return {
      ok: report.filter(r => r.status === 'ok').length,
      noop: report.filter(r => r.status === 'noop').length,
      error: report.filter(r => r.status === 'error').length
    };
  }
  function policyText(p) {
    p = normPolicy(p);
    const base = p.mode === 'fixed' ? '最多缺席 ' + p.fixed + ' 次' : p.mode === 'fraction' ? '缺席不超过总课次的 ' + p.ratio[0] + '/' + p.ratio[1] : '未设置缺席上限';
    return base + (p.lateEquivalent ? '；' + p.lateEquivalent + ' 次迟到/早退折算 1 次缺席' : '；迟到不折算') + (p.excusedCountsAsAbsence ? '；请假计入缺席' : '；请假不计入缺席');
  }
  /** 将完整数据文件转换为“合并型”补丁：只新增/更新，不删除任何现有内容。 */
  function dataToPatch(incoming) {
    return {
      format: PATCH_FORMAT, description: '合并导入完整数据文件',
      ops: incoming.courses.map(c => {
        const cc = clone(c); delete cc.updatedAt;
        cc.sessions = cc.sessions.map(s => { const x = clone(s); delete x.updatedAt; return x; });
        return { op: 'upsert_course', course: cc };
      })
    };
  }

  /* ---------- 跨设备合并（带墓碑的逐条目最后写入优先） ---------- */
  function mergeDocs(a, b) {
    const out = emptyData();
    const newerMeta = (a.meta.updatedAt || '') >= (b.meta.updatedAt || '') ? a.meta : b.meta;
    out.meta = Object.assign({}, newerMeta, { rev: Math.max(a.meta.rev || 0, b.meta.rev || 0), updatedAt: [a.meta.updatedAt, b.meta.updatedAt].filter(Boolean).sort().pop() || null });
    const tomb = Object.assign({}, b.tombstones || {});
    Object.keys(a.tombstones || {}).forEach(k => { if (!tomb[k] || a.tombstones[k] > tomb[k]) tomb[k] = a.tombstones[k]; });
    const ids = [];
    a.courses.concat(b.courses).forEach(c => { if (!ids.includes(c.id)) ids.push(c.id); });
    ids.forEach(id => {
      const ca = a.courses.find(c => c.id === id), cb = b.courses.find(c => c.id === id);
      let base;
      if (ca && cb) base = (ca.updatedAt || '') >= (cb.updatedAt || '') ? ca : cb; else base = ca || cb;
      if (tomb[id] && tomb[id] >= (base.updatedAt || '')) return;
      const c = clone(base);
      const sids = [];
      ((ca && ca.sessions) || []).concat((cb && cb.sessions) || []).forEach(s => { if (!sids.includes(s.id)) sids.push(s.id); });
      c.sessions = [];
      sids.forEach(sid => {
        const sa = ca && ca.sessions.find(s => s.id === sid), sb = cb && cb.sessions.find(s => s.id === sid);
        const pick = sa && sb ? ((sa.updatedAt || '') >= (sb.updatedAt || '') ? sa : sb) : (sa || sb);
        const tk = id + '/' + sid;
        if (tomb[tk] && tomb[tk] >= (pick.updatedAt || '')) return;
        c.sessions.push(clone(pick));
      });
      out.courses.push(c);
    });
    out.courses.sort((x, y) => (x.order || 0) - (y.order || 0));
    out.tombstones = tomb;
    return out;
  }
  /** 把当前数据替换为 target（恢复备份/回滚），并为发生变化的条目刷新 updatedAt、为被移除的条目写墓碑，保证之后同步不会把旧状态“复活”。 */
  function reconcile(cur, target, nowIso) {
    const now = nowIso || new Date().toISOString();
    const t = clone(target);
    t.tombstones = clone(cur.tombstones || {});
    t.meta = Object.assign({}, t.meta, { rev: (cur.meta.rev || 0) + 1, updatedAt: now });
    t.courses.forEach(c => {
      const cc = cur.courses.find(x => x.id === c.id);
      if (!cc) { c.updatedAt = now; delete t.tombstones[c.id]; c.sessions.forEach(s => { s.updatedAt = now; }); return; }
      c.updatedAt = stable(courseCore(c)) === stable(courseCore(cc)) ? cc.updatedAt : now;
      c.sessions.forEach(s => {
        const cs = cc.sessions.find(x => x.id === s.id);
        if (!cs) { s.updatedAt = now; delete t.tombstones[c.id + '/' + s.id]; }
        else s.updatedAt = stable(sessionCore(s)) === stable(sessionCore(cs)) ? cs.updatedAt : now;
      });
      cc.sessions.forEach(cs => { if (!c.sessions.some(s => s.id === cs.id)) t.tombstones[c.id + '/' + cs.id] = now; });
    });
    cur.courses.forEach(cc => { if (!t.courses.some(c => c.id === cc.id)) t.tombstones[cc.id] = now; });
    return t;
  }

  /* ---------- 导出 ---------- */
  function toCSV(data) {
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const rows = [['课程', '课程ID', '课次ID', '标签', '周次', '时段', '日期', '星期', '开始', '结束', '状态', '状态代码', '备注']];
    data.courses.forEach(c => sortSessions(c.sessions).forEach(s => rows.push([
      c.name, c.id, s.id, s.label, s.week == null ? '' : s.week, s.slot, s.date, weekdayLabel(s.date), s.start, s.end, STATUS_LABEL[s.status], s.status, s.note
    ])));
    return '﻿' + rows.map(r => r.map(q).join(',')).join('\r\n');
  }
  function countAll(data) {
    return { courses: data.courses.length, sessions: data.courses.reduce((n, c) => n + c.sessions.length, 0) };
  }

  /* ---------- 给 AI 的说明 ---------- */
  const PATCH_SPEC = [
    '【补丁格式】输出一个 JSON 对象：{"format":"' + PATCH_FORMAT + '","description":"一句话说明","ops":[ ... ]}',
    'ops 按顺序执行；没有被提到的课程和课次不会被改动。可用操作：',
    '1. set_status（最常用）：{"op":"set_status","course":"课程id","matches":[{"label":"W12A"},{"date":"2026-12-17"}],"status":"absent","note":"可选：替换备注","appendNote":"可选：追加备注"}',
    '2. update_session：{"op":"update_session","course":"课程id","match":{"id":"课次id"},"set":{"date":"2026-12-17","start":"09:00","end":"10:30","label":"W12B","status":"present","note":"","tentative":false}}',
    '3. upsert_session（新增或按 id/日期更新）：{"op":"upsert_session","course":"课程id","session":{"id":"可省略","date":"2026-12-22","start":"14:55","end":"16:25","week":13,"slot":"A","label":"W13A","status":"none","note":""}}',
    '4. delete_session：{"op":"delete_session","course":"课程id","match":{"id":"课次id"}}',
    '5. upsert_course（新增或更新课程，可同时带 sessions）：{"op":"upsert_course","course":{"id":"英文小写短id","name":"课程名","teacher":"","room":"","color":"pink|lavender|mint|peach|sky|lemon","note":"","policy":{...},"sessions":[...]}}',
    '6. set_policy：{"op":"set_policy","course":"课程id","policy":{"mode":"fixed|fraction|unset","fixed":5,"ratio":[1,3],"lateEquivalent":3,"excusedCountsAsAbsence":false}}',
    '7. delete_course：{"op":"delete_course","course":"课程id"}（仅在用户明确要求删除时使用）',
    '8. add_fuzzy（记不清日期的出勤，如“大约缺席过3次但不记得哪几次”）：{"op":"add_fuzzy","course":"课程id","status":"absent|present|late","count":3,"note":"说明"}；之后若查清了具体日期，先用 set_status 标记课次，再用 {"op":"remove_fuzzy","course":"课程id","id":"记录id"} 移除对应的模糊记录，避免重复计算。',
    'set_status 可附带 "guess":true，表示该状态仅凭用户记忆、尚未核对；用户确认后改为 false。',
    'match 可用：id、label（如 W2B）、date（YYYY-MM-DD）、week+slot；必须唯一匹配到一个课次。',
    'status 取值：none 未记录 / present 出席 / absent 缺席 / late 迟到 / early 早退 / excused 请假 / cancelled 停课 / expected 预计缺席。',
    'policy：mode=fixed 表示最多缺席 fixed 次；mode=fraction 表示缺席不超过总课次（不含停课）的 ratio[0]/ratio[1]；lateEquivalent=N 表示每 N 次迟到/早退折算 1 次缺席（0 为不折算）；excusedCountsAsAbsence 表示请假是否计入缺席。',
    '【必须遵守】',
    '- 只输出 JSON（一个代码块），不要在 JSON 里写注释。',
    '- 只有用户明确说明某节课已经发生，才能标为 present/absent/late/early；尚未发生的课绝不能标为 absent。计划缺席请用 expected。',
    '- 信息不确定时不要猜测：在回复里向用户确认，或把疑点写进备注。用户明确说“记不清/大概”的内容，用 add_fuzzy 或 guess:true 如实记录，不要编造具体日期。',
    '- 日期用 YYYY-MM-DD，时间用 24 小时制 HH:MM，时区 Asia/Tokyo。',
    '- 优先用现有课次的 id 或 label 匹配，不要新建重复课次；课程用下方索引里的 id。',
    '- 不要输出完整数据文件来覆盖网站数据，只输出增量补丁。'
  ].join('\n');

  function compactIndex(data) {
    return data.courses.map(c => {
      const head = '■ ' + c.name + '  [course id: ' + c.id + ']  规则：' + policyText(c.policy) + (c.note ? '  备注：' + c.note : '');
      const rows = sortSessions(c.sessions).map(s =>
        '  ' + s.id + ' | ' + (s.label || '-') + ' | ' + s.date + ' ' + weekdayLabel(s.date) + ' ' + (s.start || '') + (s.end ? '-' + s.end : '') + ' | ' + s.status + (s.guess ? ' | [凭记忆]' : '') + (s.note ? ' | ' + s.note : ''));
      const fz = (c.fuzzy || []).map(f => '  [记不清] id ' + f.id + ' | ' + STATUS_LABEL[f.status] + ' 约 ' + f.count + ' 次' + (f.note ? ' | ' + f.note : ''));
      return head + '\n' + rows.concat(fz).join('\n');
    }).join('\n\n');
  }
  function buildAIBrief(data) {
    const t = nowJST();
    return [
      '你是「抽卡银行」里“出勤”页的数据助手。用户会给你课表/出勤的照片或文字。请据此生成一段【增量更新补丁 JSON】，用户会把它粘贴到出勤页的「导入」里，页面会先展示预览，确认后才合并。出勤数据只存在用户这台设备里，不会上传，所以不要让用户把数据发到别的地方。',
      '今天是 ' + t.date + '（' + weekdayLabel(t.date) + '），时区 Asia/Tokyo。',
      '', PATCH_SPEC, '',
      '【当前网站数据索引】（课次 id | 标签 | 日期 | 状态 | 备注）',
      compactIndex(data)
    ].join('\n');
  }

  return {
    APP_VERSION, SCHEMA, PATCH_FORMAT, isSchema, isPatchFormat, TZ, STATUSES, STATUS_LABEL, COLORS, PATCH_SPEC,
    clone, stable, uid, pad, isDate, isTime, addDays, weekdayLabel, nowJST, sortSessions, isPastSession,
    normStatus, normPolicy, emptyData, newCourse, newSession, sessionId, normalizeData,
    computeStats, applyPatch, summarizeReport, dataToPatch, mergeDocs, reconcile, toCSV, countAll,
    policyText, normFuzzy, overallStats, buildAIBrief, compactIndex, findCourse
  };
});
