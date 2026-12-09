"""本周回顾：周日今天页有卡片；打开后数字正确；看过就不再显示；只在比上周多时写「多专注了」。
用法：python3 tests/ui_review.py http://localhost:8000
"""
import os, asyncio, json, sys
from datetime import datetime, timezone, timedelta
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8000'
JST = timezone(timedelta(hours=9))
SUNDAY = datetime(2026, 12, 6, 20, 0, tzinfo=JST)  # 周日晚上，这一周是 11/30 – 12/6


def ms(dt): return int(dt.timestamp() * 1000)


LOGS = {
    '2026-12-01': {'entries': [{'t': ms(SUNDAY) - 5 * 86400000, 'a': 1, 'label': '专注满 30 分钟（今日第 1 张时长券）', 'min': 0, 'tix': 1},
                               {'t': ms(SUNDAY) - 5 * 86400000, 'a': 2, 'label': '抽奖 史诗（A 赏）', 'min': 60, 'tix': -1}],
                   'sessions': [{'a': 1, 'name': '背单词', 'start': ms(SUNDAY) - 5 * 86400000, 'sec': 1800}]},
    '2026-12-05': {'entries': [{'t': ms(SUNDAY) - 86400000, 'a': 3, 'label': '特别任务：交作业', 'min': 0, 'tix': 2},
                               {'t': ms(SUNDAY) - 86400000, 'a': 4, 'label': '玩游戏 45 分钟', 'min': -45, 'tix': 0}],
                   'sessions': [{'a': 3, 'name': '背单词', 'start': ms(SUNDAY) - 86400000, 'sec': 3600},
                                {'a': 3, 'name': '写报告', 'start': ms(SUNDAY) - 86400000, 'sec': 1200}]},
    '2026-11-25': {'entries': [], 'sessions': [{'a': 0, 'name': '背单词', 'start': ms(SUNDAY) - 11 * 86400000, 'sec': 1200}]},
}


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
        await pg.clock.install(time=SUNDAY)
        await pg.add_init_script("localStorage.setItem('bank-lang','zh')")
        await pg.goto(BASE + '/index.html')
        await pg.click('[data-act=create]')
        check(await pg.locator('.reviewcard').count() == 0, '刚开始用、这一周还什么都没做：不放卡片')
        await pg.evaluate(f"localStorage.setItem('bank-local-logs', JSON.stringify({json.dumps(LOGS)}))")
        await pg.reload()
        check(await pg.locator('.reviewcard [data-act=review]').count() == 1, '周日：今天页有回顾卡片')
        await pg.click('.reviewcard [data-act=review]')
        await pg.wait_for_timeout(300)
        t = await pg.inner_text('#layer')
        check('1 小时 50 分钟' in t or '110 分钟' in t, '专注时间合计 110 分钟')
        check('3 / 2' in t, '3 次、2 天')
        check('背单词' in t, '专注最多的是背单词')
        check('史诗' in t, '最好的一次是史诗')
        check('45 分钟' in t, '玩了 45 分钟')
        check('比上一周多专注了' in t, '比上一周多时写出来')
        await pg.click('#layer [data-act=review][data-off="-1"]')
        t2 = await pg.inner_text('#layer')
        check('多专注了' not in t2, '上一周比再上一周少（没有记录）时不写')
        await pg.click('#layer [data-act=m-close]')
        check(await pg.locator('.reviewcard').count() == 0, '看过以后卡片不再显示')
        check(not errs, '没有报错 ' + ' '.join(errs))
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
