"""出勤奖励（默认关闭）：关着时不发券；在设置里打开（立即生效）后，当天把课次标成出席发券；
同一节课只发一次；标成缺席不扣；流水里只写「出勤奖励」，不带课程名。
用法：python3 tests/ui_attend_reward.py http://localhost:8000
"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8000'


async def main():
    fails = []
    def check(c, w):
        print(('ok  ' if c else 'FAIL'), w)
        if not c: fails.append(w)
    async with async_playwright() as p:
        b = await getattr(p, os.environ.get('BROWSER', 'chromium')).launch()
        ctx = await b.new_context(locale='zh-CN', viewport={'width': 390, 'height': 844}, service_workers='block')
        await ctx.route('**/fonts.*/**', lambda r: r.fulfill(status=200, content_type='text/css', body=''))
        pg = await ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.add_init_script("localStorage.setItem('bank-lang','zh');")
        await pg.goto(BASE + '/index.html')
        await pg.click('[data-act=create]')
        today = await pg.evaluate("ATT.nowJST().date")
        data = {'schema': 'doshisha-attendance/v1', 'courses': [{'id': 'c1', 'name': 'SecretCourse', 'short': 'Sec', 'sessions': [
            {'date': today, 'start': '23:00', 'end': '23:30', 'label': 'T1', 'status': 'none'},
            {'date': today, 'start': '23:40', 'end': '23:50', 'label': 'T2', 'status': 'none'}]}]}
        await pg.evaluate("d => localStorage.setItem('bank-attendance', JSON.stringify(d))", data)
        await pg.reload()
        tix = lambda: pg.evaluate("S.tickets")
        t0 = await tix()
        check(await pg.evaluate("L.attendRewardCfg(S.settings).on") is False, '默认关闭')
        await pg.click('#tabs [data-tab=attend]')
        await pg.click('[data-act=att-view][data-v=courses]')
        await pg.click('[data-act=att-open]')
        await pg.click('.at-row .at-st >> nth=0')  # 关着：出席，不发
        check(await tix() == t0, '关着时标出席不发券')
        await pg.click('.at-row .at-st >> nth=0')  # 缺席
        await pg.click('.at-row .at-st >> nth=0')  # 未记录
        # 到设置里打开，立即生效，2 张
        await pg.click('#tabs [data-tab=settings]')
        await pg.evaluate("document.querySelector('[data-fold=attreward]').open = true")
        await pg.check('#ar-on')
        await pg.fill('#ar-tix', '2')
        await pg.click('[data-act=save-attend-reward]')
        check(await pg.evaluate("L.attendRewardCfg(S.settings).on && S.settings.attendReward.tix === 2"), '设置里打开后生效')
        await pg.click('#tabs [data-tab=attend]')  # 课次列表还是展开的（页面里记着）
        await pg.click('.at-row .at-st >> nth=0')  # 出席：发
        check(await tix() == t0 + 2, '当天标出席发 2 张券')
        await pg.click('.at-row .at-st >> nth=0')  # 缺席
        check(await tix() == t0 + 2, '改成缺席不扣')
        await pg.click('.at-row .at-st >> nth=0')  # 未记录
        await pg.click('.at-row .at-st >> nth=0')  # 再出席：同一节课不再发
        check(await tix() == t0 + 2, '同一节课只发一次')
        await pg.click('.at-row .at-st >> nth=1')  # 第二节课出席：发
        check(await tix() == t0 + 4, '另一节课也发')
        logs = await pg.evaluate("JSON.stringify(localStorage)")
        check('出勤奖励' in logs, '流水里写了「出勤奖励」')
        leak = await pg.evaluate("""() => Object.keys(localStorage).filter(k => !k.startsWith('bank-attendance')).some(k => (localStorage.getItem(k) || '').includes('SecretCourse')) || JSON.stringify(syncPayload()).includes('SecretCourse')""")
        check(not leak, '课程名没有进流水 / state / 同步内容')
        check(not errs, '没有脚本错误 ' + str(errs))
        await b.close()
    if fails:
        print('失败：', fails)
        sys.exit(1)

asyncio.run(main())
