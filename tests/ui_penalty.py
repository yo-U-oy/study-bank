"""可选的惩罚：设置里打开；第二天开始算；没完成每日任务时第二天早上扣游戏时间、写进流水、弹提示；「今天休息」那天不扣；关掉后不再扣。
用法：python3 tests/ui_penalty.py http://localhost:8000
"""
import os, asyncio, sys
from datetime import datetime, timezone, timedelta
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8000'
JST = timezone(timedelta(hours=9))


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
        await pg.clock.install(time=datetime(2026, 12, 7, 10, 0, tzinfo=JST))
        await pg.add_init_script("localStorage.setItem('bank-lang','zh')")
        await pg.goto(BASE + '/index.html')
        await pg.click('[data-act=create]')
        state = lambda: pg.evaluate("JSON.parse(localStorage.getItem('bank-local-state'))")

        async def next_day(day):
            await pg.clock.set_fixed_time(datetime(2026, 12, day, 9, 0, tzinfo=JST))
            await pg.reload()
            await pg.wait_for_timeout(800)

        await pg.click('#tabs [data-tab=settings]')
        await pg.locator('details summary', has_text='惩罚').click()
        await pg.check('#pn-on')
        await pg.click('[data-act=save-penalty]')
        await pg.wait_for_timeout(200)
        check((await state())['settings']['penalty']['on'], '设置里打开了惩罚')
        await pg.click('#tabs [data-tab=today]')
        check('惩罚从明天开始算' in await pg.inner_text('#main'), '打开当天：写「从明天开始算」')

        await next_day(8)
        s = await state()
        check(s['bank'] == 55, '第二天早上：打开那天不扣')
        check('每项扣 10 分钟' in await pg.inner_text('#main'), '今天页写出规则')

        await next_day(9)
        s = await state()
        check(s['bank'] == 55 - 20, '12/8 两项每日任务都没做：扣 20 分钟')
        check('按你定的惩罚规则扣了 20 分钟：每日任务少完成 2 项' in await pg.inner_text('#toasts'), '弹出提示')
        logs = await pg.evaluate("localStorage.getItem('bank-local-logs')")
        check('惩罚：每日任务少完成 2 项' in logs, '写进流水')

        await pg.click('[data-act=take-rest]')
        await pg.click('[data-act=m-ok]')
        await pg.wait_for_timeout(200)
        check('今天休息' in await pg.inner_text('#main'), '点了「今天休息」')
        await next_day(10)
        check((await state())['bank'] == 35, '休息的那天不扣')

        await pg.click('#tabs [data-tab=settings]')
        await pg.locator('details summary', has_text='惩罚').click()
        await pg.uncheck('#pn-on')
        await pg.click('[data-act=save-penalty]')
        await next_day(11)
        check((await state())['bank'] == 35, '关掉以后不再扣')
        # 排到以后生效：「准备生效的修改」里写的是惩罚，不是「奖励数值和奖池」
        await pg.evaluate("() => { L.schedule(S, '2099-01-05', 'settings', { patch: { penalty: { on: true } } }, Date.now()); save(); render(); }")
        txt = await pg.evaluate("() => (S.scheduled || []).map(qDesc).join('|')")
        check('修改惩罚规则' in txt and '奖励数值' not in txt, '排队的惩罚修改写成「修改惩罚规则」 ' + txt)
        check(not errs, '没有报错 ' + ' '.join(errs))
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
