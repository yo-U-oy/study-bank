"""出勤页：能打开、点一下出席再点一下缺席、统计、记大概的次数、导入补丁、
数据只在 localStorage 的 bank-attendance，不进银行的 state、不进导出备份、不进 GitHub 同步的内容。
用法：python3 tests/ui_attendance.py http://localhost:8000
"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8000'
DATA = {
    'schema': 'doshisha-attendance/v1',
    'courses': [{
        'id': 'eng', 'name': 'English', 'short': 'Eng', 'policy': {'mode': 'fixed', 'fixed': 2},
        'sessions': [{'date': '2026-12-0%d' % d, 'start': '09:00', 'end': '10:30', 'label': 'W%d' % d, 'status': 'none'} for d in (1, 2, 3, 4)],
    }],
}
PATCH = {'format': 'doshisha-attendance-patch/v1', 'description': '测试补丁', 'ops': [
    {'op': 'add_fuzzy', 'course': 'eng', 'id': 'fz1', 'status': 'absent', 'count': 1, 'note': '日期不详'}]}


async def main():
    fails = []
    def check(c, w):
        print(('ok  ' if c else 'FAIL'), w)
        if not c: fails.append(w)
    async with async_playwright() as p:
        b = await getattr(p, os.environ.get('BROWSER', 'chromium')).launch()
        for vp in [{'width': 390, 'height': 844}, {'width': 1180, 'height': 820}]:
            w = str(vp['width'])
            ctx = await b.new_context(locale='zh-CN', viewport=vp, service_workers='block')
            await ctx.route('**/fonts.*/**', lambda r: r.fulfill(status=200, content_type='text/css', body=''))
            pg = await ctx.new_page()
            errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.add_init_script("localStorage.setItem('bank-lang','zh');")
            await pg.goto(BASE + '/index.html')
            await pg.click('[data-act=create]')
            await pg.click('#tabs [data-tab=attend]')
            check('还没有出勤数据' in await pg.inner_text('#main'), w + ' 空状态说明数据只在本机')
            # 导入完整数据
            await pg.click('[data-act=att-import]')
            await pg.fill('#at-imp', json.dumps(DATA))
            await pg.click('[data-act=att-import-preview]')
            check('完整数据' in await pg.inner_text('#layer'), w + ' 导入先预览')
            await pg.click('[data-act=att-import-ok]')
            await pg.click('[data-act=att-view][data-v=courses]')
            check('English' in await pg.inner_text('#main'), w + ' 导入后看到课程')
            await pg.click('[data-act=att-open]')
            # 点一下出席、再点一下缺席（课次列表里的状态按钮）
            first = '.at-row .at-st >> nth=0'
            await pg.click(first)
            check('出席' in await pg.inner_text(first), w + ' 点一下是出席')
            await pg.click(first)
            check('缺席' in await pg.inner_text(first), w + ' 再点一下是缺席')
            saved = json.loads(await pg.evaluate("localStorage.getItem('bank-attendance')"))
            check(saved['courses'][0]['sessions'][0]['status'] == 'absent', w + ' 存进了 bank-attendance')
            # 补丁：记大概的次数
            await pg.click('[data-act=att-import]')
            await pg.fill('#at-imp', json.dumps(PATCH))
            await pg.click('[data-act=att-import-preview]')
            await pg.click('[data-act=att-import-ok]')
            check('日期不详' in await pg.inner_text('#main'), w + ' 补丁加上了大概的记录')
            await pg.click('[data-act=att-view][data-v=stats]')
            txt = await pg.inner_text('#main')
            check('总出勤率' in txt and '按月份' in txt, w + ' 统计页有总出勤率和月份')
            # 撤销
            await pg.click('[data-act=att-undo]')
            # 数据隔离：银行的 state、备份、同步内容里都没有出勤数据
            leak = await pg.evaluate("""() => { const keys = Object.keys(localStorage).filter(k => k !== 'bank-attendance' && k !== 'bank-attendance-prev');
              return keys.some(k => (localStorage.getItem(k) || '').includes('English')) || JSON.stringify(plainState(S)).includes('English') || JSON.stringify(syncPayload()).includes('English'); }""")
            check(not leak, w + ' 出勤数据没有进银行的 state / 备份 / 同步内容')
            check(not errs, w + ' 没有脚本错误 ' + str(errs))
            # 横向溢出
            ov = await pg.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth + 1")
            check(not ov, w + ' 没有横向溢出')
            await ctx.close()
        await b.close()
    if fails:
        print('失败：', fails)
        sys.exit(1)

asyncio.run(main())
