"""累积大奖：抽奖页显示 S 赏现在是多少；每抽没中会涨；设置里可以关掉（关掉后不显示）。
用法：python3 tests/ui_jackpot.py http://localhost:8000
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
        await pg.add_init_script("localStorage.setItem('bank-lang','zh'); localStorage.setItem('bank-calm','1'); Math.random = () => 0.99;")
        await pg.goto(BASE + '/index.html')
        await pg.click('[data-act=create]')
        await pg.evaluate("""() => { const s = JSON.parse(localStorage.getItem('bank-local-state')); s.tickets = 3;
          localStorage.setItem('bank-local-state', JSON.stringify(s)); }""")
        await pg.reload()
        await pg.click('#tabs [data-tab=draw]')
        t = await pg.inner_text('.jackpot')
        check('2 小时' in t or '120 分钟' in t, '一开始：S 赏现在是 120 分钟 ' + t)
        await pg.click('[data-act=drawall]')
        await pg.wait_for_timeout(1500)
        for _ in range(3):
            if await pg.locator('#layer [data-act=m-close]').count():
                await pg.locator('#layer [data-act=m-close]').first.click()
        t = await pg.inner_text('.jackpot')
        check('2 小时 6 分钟' in t or '126 分钟' in t, '抽了 3 次都没中：涨到 126 分钟 ' + t)
        s = await pg.evaluate("JSON.parse(localStorage.getItem('bank-local-state'))")
        check(s['jackpot'] == 6, '累积的数量存进数据（会同步）')

        await pg.click('#tabs [data-tab=settings]')
        await pg.locator('details summary', has_text='奖池').click()
        await pg.uncheck('#set-jp-on')
        await pg.click('[data-act=save-settings]')
        await pg.wait_for_timeout(200)
        await pg.click('#tabs [data-tab=draw]')
        check(await pg.locator('.jackpot').count() == 0, '关掉以后抽奖页不显示')
        check(not errs, '没有报错 ' + ' '.join(errs))
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
