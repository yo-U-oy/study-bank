"""本地空间：设置里显示用了多少；快满时提醒；存不进去时弹提示（不再悄悄失败）。
用法：python3 tests/ui_storage.py http://localhost:8000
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

        async def settings_text():
            await pg.click('#tabs [data-tab=settings]')
            for i in range(await pg.locator('details:not([open]) > summary').count()):
                await pg.locator('details:not([open]) > summary').first.click()
            return await pg.inner_text('#main')

        t = await settings_text()
        check('这台设备上的数据：' in t and 'KB' in t, '设置里显示用了多少空间')
        check('快满了' not in t, '平时不提醒')
        await pg.evaluate("localStorage.setItem('filler', 'x'.repeat(3.6 * 1024 * 1024))")
        await pg.click('#tabs [data-tab=today]')
        t = await settings_text()
        check('快满了' in t, '超过 3.5 MB 时提醒导出')
        await pg.evaluate("localStorage.removeItem('filler')")

        await pg.evaluate("""() => { const orig = Storage.prototype.setItem;
          Storage.prototype.setItem = function (k, v) { if (k === 'bank-local-state') throw new DOMException('full', 'QuotaExceededError'); return orig.call(this, k, v); }; }""")
        await pg.click('#tabs [data-tab=draw]')
        await pg.click('[data-act=deduct]')
        await pg.fill('#ded', '5')
        await pg.click('[data-act=m-deduct]')
        await pg.wait_for_timeout(200)
        check('没能保存到这台设备' in await pg.inner_text('#toasts'), '存不进去时弹出提示')
        check(not errs, '没有报错 ' + ' '.join(errs))
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
