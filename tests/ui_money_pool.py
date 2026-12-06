"""零花钱奖池：刚打开零花钱时套用推荐奖池（只有传说是日元）；已经打开的可以点「填入推荐的零花钱奖池」再保存。
用法：python3 tests/ui_money_pool.py http://localhost:8000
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
        state = lambda: pg.evaluate("JSON.parse(localStorage.getItem('bank-local-state'))")
        await pg.click('#tabs [data-tab=settings]')
        await pg.locator('details summary', has_text='奖池').click()
        await pg.check('input[name=set-mode][value=mix]')
        await pg.click('[data-act=save-settings]')
        await pg.wait_for_timeout(200)
        pool = (await state())['settings']['pool']
        check([x['k'] for x in pool if x.get('u') == 'y'] == ['S'] and pool[0]['p'] == 3.5, '刚打开零花钱：只有传说是日元（3.5%）')
        # 模拟老的奖池（S、A 都是日元），再用按钮换成推荐的
        await pg.evaluate("""() => { const s = JSON.parse(localStorage.getItem('bank-local-state'));
          s.settings.pool = [{k:'S',p:2,m:1000,u:'y'},{k:'A',p:8,m:300,u:'y'},{k:'B',p:20,m:30},{k:'C',p:30,m:15},{k:'D',p:40,m:10}];
          localStorage.setItem('bank-local-state', JSON.stringify(s)); }""")
        await pg.reload()
        await pg.click('#tabs [data-tab=settings]')
        if not await pg.locator('[data-act=pool-recommend]').is_visible():
            await pg.locator('details summary', has_text='奖池').click()
        await pg.click('[data-act=pool-recommend]')
        check((await state())['settings']['pool'][1].get('u') == 'y', '只是填进输入框，还没保存')
        await pg.click('[data-act=save-settings]')
        await pg.wait_for_timeout(200)
        pool = (await state())['settings']['pool']
        check(pool[1].get('u') is None and pool[1]['m'] == 60 and pool[4]['m'] == 12, '保存后：A 回到 60 分钟，D 12 分钟')
        check(not errs, '没有报错 ' + ' '.join(errs))
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
