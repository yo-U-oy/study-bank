"""借零花钱：设置里打开、银行页的借钱按钮、借了之后显示、之后进来的钱先还、流水、撤销、中英文。
用法：python3 tests/ui_loan.py http://localhost:8000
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
    check(await pg.locator('[data-act=borrow]').count() == 0, '默认关闭：没有借钱按钮')
    await pg.click('#tabs [data-tab=settings]')
    await pg.wait_for_timeout(300)
    await pg.evaluate("document.querySelectorAll('details.fold').forEach(d => d.open = true)")
    check(await pg.input_value('#set-moneyLoan') == '0', '设置里有借钱上限，默认 0')
    await pg.fill('#set-moneyLoan', '1500')
    await pg.click('[data-act=save-settings]')
    await pg.wait_for_timeout(500)
    await pg.click('#tabs [data-tab=draw]')
    await pg.wait_for_timeout(400)
    check(await pg.locator('[data-act=borrow]').count() == 1, '设成 1500 后有借钱按钮')
    await pg.click('[data-act=borrow]')
    await pg.wait_for_timeout(300)
    await pg.fill('#bo-amt', '2000')
    await pg.click('[data-act=m-borrow]')
    await pg.wait_for_timeout(200)
    check(await pg.inner_text('#merr') != '', '超过上限时有提示')
    await pg.fill('#bo-amt', '900')
    await pg.click('[data-act=m-borrow]')
    await pg.wait_for_timeout(500)
    s = await state()
    check(s['money'] == 900 and s['debt'] == 900 and s['bank'] == 600, f'借了 900：零花钱 900、欠 900、游戏时间不变（{s["money"]}, {s["debt"]}）')
    check('900' in await pg.inner_text('.bank'), '银行页写了借了 900')
    ents = await pg.evaluate("Object.values(JSON.parse(localStorage.getItem('bank-local-logs')||'{}')).flatMap(d => d.entries).filter(e => e.yen === 900)")
    check(len(ents) == 1, '流水里有「借零花钱」+900')
    # 兑换 250 日元：先还债
    await pg.click('[data-act=exchange]')
    await pg.wait_for_timeout(300)
    await pg.fill('#ex-amt', '250')
    await pg.click('[data-act=m-exchange]')
    await pg.wait_for_timeout(500)
    s = await state()
    check(s['debt'] == 650 and s['money'] == 900, f'兑换的 250 日元先还债：欠 650、零花钱不变（{s["debt"]}, {s["money"]}）')
    ents = await pg.evaluate("Object.values(JSON.parse(localStorage.getItem('bank-local-logs')||'{}')).flatMap(d => d.entries).filter(e => e.yen === -250)")
    check(len(ents) == 1, '流水里有「还借的钱」−250')
    # 撤销兑换，再撤销借钱
    await pg.evaluate('askUndo()')
    await pg.wait_for_timeout(300)
    s = await state()
    check(s['debt'] == 900 and s['money'] == 900 and s['bank'] == 600, '撤销兑换后回到借完的样子')
    await pg.evaluate('askUndo()')
    await pg.wait_for_timeout(300)
    s = await state()
    check(not s.get('debt') and s.get('money', 0) == 0, '再撤销，借钱也撤回了')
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
