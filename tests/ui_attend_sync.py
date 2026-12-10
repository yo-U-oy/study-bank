"""出勤同步：用假的 GitHub 模拟两台设备共用一个私有仓库。
覆盖：第一次上传（attendance.json）、新设备第一次连接时下载、两台各改一节课后合并（互不覆盖）、
读不懂的远端文件不覆盖、银行自己的 data.json 里没有出勤内容。
用法：python3 tests/ui_attend_sync.py http://localhost:8000
"""
import asyncio, base64, json, os, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8000'
CFG = json.dumps({'repo': 'me/data', 'token': 'x'})
fails = []
def check(c, w):
    print(('ok  ' if c else 'FAIL'), w)
    if not c: fails.append(w)


class Fake:
    def __init__(self): self.sha, self.text, self.n = None, None, 0
    def set(self, t):
        self.n += 1; self.sha, self.text = 'sha%d' % self.n, t
    async def handle(self, route):
        req = route.request
        if req.method == 'GET':
            if not self.sha: return await route.fulfill(status=404, body='{}')
            return await route.fulfill(status=200, content_type='application/json', body=json.dumps({'sha': self.sha, 'encoding': 'base64', 'content': base64.b64encode(self.text.encode()).decode()}))
        b = json.loads(req.post_data)
        if b.get('sha') != self.sha: return await route.fulfill(status=409, body='{}')
        self.set(base64.b64decode(b['content']).decode())
        await route.fulfill(status=200, content_type='application/json', body=json.dumps({'content': {'sha': self.sha}}))


DATA = {'schema': 'doshisha-attendance/v1', 'courses': [{'id': 'c1', 'name': 'SecretCourse', 'short': 'Sec', 'sessions': [
    {'date': '2026-12-01', 'start': '09:00', 'label': 'T1', 'status': 'none'},
    {'date': '2026-12-02', 'start': '09:00', 'label': 'T2', 'status': 'none'}]}]}


async def device(b, att, bank, seed):
    ctx = await b.new_context(locale='zh-CN', viewport={'width': 390, 'height': 844}, service_workers='block')
    await ctx.route('**/fonts.*/**', lambda r: r.fulfill(status=200, content_type='text/css', body=''))
    await ctx.route('https://api.github.com/repos/me/data/contents/attendance.json', att.handle)
    await ctx.route('https://api.github.com/repos/me/data/contents/data.json', bank.handle)
    await ctx.route('https://api.github.com/repos/me/data/contents/snapshots/*', lambda r: r.fulfill(status=201, content_type='application/json', body='{"content":{"sha":"x"}}'))
    pg = await ctx.new_page()
    init = "localStorage.setItem('bank-lang','zh'); localStorage.setItem('bank-gh-sync', %s);" % json.dumps(CFG)
    if seed: init += "if (!localStorage.getItem('bank-attendance')) localStorage.setItem('bank-attendance', %s);" % json.dumps(json.dumps(DATA))
    await pg.add_init_script(init)
    await pg.goto(BASE + '/index.html')
    await pg.click('[data-act=create]')
    return pg


async def synced(pg):
    await pg.evaluate("attSyncLast = 0; attSync()")
    await pg.wait_for_function("!attSyncBusy")
    await pg.wait_for_timeout(150)


async def statuses(pg):
    d = await pg.evaluate("JSON.parse(localStorage.getItem('bank-attendance'))")
    return [s['status'] for s in d['courses'][0]['sessions']] if d and d['courses'] else None


async def main():
    att, bank = Fake(), Fake()
    async with async_playwright() as p:
        b = await getattr(p, os.environ.get('BROWSER', 'chromium')).launch()
        A = await device(b, att, bank, True)
        await synced(A)
        check(att.sha is not None and 'SecretCourse' in att.text, 'A 第一次同步：上传了 attendance.json')
        check(json.loads(att.text)['app'] == 'study-gacha-bank-attendance', '文件有自己的格式标记')
        B = await device(b, att, bank, False)
        await synced(B)
        check(await statuses(B) == ['none', 'none'], 'B 第一次连接：下载了出勤数据')
        # 两台各改一节课
        await A.click('#tabs [data-tab=attend]'); await A.click('[data-act=att-view][data-v=courses]'); await A.click('[data-act=att-open]')
        await A.click('.at-row .at-st >> nth=0')   # A：第 1 节出席
        await B.click('#tabs [data-tab=attend]'); await B.click('[data-act=att-view][data-v=courses]'); await B.click('[data-act=att-open]')
        await B.click('.at-row .at-st >> nth=1')   # B：第 2 节出席
        await synced(A); await synced(B); await synced(A)
        check(await statuses(A) == ['present', 'present'], 'A 合并后两节都出席')
        check(await statuses(B) == ['present', 'present'], 'B 合并后两节都出席')
        # 同一节课，后改的赢
        await B.click('.at-row .at-st >> nth=0'); await B.click('.at-row .at-st >> nth=0')  # B：第 1 节 出席 -> 缺席 -> 未记录
        await synced(B); await synced(A)
        check(await statuses(A) == ['none', 'present'], '后改的为准（A 看到 B 把第 1 节改回未记录）')
        # 撤销不会被远端的旧状态盖回去
        await A.click('[data-act=att-undo]')
        await synced(A); await synced(B)
        check(await statuses(B) == await statuses(A), '撤销之后两台一致')
        # 读不懂的远端文件：不覆盖
        att.set('not json at all'); before = att.text
        await synced(A)
        check(att.text == before, '读不懂的远端文件不会被覆盖')
        err = await A.evaluate("attSyncPref().lastErr")
        check('不是出勤数据的格式' in err, '页面上写了原因')
        # 银行自己的 data.json 里没有出勤内容
        leak = bank.text is not None and ('SecretCourse' in bank.text)
        check(not leak, 'data.json 里没有出勤内容')
        # 关闭同步后不再上传
        att.set(json.dumps({'app': 'study-gacha-bank-attendance', 'v': 1, 'data': DATA}))
        await A.evaluate("attSyncSetPref({ off: true })")
        n0 = att.n
        await A.evaluate("attSyncKick(); attSync()")
        await A.wait_for_timeout(300)
        check(att.n == n0, '关闭后不再同步')
        await b.close()
    if fails:
        print('失败：', fails); sys.exit(1)

asyncio.run(main())
