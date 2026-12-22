"""游戏时间兑换成零花钱：银行页的按钮、实时显示要用的分钟数、兑换后时间和钱、流水、设置里改比例（0 关闭）、中英文。
用法：python3 tests/ui_exchange.py http://localhost:8000
"""
import os, asyncio, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8000'


async def run(p, loc, fails):
    def check(c, w):
        print(('ok  ' if c else 'FAIL'), loc, w)
        if not c: fails.append(loc + ' ' + w)
    b = await getattr(p, os.environ.get('BROWSER', 'chromium')).launch()
    ctx = await b.new_context(locale=loc, viewport={'width': 390, 'height': 844}, service_workers='block')
    await ctx.route('**/fonts.*/**', lambda r: r.fulfill(status=200, content_type='text/css', body=''))
    pg = await ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.add_init_script("localStorage.setItem('bank-lang','%s'); localStorage.setItem('bank-calm','1'); window.I18N_MISSING = new Set();" % ('zh' if loc == 'zh-CN' else 'en'))
    await pg.goto(BASE + '/index.html')
    await pg.click('[data-act=create]')
    await pg.wait_for_timeout(800)
    state = lambda: pg.evaluate("JSON.parse(localStorage.getItem('bank-local-state'))")
    await pg.evaluate("() => { const S = JSON.parse(localStorage.getItem('bank-local-state')); S.settings.moneyOn = true; S.settings.moneyCapMonth = 3000; S.bank = 600; localStorage.setItem('bank-local-state', JSON.stringify(S)); }")
    await pg.reload()
    await pg.wait_for_timeout(800)
    await pg.click('#tabs [data-tab=draw]')
    await pg.wait_for_timeout(400)
    check(await pg.locator('[data-act=exchange]').count() == 1, '银行里有兑换按钮')
    await pg.click('[data-act=exchange]')
    await pg.wait_for_timeout(300)
    await pg.fill('#ex-amt', '250')
    await pg.wait_for_timeout(200)
    check('150' in await pg.inner_text('#ex-prev'), '输入后实时显示要用 150 分钟')
    await pg.fill('#ex-amt', '99999')
    await pg.click('[data-act=m-exchange]')
    await pg.wait_for_timeout(200)
    check(await pg.inner_text('#merr') != '', '超过本月上限时有提示')
    await pg.fill('#ex-amt', '250')
    await pg.click('[data-act=m-exchange]')
    await pg.wait_for_timeout(500)
    s = await state()
    check(s['bank'] == 450 and s['money'] == 250 and s['moneyMonth']['paid'] == 250, f'兑换后游戏时间 450 分钟、零花钱 250（{s["bank"]}, {s["money"]}）')
    ents = await pg.evaluate("Object.values(JSON.parse(localStorage.getItem('bank-local-logs')||'{}')).flatMap(d => d.entries).filter(e => e.yen === 250)")
    check(len(ents) == 1 and ents[0]['min'] == -150, '流水里记了 -150 分钟、+250 日元')
    await pg.click('#tabs [data-tab=settings]')
    await pg.wait_for_timeout(300)
    await pg.evaluate("document.querySelectorAll('details.fold').forEach(d => d.open = true)")
    check(await pg.input_value('#set-moneyRate') == '100', '设置里有兑换比例，默认 100')
    await pg.fill('#set-moneyRate', '0')
    await pg.click('[data-act=save-settings]')
    await pg.wait_for_timeout(500)
    await pg.click('#tabs [data-tab=draw]')
    await pg.wait_for_timeout(400)
    check(await pg.locator('[data-act=exchange]').count() == 0, '比例改成 0 后按钮消失')
    check(not errs, f'没有报错 {errs}')
    if loc != 'zh-CN':
        miss = [m for m in await pg.evaluate('[...window.I18N_MISSING]') if any(ord(c) > 0x4e00 for c in m)]
        check(not miss, f'英文没有漏翻 {miss}')
    await b.close()


async def main():
    fails = []
    async with async_playwright() as p:
        for loc in ['zh-CN', 'en-US']:
            await run(p, loc, fails)
    print('\n全部通过' if not fails else '\n失败：%s' % fails)
    sys.exit(1 if fails else 0)

asyncio.run(main())
