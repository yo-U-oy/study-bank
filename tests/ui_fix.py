"""流水修正：记错的一笔改成正确数量，另记一笔「修正」，余额按差值改；抽奖不能修正；可以撤销。
用法：python3 tests/ui_fix.py http://localhost:8000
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
        bank = lambda: pg.evaluate("JSON.parse(localStorage.getItem('bank-local-state')).bank")
        await pg.click('#tabs [data-tab=draw]')
        await pg.click('[data-act=deduct]')
        await pg.fill('#ded', '30')
        await pg.click('[data-act=m-deduct]')
        check(await bank() == 25, '扣了 30 分钟：55 → 25')
        await pg.click('#tabs [data-tab=settings]')
        await pg.click('[data-act=tab][data-tab=ledger]')
        await pg.wait_for_timeout(200)
        row = pg.locator('.entry').filter(has_text='手动扣除游戏时间').filter(has_not_text='修正：')
        await row.locator('[data-act=note-edit]').click()
        await pg.wait_for_timeout(120)  # 窗口打开 50ms 后会把光标放进备注框，等它放完再填
        await pg.click('.fixbox summary')
        check(await pg.input_value('#fix-min') == '-30', '修正框里填好了原来的数量 -30')
        await pg.fill('#fix-min', '-20')
        await pg.click('[data-act=m-fix]')
        await pg.wait_for_timeout(200)
        check(await bank() == 35, '改成 -20：余额 25 → 35')
        t = await pg.inner_text('#main')
        check('修正：手动扣除游戏时间' in t, '流水里多了一笔「修正」')
        check('已修正' in t, '原来那一笔标上「已修正」')
        await row.locator('[data-act=note-edit]').click()
        await pg.wait_for_timeout(120)  # 窗口打开 50ms 后会把光标放进备注框，等它放完再填
        await pg.click('.fixbox summary')
        check(await pg.input_value('#fix-min') == '-20', '再打开时显示修正后的数量 -20')
        await pg.fill('#fix-min', '-20')
        await pg.click('[data-act=m-fix]')
        check('一样' in await pg.inner_text('#fixerr'), '数量没变：提示不用修正')
        await pg.click('#layer [data-act=m-close]')
        fix_row = pg.locator('.entry', has_text='修正：')
        await fix_row.locator('[data-act=note-edit]').click()
        check(await pg.locator('.fixbox').count() == 0, '「修正」那一笔本身不能再修正')
        await pg.click('#layer [data-act=m-close]')
        await row.locator('[data-act=note-edit]').click()
        await pg.wait_for_timeout(120)  # 窗口打开 50ms 后会把光标放进备注框，等它放完再填
        await pg.click('.fixbox summary')
        await pg.fill('#fix-min', '-10')
        await pg.click('[data-act=m-fix]')
        check(await bank() == 45, '再改成 -10：余额 35 → 45')
        await pg.click('#toasts [data-act=undo]')
        await pg.wait_for_timeout(200)
        check(await bank() == 35, '撤销这次修正：余额回到 35')
        check(not errs, '没有报错 ' + ' '.join(errs))
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
