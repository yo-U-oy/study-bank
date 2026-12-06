"""只改名字时不问「什么时候生效」：改名字直接生效；改了别的（门槛等）照常问；新建也照常问。
用法：python3 tests/ui_when.py http://localhost:8000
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
        when_visible = lambda: pg.locator('#layer fieldset.when').is_visible()

        await pg.click('[data-act=edit][data-id=t1]')
        check(await when_visible(), '刚打开修改窗口：显示「什么时候生效」')
        await pg.fill('#t-name', '背单词')
        check(not await when_visible(), '只改了名字：藏起来')
        check(await pg.locator('#layer .whennote').is_visible(), '显示「只改了名字，保存后马上生效」')
        await pg.fill('#t-th', '25')
        check(await when_visible(), '又改了门槛：重新显示')
        await pg.fill('#t-th', str((await state())['tasks'][0]['threshold']))
        check(not await when_visible(), '门槛改回原样：又藏起来')
        await pg.click('[data-act=m-task-save]')
        await pg.wait_for_timeout(200)
        s = await state()
        check(s['tasks'][0]['name'] == '背单词' and not s['scheduled'], '保存：名字马上改了，没有排队')

        await pg.click('[data-act=add][data-g=daily]')
        await pg.fill('#t-name', '新任务')
        check(await when_visible(), '新建任务：照常问')
        await pg.click('#layer [data-act=m-close]')

        await pg.click('[data-act=tpage][data-p=special]')
        await pg.wait_for_timeout(200)
        gid = s['specials'][0]['id']
        for i in range(await pg.locator('[data-act=sp-filter]').count()):
            if await pg.locator(f'[data-act=sp-edit][data-id={gid}]').count():
                break
            await pg.locator('[data-act=sp-filter]').nth(i).click()
        await pg.locator(f'[data-act=sp-edit][data-id={gid}]').first.click()
        check(await when_visible(), '修改特别任务：先显示')
        await pg.fill('#sp-n0', '改过名字的任务')
        check(not await when_visible(), '特别任务只改名字：藏起来')
        await pg.click('[data-act=sp-save]')
        await pg.wait_for_timeout(200)
        s = await state()
        check(s['specials'][0]['items'][0]['name'] == '改过名字的任务' and not s['scheduled'], '特别任务改名马上生效')
        check(not errs, '没有报错 ' + ' '.join(errs))
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
