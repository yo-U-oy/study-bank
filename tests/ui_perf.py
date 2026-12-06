"""速度：放进两年的流水（约 1 MB），打开 App、打开全部流水、记一笔都不能太慢。
（以前打开全部流水时每一天都重新读一遍整份数据，两年的数据要等将近 2 秒。）
用法：python3 tests/ui_perf.py http://localhost:8000
"""
import os, asyncio, sys, time
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8000'
GEN = """(days) => {
  const logs = {}, t0 = Date.parse('2026-12-07T10:00:00+09:00');
  for (let d = 0; d < days; d++) {
    const t = t0 - d * 86400000, k = new Date(t + 5 * 3600e3).toISOString().slice(0, 10), e = [], s = [];
    for (let i = 0; i < 15; i++) e.push({ t: t + i * 60000, a: d * 20 + i, label: '专注满 30 分钟（今日第 1 张时长券）', min: 0, tix: 1 });
    for (let i = 0; i < 5; i++) s.push({ a: d * 20 + i, name: '背单词', start: t + i * 3600e3, sec: 1800 });
    logs[k] = { entries: e, sessions: s };
  }
  localStorage.setItem('bank-local-logs', JSON.stringify(logs));
}"""
LIMITS = {'打开 App': 1500, '打开全部流水': 300, '记一笔流水': 200}


async def main():
    fails = []
    async with async_playwright() as p:
        b = await getattr(p, os.environ.get('BROWSER', 'chromium')).launch()  # BROWSER=webkit 时用 Safari 的内核
        ctx = await b.new_context(locale='zh-CN', viewport={'width': 390, 'height': 844}, service_workers='block')
        await ctx.route('**/fonts.*/**', lambda r: r.fulfill(status=200, content_type='text/css', body=''))
        pg = await ctx.new_page()
        await pg.add_init_script("localStorage.setItem('bank-lang','zh')")
        await pg.goto(BASE + '/index.html')
        await pg.click('[data-act=create]')
        await pg.evaluate(GEN, 730)
        t = time.time()
        await pg.reload()
        await pg.wait_for_selector('#tabs:not([hidden])')
        res = {'打开 App': (time.time() - t) * 1000}
        res['打开全部流水'] = await pg.evaluate("async () => { const t = performance.now(); ledgerKeys = null; openLedger(); await logChain; return performance.now() - t; }")
        res['记一笔流水'] = await pg.evaluate("async () => { const t = performance.now(); logAppend([{ label: 'x', min: 1, tix: 0 }]); await logChain; return performance.now() - t; }")
        for k, ms in res.items():
            ok = ms < LIMITS[k]
            print(('ok  ' if ok else 'FAIL'), f'{k}：{round(ms)} 毫秒（上限 {LIMITS[k]}）')
            if not ok: fails.append(k)
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
