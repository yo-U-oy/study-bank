"""自定义叫法：把「游戏」「专注」换成自己的词后，界面文字跟着换；任务名、流水这些数据不变；英文界面不显示这一块。
用法：python3 tests/ui_terms.py http://localhost:8000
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
        await pg.add_init_script("if (!localStorage.getItem('bank-lang')) localStorage.setItem('bank-lang','zh')")
        await pg.goto(BASE + '/index.html')
        await pg.click('[data-act=create]')
        # 一个名字里带「专注」的任务：名字是数据，不应该被换掉
        await pg.click('[data-act=edit][data-id=t1]')
        await pg.fill('#t-name', '专注阅读')
        await pg.click('[data-act=m-task-save]')

        await pg.click('#tabs [data-tab=settings]')
        await pg.evaluate("document.querySelector('[data-fold=values]').open = true")  # 叫法在折叠的「奖励数值」里面
        await pg.fill('#term-play', '看剧')
        await pg.fill('#term-focus', '学习')
        await pg.click('[data-act=terms-save]')
        await pg.wait_for_timeout(200)
        s = await pg.evaluate("JSON.parse(localStorage.getItem('bank-local-state'))")
        check(s['settings'].get('terms') == {'play': '看剧', 'focus': '学习'}, '叫法存进设置（会同步）')
        check('看剧' in await pg.inner_text('#tabs'), '底部导航「游戏」变成「看剧」')
        await pg.click('#tabs [data-tab=today]')
        t = await pg.inner_text('#main')
        check('已学习' in t and '已专注' not in t, '今天页「已专注」变成「已学习」')
        check('专注阅读' in t, '任务名里的「专注」不变')
        await pg.click('#tabs [data-tab=draw]')
        t = await pg.inner_text('#main')
        check('开始看剧计时' in t, '「开始游戏计时」变成「开始看剧计时」')
        await pg.click('#tabs [data-tab=today]')
        await pg.click('[data-act=edit][data-id=t1]')
        check(await pg.input_value('#t-name') == '专注阅读', '修改窗口里的任务名保持原样（不会被存成别的字）')
        await pg.click('#layer [data-act=m-close]')

        await pg.click('#tabs [data-tab=settings]')
        await pg.evaluate("document.querySelector('[data-fold=values]').open = true")
        await pg.fill('#term-play', '学习')
        await pg.click('[data-act=terms-save]')
        check('不能一样' in await pg.inner_text('#term-err'), '两个叫法一样：提示')
        await pg.fill('#term-play', '')
        await pg.fill('#term-focus', '')
        await pg.click('[data-act=terms-save]')
        await pg.wait_for_timeout(200)
        check('游戏' in await pg.inner_text('#tabs'), '清空：回到默认叫法')

        await pg.evaluate("localStorage.setItem('bank-lang','en')")
        await pg.reload()
        await pg.click('#tabs [data-tab=settings]')
        check(await pg.locator('#term-play').count() == 0, '英文界面不显示叫法设置')
        check(not errs, '没有报错 ' + ' '.join(errs))
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
