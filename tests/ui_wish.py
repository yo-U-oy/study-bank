"""心愿单：没开零花钱时不显示；加心愿、攒够了显示「买了」、买了扣钱记流水、撤销能退回。
用法：python3 tests/ui_wish.py http://localhost:8000
"""
import os, asyncio, sys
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
        await pg.add_init_script("localStorage.setItem('bank-lang','zh')")
        await pg.goto(BASE + '/index.html')
        await pg.click('[data-act=create]')
        await pg.click('#tabs [data-tab=draw]')
        check(await pg.locator('.wishes').count() == 0, '没开零花钱：不显示心愿单')
        await pg.evaluate("""() => { const s = JSON.parse(localStorage.getItem('bank-local-state'));
          s.settings.moneyOn = true; s.money = 300; localStorage.setItem('bank-local-state', JSON.stringify(s)); }""")
        await pg.reload()
        await pg.click('#tabs [data-tab=draw]')
        await pg.click('[data-act=wish-open]')
        await pg.fill('#wish-name', '耳机')
        await pg.fill('#wish-price', '1000')
        await pg.click('[data-act=wish-save]')
        await pg.click('[data-act=wish-open]')
        await pg.fill('#wish-name', '书')
        await pg.fill('#wish-price', '200')
        await pg.click('[data-act=wish-save]')
        t = await pg.inner_text('.wishes')
        check('已经攒了 30%' in t, '耳机：已经攒了 30%')
        check(await pg.locator('[data-act=wish-buy]').count() == 1, '只有书攒够了，只有一个「买了」')
        await pg.click('[data-act=wish-buy]')
        await pg.click('[data-act=m-ok]')
        await pg.wait_for_timeout(200)
        s = await pg.evaluate("JSON.parse(localStorage.getItem('bank-local-state'))")
        check(s['money'] == 100, '买了：零花钱 300 → 100')
        logs = await pg.evaluate("JSON.stringify(JSON.parse(localStorage.getItem('bank-local-logs')))")
        check('心愿：书' in logs, '流水里记了「心愿：书」')
        check('已经买了：书' in await pg.inner_text('.wishes'), '显示已经买了')
        u = pg.locator('#toasts [data-act=undo], [data-act=undo]')
        if await u.count():
            await u.first.click()
            await pg.wait_for_timeout(200)
            s = await pg.evaluate("JSON.parse(localStorage.getItem('bank-local-state'))")
            check(s['money'] == 300, '撤销：钱退回来')
        check(not errs, '没有报错 ' + ' '.join(errs))
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
