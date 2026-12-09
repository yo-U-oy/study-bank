"""任务模板：每个模板都能加进导入框、预览没有错误、确认后任务真的加上了。
用法：python3 tests/ui_templates.py http://localhost:8000
"""
import os, asyncio, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8000'


async def main():
    fails = []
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
        await pg.click('#tabs [data-tab=settings]')
        await pg.click('[data-act=imp-open]')
        n = await pg.locator('[data-act=imp-tpl]').count()
        for i in range(n):
            await pg.locator('[data-act=imp-tpl]').nth(i).click()
        lines = (await pg.input_value('#imp-text')).strip().split('\n')
        await pg.click('[data-act=imp-preview]')
        txt = await pg.inner_text('#layer')
        before = await pg.evaluate("JSON.parse(localStorage.getItem('bank-local-state'))")
        await pg.click('[data-act=imp-ok]')
        await pg.wait_for_timeout(200)
        after = await pg.evaluate("JSON.parse(localStorage.getItem('bank-local-state'))")
        added = len(after['tasks']) + len(after['specials']) - len(before['tasks']) - len(before['specials'])
        for cond, what in [
            (n >= 5, f'有 {n} 个模板'),
            (len(lines) >= n, '每个模板都加进了输入框'),
            ('看不懂' not in txt and '不对' not in txt, '预览里没有错误'),
            (added >= 6, f'确认后加上了 {added} 组任务'),
            (not errs, '没有报错 ' + ' '.join(errs)),
        ]:
            print(('ok  ' if cond else 'FAIL'), what)
            if not cond: fails.append(what)
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
