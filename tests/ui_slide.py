"""完成特别任务的两步确认：点「完成」→ 窗口里把滑块拖到底。拖一半松手不算；拖到底才发奖。
（这是作者特意要的两步确认；Safari 上的拖动和 Chrome 不完全一样，所以 WebKit 上也要跑）
用法：python3 tests/ui_slide.py http://localhost:8000
"""
import asyncio, os, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8000'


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
        await pg.add_init_script("localStorage.setItem('bank-lang','zh'); localStorage.setItem('bank-today-page','special');")
        await pg.goto(BASE + '/index.html')
        await pg.click('[data-act=create]')
        await pg.evaluate("""() => { const s = JSON.parse(localStorage.getItem('bank-local-state'));
          s.specials.push({ id: 'sx', name: '', repeat: null, date: null, bonusTix: 0, bonusMin: 0, bonusYen: 0, bonusDone: false,
            items: [{ id: 'ix', name: '寄信', min: 0, tix: 2, yen: 0, done: false }] });
          localStorage.setItem('bank-local-state', JSON.stringify(s)); }""")
        await pg.reload()
        tickets = lambda: pg.evaluate("JSON.parse(localStorage.getItem('bank-local-state')).tickets")
        t0 = await tickets()
        for i in range(await pg.locator('[data-act=sp-filter]').count()):
            if await pg.locator('[data-act=sp-done][data-i=ix]').count():
                break
            await pg.locator('[data-act=sp-filter]').nth(i).click()
        await pg.click('[data-act=sp-done][data-i=ix]')
        knob, track = pg.locator('#spKnob'), pg.locator('#spTrack')
        kb, tb = await knob.bounding_box(), await track.bounding_box()
        y = kb['y'] + kb['height'] / 2

        async def drag(to_x):
            await pg.mouse.move(kb['x'] + kb['width'] / 2, y)
            await pg.mouse.down()
            for i in range(1, 11):
                await pg.mouse.move(kb['x'] + kb['width'] / 2 + (to_x - kb['x']) * i / 10, y)
            await pg.mouse.up()
            await pg.wait_for_timeout(1800)

        await drag(tb['x'] + tb['width'] * 0.5)
        check(await tickets() == t0 and await pg.locator('#spKnob').count() == 1, '拖一半松手：不算，滑块回去')
        await drag(tb['x'] + tb['width'] - 2)
        check(await tickets() == t0 + 2, '拖到底：完成，发 2 张券')
        check(await pg.locator('#spKnob').count() == 0, '窗口关掉')
        check(not errs, '没有报错 ' + ' '.join(errs))
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
