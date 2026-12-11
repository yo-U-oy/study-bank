"""专注的几处小设计（2.0.0-beta50）：
- 计时途中拿到券：计时界面上弹出「+1 张券」
- 点结束时离下一张券只差 5 分钟以内：问一句要不要继续；继续就接着计时，结束就照常结束
- 结束后的小结：这次多久、这次一共拿到几张券（途中的也算）、去抽奖
- 帮我选一个：从还没做完的日常任务里挑一件，可以直接开始计时
- 做事的页面（今天页、计时界面、小结）不出现钱
用法：python3 tests/ui_focus_flow.py http://localhost:8000
"""
import asyncio, os, sys
from datetime import datetime, timezone, timedelta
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
        await pg.clock.install(time=datetime(2026, 12, 9, 10, 0, tzinfo=timezone(timedelta(hours=9))))
        await pg.add_init_script("localStorage.setItem('bank-lang','zh'); localStorage.setItem('bank-calm','1');")
        await pg.goto(BASE + '/index.html')
        await pg.click('[data-act=create]')
        tix = lambda: pg.evaluate('S.tickets')

        # 帮我选一个 → 开始计时
        await pg.click('[data-act=pick]')
        name = await pg.inner_text('#pickName')
        check(name in await pg.evaluate("S.tasks.map(x => x.name).join('|')"), '帮我选一个：挑了一件任务 ' + name)
        await pg.click('[data-act=pick-again]')
        check(await pg.inner_text('#pickName') != name, '换一个：不会又是同一件')
        await pg.click('[data-act=pick-start]')
        check(await pg.evaluate('!!S.timer && S.timer.kind') == 'study', '直接开始计时')
        first_id = await pg.evaluate('S.timer.taskId')  # 「帮我选一个」是随机挑的；后面接着用同一件任务，免得结果看运气

        # 途中拿到券：10 分钟启动奖
        await pg.clock.run_for(10 * 60 * 1000 + 2000)
        check(await pg.locator('#layer .overlay .tixpop').count() == 1, '途中拿到券：弹出「+1 张券」')
        check(await tix() == 1, '拿到启动奖 1 张')

        # 27 分钟时点结束：离 30 分钟那张还差 3 分钟 → 问
        await pg.clock.run_for(17 * 60 * 1000)
        await pg.click('#layer [data-act=stop]')
        check('再 3 分钟就有下一张券' in await pg.inner_text('#layer'), '差 3 分钟：问要不要继续')
        await pg.click('[data-act=almost-go]')
        check(await pg.evaluate('!!S.timer && !S.timer.paused && !modal'), '选继续：接着计时')
        await pg.clock.run_for(3 * 60 * 1000 + 2000)
        check(await tix() == 2, '30 分钟：又拿到 1 张')
        await pg.click('#layer [data-act=stop]')
        check(await pg.evaluate("modal && modal.type") == 'done', '离下一张还远：不问，直接结束')
        txt = await pg.inner_text('#layer')
        check('这次专注了 30 分钟' in txt and '拿到 2 张抽奖券' in txt.replace('\n', ' '), '小结：30 分钟、途中拿到的 2 张都算 ' + txt.replace('\n', ' '))
        await pg.click('[data-act=done-draw]')
        check(await pg.evaluate('view') == 'draw' and await pg.evaluate('!modal'), '去抽奖：到了抽奖页')

        # 差几分钟时选「结束」：照常结束
        await pg.click('#tabs [data-tab=today]')
        await pg.click('[data-act=start][data-id=' + first_id + ']')
        await pg.clock.run_for(28 * 60 * 1000)
        await pg.click('#layer [data-act=stop]')
        await pg.click('[data-act=almost-stop]')
        check(await pg.evaluate("!S.timer && modal && modal.type") == 'done', '选结束：照常结束，出小结')
        check('时间已经记下了' in await pg.inner_text('#layer'), '这次没拿到券：只写记下了')
        await pg.click('#layer [data-act=m-close]')

        # 做事的页面（今天页、计时界面、小结）不出现钱
        await pg.evaluate("() => { S.settings = L.withRewardMode(S.settings, 'mix'); S.money = 4321; save(); render(); }")
        await pg.click('[data-act=start][data-id=t3]')
        txt = await pg.inner_text('#layer') + await pg.inner_text('#main')
        check('4321' not in txt and '4,321' not in txt and '¥' not in txt, '今天页和计时界面：不出现钱')
        check(not errs, '没有报错 ' + ' '.join(errs))
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
