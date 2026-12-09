"""英文界面：把这些天新加的窗口都打开一遍（计数、心愿单、流水修正、本周回顾、模板、奖励方式、累积大奖、只有零花钱），检查没有漏翻的中文。
用法：python3 tests/ui_en_new.py http://localhost:8000
"""
import os, asyncio, sys
from datetime import datetime, timezone, timedelta
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8000'
JST = timezone(timedelta(hours=9))


async def run(b, money_only):
    ctx = await b.new_context(locale='en-US', viewport={'width': 390, 'height': 844}, service_workers='block')
    await ctx.route('**/fonts.*/**', lambda r: r.fulfill(status=200, content_type='text/css', body=''))
    pg = await ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.clock.install(time=datetime(2026, 12, 6, 20, 0, tzinfo=JST))  # 周日：有回顾卡片
    await pg.add_init_script("localStorage.setItem('bank-lang','en'); window.I18N_MISSING = new Set(); localStorage.setItem('bank-calm','1');")
    await pg.goto(BASE + '/index.html')
    await pg.click('[data-act=create-money]' if money_only else '[data-act=create]')
    await pg.evaluate("""(mo) => { const s = JSON.parse(localStorage.getItem('bank-local-state'));
      s.tasks[0].manual = true; s.tasks[0].goal = 20; s.tasks[0].unit = 'words';
      if (!mo) { s.settings.moneyOn = true; s.settings.pool[0] = { k: 'S', p: 3.5, m: 1000, u: 'y' }; s.settings.pool[4].p = 38.5; }
      s.settings.jackpot = { on: true, step: 2, maxX: 2 }; s.tickets = 5; s.money = 500; s.wishes = [{ id: 'w1', name: 'Book', price: 300, doneAt: null }];
      localStorage.setItem('bank-local-state', JSON.stringify(s)); }""", money_only)
    await pg.reload()
    if await pg.locator('.reviewcard [data-act=review]').count():
        await pg.click('.reviewcard [data-act=review]')
        await pg.click('#layer [data-act=m-close]')
    await pg.click('[data-act=count-open][data-id=t1]')
    await pg.click('#layer [data-act=m-close]')
    await pg.click('[data-act=edit][data-id=t1]')
    await pg.fill('#t-name', 'Words')
    await pg.click('#layer [data-act=m-close]')
    cjk = []

    # 故意保留中文的：语言切换按钮；流水标签是数据，按设计不翻译（见 AGENTS.md 3.5）
    allow = ('语言 / Language', '中文', '测试礼包')

    async def scan(where):  # 页面上直接出现的中文（没经过 tt 的）
        for line in (await pg.inner_text('body')).split('\n'):
            if any('\u4e00' <= ch <= '\u9fff' for ch in line) and line.strip() not in allow:
                cjk.append(where + '：' + line.strip()[:60])

    await scan('today')
    await pg.click('#tabs [data-tab=draw]')
    await scan('draw')
    if not money_only:
        await pg.click('[data-act=deduct]')
        await pg.fill('#ded', '5')
        await pg.click('[data-act=m-deduct]')
    await pg.click('[data-act=drawall]')
    await pg.wait_for_timeout(1200)
    for _ in range(3):
        if await pg.locator('#layer [data-act=m-close]').count():
            await pg.locator('#layer [data-act=m-close]').first.click()
    await pg.click('[data-act=wish-open]')
    await pg.click('#layer [data-act=m-close]')
    await pg.click('[data-act=wish-buy]')
    await pg.click('#layer [data-act=m-close]')
    await pg.click('#tabs [data-tab=settings]')
    for _ in range(await pg.locator('details:not([open]) > summary').count()):
        await pg.locator('details:not([open]) > summary').first.click()
    await scan('settings')
    await pg.click('[data-act=imp-open]')
    await pg.click('[data-act=imp-tpl][data-i="0"]')
    await pg.click('#layer [data-act=m-close]')
    await pg.click('[data-act=tab][data-tab=ledger]')
    await pg.wait_for_timeout(200)
    await pg.locator('[data-act=note-edit]').first.click()
    if await pg.locator('.fixbox summary').count():
        await pg.click('.fixbox summary')
    await pg.click('#layer [data-act=m-close]')
    miss = await pg.evaluate('Array.from(window.I18N_MISSING || [])') + cjk
    await ctx.close()
    return errs, miss


async def main():
    bad = 0
    async with async_playwright() as p:
        b = await getattr(p, os.environ.get('BROWSER', 'chromium')).launch()  # BROWSER=webkit 时用 Safari 的内核
        for mo in [False, True]:
            errs, miss = await run(b, mo)
            ok = not errs and not miss
            bad += not ok
            print(('ok  ' if ok else 'FAIL'), '英文界面，' + ('只有零花钱' if mo else '游戏时间 + 零花钱'))
            for e in errs: print('    报错：', e)
            for m in miss: print('    漏翻：', m)
        await b.close()
    sys.exit(1 if bad else 0)

asyncio.run(main())
