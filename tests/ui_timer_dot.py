"""计时中的小点：开始计时、收起计时界面后，不管在哪一页，底部导航对应的那一格都有一个小点；
暂停时是空心的；结束后消失。游戏计时的点在「游戏」那一格。
用法：python3 tests/ui_timer_dot.py http://localhost:8000
"""
import asyncio, os, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8000'
DOT = """sel => { const el = document.querySelector('#tabs [data-tab=' + sel + ']'); const a = getComputedStyle(el, '::after');
  return a.content === 'none' || a.content === 'normal' ? '' : (a.backgroundColor === 'rgba(0, 0, 0, 0)' ? 'hollow' : 'solid'); }"""


async def main():
    fails = []
    def check(c, w):
        print(('ok  ' if c else 'FAIL'), w)
        if not c: fails.append(w)
    async with async_playwright() as p:
        b = await getattr(p, os.environ.get('BROWSER', 'chromium')).launch()  # BROWSER=webkit 时用 Safari 的内核
        for vp in [{'width': 390, 'height': 844}, {'width': 1180, 'height': 820}]:
            ctx = await b.new_context(locale='zh-CN', viewport=vp, service_workers='block')
            await ctx.route('**/fonts.*/**', lambda r: r.fulfill(status=200, content_type='text/css', body=''))
            pg = await ctx.new_page()
            errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.add_init_script("localStorage.setItem('bank-lang','zh');")
            await pg.goto(BASE + '/index.html')
            await pg.click('[data-act=create]')
            w = str(vp['width'])
            dot = lambda s: pg.evaluate(DOT, s)
            check(await dot('today') == '' and await dot('draw') == '', w + ' 没在计时：没有小点')
            await pg.click('[data-act=start][data-id=t1]')
            await pg.click('[data-act=ov-close]')
            await pg.click('#tabs [data-tab=settings]')
            check(await dot('today') == 'solid' and await dot('draw') == '', w + ' 学习计时中、在设置页：「今天」上有小点')
            check('正在计时' in (await pg.get_attribute('#tabs [data-tab=today]', 'aria-label') or ''), w + ' 读屏软件也能知道在计时')
            await pg.click('#tabs [data-tab=today]')
            await pg.click('.running >> nth=0')
            await pg.click('#layer [data-act=pause]')
            await pg.click('[data-act=ov-close]')
            check(await dot('today') == 'hollow', w + ' 暂停：空心的点')
            await pg.click('.running >> nth=0')
            await pg.click('#layer [data-act=pause]')
            await pg.click('#layer [data-act=stop]')
            await pg.wait_for_timeout(300)
            while await pg.locator('#layer .modal').count():  # 结束后可能有结算窗口
                btn = pg.locator('#layer .modal button.primary, #layer .modal [data-act=m-close]').first
                if not await btn.count(): break
                await btn.click()
                await pg.wait_for_timeout(200)
            check(await pg.evaluate('!S.timer') and await dot('today') == '', w + ' 结束：小点消失')
            check(await pg.get_attribute('#tabs [data-tab=today]', 'aria-label') is None, w + ' 结束：按钮名字恢复')
            await pg.evaluate("() => { S.bank = 60; save(); render(); }")
            await pg.click('#tabs [data-tab=draw]')
            await pg.click('[data-act=play] >> nth=0')
            await pg.wait_for_timeout(200)
            if await pg.locator('[data-act=ov-close]').count():
                await pg.click('[data-act=ov-close]')
            check(await pg.evaluate("S.timer && S.timer.kind") == 'play' and await dot('draw') == 'solid' and await dot('today') == '', w + ' 游戏计时：「游戏」上有小点')
            check(not errs, w + ' 没有报错 ' + ' '.join(errs))
            await ctx.close()
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
