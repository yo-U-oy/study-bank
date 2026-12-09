"""长期任务的进度记录：详情窗口里按天显示推进了多少。
用法：python3 tests/ui_progress.py http://localhost:8000
"""
import os, asyncio, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8000'
SETUP = """() => {
  const s = JSON.parse(localStorage.getItem('bank-local-state'));
  const t = Date.parse('2026-12-01T10:00:00+09:00'), D = 86400000;
  s.seq = (s.seq || 0) + 1;
  s.specials.push({ id: 's' + s.seq, kind: 'progress', mode: 'count', name: '读一本书', unit: '页', total: 300, step: 30, cur: 80, paid: 2,
    stepMin: 0, stepTix: 1, stepYen: 0, bonusMin: 0, bonusTix: 0, bonusYen: 0, marks: [], items: [], bonusDone: false,
    hist: [{ t, to: 20 }, { t: t + 3600e3, to: 50 }, { t: t + 2 * D, to: 80 }], created: '2026-12-01', doneAt: null, repeat: null, date: null, due: null });
  localStorage.setItem('bank-local-state', JSON.stringify(s));
  localStorage.setItem('bank-today-page', 'special');
  return 's' + s.seq;
}"""


async def main():
    fails = []
    def check(c, w):
        print(('ok  ' if c else 'FAIL'), w)
        if not c: fails.append(w)
    async with async_playwright() as p:
        b = await getattr(p, os.environ.get('BROWSER', 'chromium')).launch()  # BROWSER=webkit 时用 Safari 的内核
        ctx = await b.new_context(locale='zh-CN', viewport={'width': 390, 'height': 844}, service_workers='block')
        await ctx.route('**/fonts.*/**', lambda r: r.fulfill(status=200, content_type='text/css', body=''))
        pg = await ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.add_init_script("localStorage.setItem('bank-lang','zh')")
        await pg.goto(BASE + '/index.html')
        await pg.click('[data-act=create]')
        gid = await pg.evaluate(SETUP)
        await pg.reload()
        await pg.click(f'[data-act=pg-open][data-id={gid}]')
        await pg.click('.progtl summary')
        t = await pg.inner_text('#layer')
        check('进度记录（2 天）' in t, '显示「进度记录（2 天）」')
        check('12/1' in t and '+50页' in t, '12/1 推进了 50 页')
        check('12/3' in t and '+30页' in t, '12/3 推进了 30 页')
        rows = await pg.locator('.tlrow').all_inner_texts()
        check(rows and rows[0].startswith('12/3'), '新的日期在上面')
        check(not errs, '没有报错 ' + ' '.join(errs))
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
