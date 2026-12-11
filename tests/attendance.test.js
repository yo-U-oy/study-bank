// 出勤规则测试：node --test tests/attendance.test.js
// 用的是自己造的小数据，不含任何个人记录。
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../attendance.js');
const NOW = { date: '2026-12-10', time: '12:00' };
const doc = () =>
  A.normalizeData({
    courses: [
      {
        id: 'eng',
        name: 'English',
        policy: { mode: 'fraction', ratio: [1, 3] },
        sessions: ['2026-10-01', '2026-10-08', '2026-10-15', '2026-10-22', '2026-10-29', '2026-11-05'].map((date, i) => ({ date, start: '09:00', end: '10:30', week: i + 1, label: 'W' + (i + 1), status: 'none' })),
      },
      { id: 'jp', name: 'Japan', policy: { mode: 'fixed', fixed: 5 }, sessions: [{ date: '2026-12-14', start: '13:10', status: 'none' }] },
    ],
  }).data;
const patch = ops => ({ format: A.PATCH_FORMAT, ops });

test('停课不进分母，未来的课不算缺席', () => {
  let d = doc();
  d = A.applyPatch(d, patch([
    { op: 'set_status', course: 'eng', matches: [{ label: 'W1' }, { label: 'W2' }], status: 'present' },
    { op: 'set_status', course: 'eng', match: { label: 'W3' }, status: 'absent' },
    { op: 'set_status', course: 'eng', match: { label: 'W4' }, status: 'cancelled' },
  ])).data;
  const st = A.computeStats(d.courses[0], NOW);
  assert.equal(st.present, 2);
  assert.equal(st.absent, 1);
  assert.equal(st.scheduled, 5);
  assert.equal(st.maxAbsent, 1);
  assert.equal(st.rate, 2 / 3);
  const jp = A.computeStats(d.courses[1], NOW);
  assert.equal(jp.absent, 0);
  assert.equal(jp.remaining, 1);
});

test('补丁是幂等的，出错的操作被跳过，不影响别的课程', () => {
  const d0 = doc();
  const p = patch([
    { op: 'set_status', course: 'eng', match: { label: 'W1' }, status: 'present' },
    { op: 'set_status', course: 'nope', match: { label: 'W1' }, status: 'present' },
  ]);
  const r1 = A.applyPatch(d0, p);
  assert.deepEqual(r1.summary, { ok: 1, noop: 0, error: 1 });
  const r2 = A.applyPatch(r1.data, p);
  assert.deepEqual(r2.summary, { ok: 0, noop: 1, error: 1 });
  assert.equal(JSON.stringify(r1.data.courses[1]), JSON.stringify(d0.courses[1]));
});

test('记不清的记录计入缺席和待补记，可以移除；凭记忆标记可写入', () => {
  let d = doc();
  const r = A.applyPatch(d, patch([
    { op: 'add_fuzzy', course: 'eng', id: 'f1', status: 'absent', count: 2, note: '日期不详' },
    { op: 'set_status', course: 'eng', match: { label: 'W1' }, status: 'present', guess: true },
  ]));
  const st = A.computeStats(r.data.courses[0], NOW);
  assert.equal(st.effAbsent, 2);
  assert.equal(st.fuzzyTotal, 2);
  assert.equal(st.pendingPast, 3);
  assert.equal(r.data.courses[0].sessions[0].guess, true);
  const r2 = A.applyPatch(r.data, patch([{ op: 'remove_fuzzy', course: 'eng', id: 'f1' }]));
  assert.equal(A.computeStats(r2.data.courses[0], NOW).effAbsent, 0);
  assert.ok(A.buildAIBrief(r.data).includes('记不清'));
});

test('迟到折算、请假是否计入缺席', () => {
  let d = doc();
  d = A.applyPatch(d, patch([
    { op: 'set_policy', course: 'eng', policy: { mode: 'fixed', fixed: 3, lateEquivalent: 2, excusedCountsAsAbsence: true } },
    { op: 'set_status', course: 'eng', matches: [{ label: 'W1' }, { label: 'W2' }], status: 'late' },
    { op: 'set_status', course: 'eng', match: { label: 'W3' }, status: 'excused' },
  ])).data;
  const st = A.computeStats(d.courses[0], NOW);
  assert.equal(st.lateAsAbsence, 1);
  assert.equal(st.effAbsent, 2);
  assert.equal(st.remainAllow, 1);
});

test('风险标签不用责备的说法', () => {
  const labels = new Set();
  for (const abs of [0, 1, 2, 3, 4]) {
    const d = doc();
    d.courses[0].policy = A.normPolicy({ mode: 'fixed', fixed: 2 });
    d.courses[0].sessions.slice(0, abs).forEach(s => (s.status = 'absent'));
    labels.add(A.computeStats(d.courses[0], NOW).risk.label);
  }
  for (const bad of ['危险', '超限', '失败', '不及格', '警告']) assert.ok(![...labels].some(l => l.includes(bad)), bad);
});

test('总览：总出勤率、按月份', () => {
  let d = doc();
  d = A.applyPatch(d, patch([
    { op: 'set_status', course: 'eng', matches: [{ label: 'W1' }, { label: 'W2' }, { label: 'W6' }], status: 'present' },
    { op: 'set_status', course: 'eng', match: { label: 'W3' }, status: 'absent' },
  ])).data;
  const o = A.overallStats(d, NOW);
  assert.equal(o.held, 4);
  assert.equal(o.attended, 3);
  assert.equal(o.rate, 0.75);
  assert.deepEqual(o.months.map(m => m.ym), ['2026-10', '2026-11']);
});

test('完整数据合并：以更新的为准，不在导入里的课程不会被删除', () => {
  const a = doc();
  const b = A.normalizeData({ courses: [{ id: 'eng', name: 'English', sessions: [{ date: '2026-10-01', start: '09:00', week: 1, status: 'present', updatedAt: '2999-01-01T00:00:00Z' }], updatedAt: '2999-01-01T00:00:00Z' }] }).data;
  const m = A.mergeDocs(a, b);
  assert.equal(m.courses.length, 2);
  assert.equal(m.courses.find(c => c.id === 'eng').sessions.find(s => s.week === 1).status, 'present');
});

test('旧版本带前缀的格式名仍然能读，读出来换成新的', () => {
  const { data: d, warnings } = A.normalizeData({ schema: 'old-attendance/v1', meta: { app: '旧名字', term: 'x' }, courses: [] });
  assert.equal(d.schema, A.SCHEMA);
  assert.equal(d.meta.app, '出勤');
  assert.equal(warnings.length, 0);
  assert.ok(A.isSchema('old-attendance/v1') && A.isSchema('attendance/v1') && !A.isSchema('other/v1'));
  assert.ok(A.isPatchFormat('old-attendance-patch/v1') && A.isPatchFormat(A.PATCH_FORMAT) && !A.isPatchFormat('x'));
});
