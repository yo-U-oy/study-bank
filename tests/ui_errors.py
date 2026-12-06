"""意外的错误：弹一次提示、记进 bank-errors（最多 5 条）；设置「关于」里可以复制、清除。
数据自检：坏掉的数字打开时自动修好并提示；更新版本的备份不能导入。
用法：python3 tests/ui_errors.py http://localhost:8000
"""
import os, asyncio, json, sys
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
        await ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
        await ctx.route('**/fonts.*/**', lambda r: r.fulfill(status=200, content_type='text/css', body=''))
        pg = await ctx.new_page()
        await pg.add_init_script("localStorage.setItem('bank-lang','zh')")
        await pg.goto(BASE + '/index.html')
        await pg.click('[data-act=create]')
        await pg.click('#tabs [data-tab=settings]')
        check(await pg.locator('[data-act=err-copy]').count() == 0, '没有出过错：不显示')
        for i in range(7):
            await pg.evaluate(f"setTimeout(() => {{ throw new Error('测试错误 {i}'); }}, 0)")
        await pg.evaluate("() => { Promise.reject(new Error('测试 promise')); }")
        await pg.wait_for_timeout(300)
        toasts = await pg.inner_text('#toasts')
        check(toasts.count('出了点问题') == 1, '只提示一次')
        errs = await pg.evaluate("JSON.parse(localStorage.getItem('bank-errors'))")
        check(len(errs) == 5 and errs[-1]['where'] == 'promise', '最多记 5 条，最新的在最后')
        await pg.click('#tabs [data-tab=today]')
        await pg.click('#tabs [data-tab=settings]')
        for _ in range(await pg.locator('details:not([open]) > summary').count()):
            await pg.locator('details:not([open]) > summary').first.click()
        await pg.click('[data-act=err-copy]')
        await pg.wait_for_timeout(200)
        clip = await pg.evaluate('navigator.clipboard.readText()')
        check('测试 promise' in clip and '最近的错误' in clip, '复制错误信息')
        await pg.click('[data-act=err-clear]')
        check(await pg.evaluate("localStorage.getItem('bank-errors')") is None and await pg.locator('[data-act=err-copy]').count() == 0, '清除后不再显示')

        # 数据自检：坏掉的数字
        await pg.evaluate("""() => { const s = JSON.parse(localStorage.getItem('bank-local-state'));
          s.tickets = -2; s.bank = null; s.settings.segMin = null; localStorage.setItem('bank-local-state', JSON.stringify(s)); }""")
        await pg.reload()
        await pg.wait_for_timeout(300)
        s = await pg.evaluate("JSON.parse(localStorage.getItem('bank-local-state'))")
        check(s['tickets'] == 0 and s['bank'] == 0 and s['settings']['segMin'] == 30, '打开时修好坏掉的数字')
        t = await pg.inner_text('#toasts')
        check('3 处数字不对' in t and '出了点问题' not in t, '提示修了几处（不是「出了点问题」）')
        errs = await pg.evaluate("JSON.parse(localStorage.getItem('bank-errors') || '[]')")
        check(errs and 'repairState' == errs[-1]['where'], '修过的记进错误记录')

        # 更新版本的备份
        newer = json.dumps({'app': 'study-gacha-bank', 'v': 1, 'state': dict(s, v=99), 'logs': {}})
        await pg.click('#tabs [data-tab=settings]')
        await pg.set_input_files('#importfile', files=[{'name': 'b.json', 'mimeType': 'application/json', 'buffer': newer.encode()}])
        await pg.wait_for_timeout(300)
        check('更新版本的 App' in await pg.inner_text('#toasts') and await pg.locator('#layer [data-act=m-ok]').count() == 0, '更新版本的备份：不导入，提醒先更新')
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
