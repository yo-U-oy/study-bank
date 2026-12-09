"""打勾 / 计数任务：在修改窗口里选「怎么记」；计数任务按数量记，满了算完成；打勾任务显示「勾选」。
用法：python3 tests/ui_count.py http://localhost:8000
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

        await pg.click('[data-act=edit][data-id=t1]')
        await pg.select_option('#t-how', 'count')
        check(await pg.locator('#t-goal').count() == 1 and await pg.locator('#t-th').count() == 0, '选「计数」：出现数量和单位，不再问满多少分钟')
        await pg.fill('#t-name', '背单词')
        await pg.fill('#t-goal', '20')
        await pg.fill('#t-unit', '个')
        await pg.click('[data-act=m-task-save]')
        await pg.wait_for_timeout(200)
        t = (await state())['tasks'][0]
        check(t['manual'] and t['goal'] == 20 and t['unit'] == '个', '保存成计数任务：20 个')
        card = pg.locator('.card', has_text='背单词')
        txt = await card.inner_text()
        check('计数' in txt and '0/20' in txt, '卡片显示「计数」和 0/20 个')

        await card.locator('[data-act=count-open]').click()
        await pg.fill('#cnt-n', '12')
        await pg.click('[data-act=cnt-save]')
        await pg.wait_for_timeout(200)
        check('12/20' in await card.inner_text(), '记 12 个：12/20')
        await card.locator('[data-act=count-open]').click()
        await pg.click('[data-act=cnt-quick]:has-text("剩下的")')
        check(await pg.input_value('#cnt-n') == '8', '「剩下的 8」一键填好')
        await pg.click('[data-act=cnt-save]')
        await pg.wait_for_timeout(200)
        txt = await card.inner_text()
        check('20/20' in txt and '已完成' in txt, '记满 20 个：完成')
        s = await state()
        check(s['today']['rewarded'].get('t1') is True, '照常算作每日任务完成')
        await pg.click('#toasts [data-act=undo]')
        await pg.wait_for_timeout(200)
        check('12/20' in await card.inner_text(), '撤销：回到 12/20')

        await pg.click('[data-act=edit][data-id=t2]')
        await pg.select_option('#t-how', 'check')
        await pg.click('[data-act=m-task-save]')
        await pg.wait_for_timeout(200)
        check(await pg.locator('[data-act=check][data-id=t2]').count() == 1, '打勾任务：显示「勾选」按钮')
        check(not errs, '没有报错 ' + ' '.join(errs))
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
