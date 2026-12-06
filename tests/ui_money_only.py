"""只有零花钱（不玩游戏）：开户时可以选；界面上没有游戏时间、开始游戏计时、借着玩；抽到的全是日元；设置里可以换回去。
用法：python3 tests/ui_money_only.py http://localhost:8000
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
        await pg.add_init_script("localStorage.setItem('bank-lang','zh'); localStorage.setItem('bank-calm','1');")
        await pg.goto(BASE + '/index.html')
        await pg.click('[data-act=create-money]')
        state = lambda: pg.evaluate("JSON.parse(localStorage.getItem('bank-local-state'))")
        s = await state()
        check(s['tickets'] == 3 and s['bank'] == 0 and s['settings'].get('noGame'), '开户：3 张券、没有游戏时间、只有零花钱')
        check('抽奖' in await pg.inner_text('#tabs') and '游戏' not in await pg.inner_text('#tabs'), '底部导航叫「抽奖」')
        for tab in ['today', 'draw']:
            await pg.click(f'#tabs [data-tab={tab}]')
            check('游戏' not in await pg.inner_text('#main'), f'{tab} 页上没有「游戏」')
        check(await pg.locator('[data-act=play]').count() == 0, '没有「开始游戏计时」')
        await pg.click('[data-act=drawall]')
        await pg.wait_for_timeout(1500)
        for _ in range(3):
            if await pg.locator('#layer [data-act=m-close]').count():
                await pg.locator('#layer [data-act=m-close]').first.click()
        s = await state()
        check(s['money'] > 0 and s['bank'] == 0, f'抽到的全是日元（{s["money"]} 日元）')

        await pg.click('#tabs [data-tab=settings]')
        txt = await pg.inner_text('#main')
        check('借着玩与信用' not in txt and '银行显示' not in txt, '设置里没有借着玩、银行显示')
        await pg.locator('details summary', has_text='奖池').click()
        check(await pg.locator('input[name=set-mode][value=money]').is_checked(), '奖励方式选的是「只有零花钱」')
        await pg.check('input[name=set-mode][value=time]')
        await pg.click('[data-act=save-settings]')
        await pg.wait_for_timeout(200)
        s = await state()
        check(not s['settings'].get('noGame') and not s['settings'].get('moneyOn') and all(x.get('u') != 'y' for x in s['settings']['pool']), '换成「只有游戏时间」：奖池全是分钟')
        check('游戏' in await pg.inner_text('#tabs'), '底部导航回到「游戏」')
        check(not errs, '没有报错 ' + ' '.join(errs))
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
