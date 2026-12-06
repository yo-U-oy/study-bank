"""同步测试：用一个假的 GitHub 模拟两台设备（A、B）共用一个仓库。
覆盖：第一次上传、新设备第一次连接时下载、一边改了另一边自动下载、两边都改了弹冲突窗（显示设备和最新一笔记录）、
选「用 GitHub 上的」、选「用这台的」、上传时被别人抢先（409）会重新判断、读不懂的文件不覆盖。

用法：python3 tests/ui_sync.py http://localhost:8000
"""
import os, asyncio, base64, json, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8000'
API = 'https://api.github.com/repos/me/data/contents/data.json'
CFG = json.dumps({'repo': 'me/data', 'token': 'x'})


class FakeGitHub:
    def __init__(self):
        self.sha, self.text, self.n, self.fail_next_put = None, None, 0, False
        self.snaps, self.snap_puts = {}, 0

    async def snapshot(self, route):  # 每周快照：只新建，已经有了就 422
        req = route.request
        name = req.url.rsplit('/', 1)[-1]
        if req.method != 'PUT':
            return await route.fulfill(status=405, body='{}')
        self.snap_puts += 1
        if name in self.snaps:
            return await route.fulfill(status=422, body='{}')
        self.snaps[name] = base64.b64decode(json.loads(req.post_data)['content']).decode()
        await route.fulfill(status=201, content_type='application/json', body='{"content":{"sha":"x"}}')

    def data(self):
        return json.loads(self.text) if self.text else None

    def set(self, text):
        self.n += 1
        self.sha, self.text = 'sha%d' % self.n, text

    async def handle(self, route):
        req = route.request
        if req.method == 'GET':
            if not self.sha:
                return await route.fulfill(status=404, body='{}')
            body = {'sha': self.sha, 'encoding': 'base64', 'content': base64.b64encode(self.text.encode()).decode()}
            return await route.fulfill(status=200, content_type='application/json', body=json.dumps(body))
        if req.method == 'PUT':
            b = json.loads(req.post_data)
            if self.fail_next_put:  # 模拟别的设备在中间抢先写了
                self.fail_next_put = False
                return await route.fulfill(status=409, body='{}')
            if b.get('sha') != self.sha:
                return await route.fulfill(status=409, body='{}')
            self.set(base64.b64decode(b['content']).decode())
            return await route.fulfill(status=200, content_type='application/json', body=json.dumps({'content': {'sha': self.sha}}))
        await route.fulfill(status=405, body='{}')


fails = []
def check(cond, what):
    print(('ok  ' if cond else 'FAIL'), what)
    if not cond: fails.append(what)


async def device(b, gh, ua):
    ctx = await b.new_context(locale='zh-CN', viewport={'width': 390, 'height': 844}, service_workers='block', user_agent=ua)
    await ctx.route('**/fonts.*/**', lambda r: r.fulfill(status=200, content_type='text/css', body=''))
    await ctx.route(API, gh.handle)
    await ctx.route('https://api.github.com/repos/me/data/contents/snapshots/*', gh.snapshot)
    pg = await ctx.new_page()
    await pg.add_init_script("localStorage.setItem('bank-lang','zh')")
    await pg.goto(BASE + '/index.html')
    return pg


async def state(pg):
    return await pg.evaluate("JSON.parse(localStorage.getItem('bank-local-state'))")


async def connect(pg):
    await pg.evaluate(f"localStorage.setItem('bank-gh-sync', {json.dumps(CFG)})")
    await pg.reload()
    await pg.wait_for_timeout(2500)  # 打开 App 约 1.5 秒后同步一次


async def deduct(pg, n):
    await pg.click('#tabs [data-tab=draw]')
    await pg.click('[data-act=deduct]')
    await pg.fill('#ded', str(n))
    await pg.click('[data-act=m-deduct]')
    await pg.wait_for_timeout(200)


async def sync_now(pg):
    if await pg.locator('#layer [data-act=sync-remote]').count():
        return  # 冲突窗口已经开着
    await pg.click('#tabs [data-tab=settings]')
    if not await pg.locator('[data-act=gh-now]').is_visible():
        await pg.locator('details summary', has_text='同步到 GitHub').click()
    await pg.click('[data-act=gh-now]')  # 设置里的「立即同步」
    await pg.wait_for_timeout(700)


async def main():
    gh = FakeGitHub()
    async with async_playwright() as p:
        b = await getattr(p, os.environ.get('BROWSER', 'chromium')).launch()  # BROWSER=webkit 时用 Safari 的内核
        A = await device(b, gh, 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148')
        await A.click('[data-act=create]')
        await connect(A)
        check(gh.data() is not None and gh.data()['state']['bank'] == 55, '第一次连接：上传这台的数据')
        check(gh.data().get('device') == 'iPhone', '上传的数据里带设备名')
        await A.wait_for_timeout(300)
        check(len(gh.snaps) == 1 and 'study-gacha-bank' in list(gh.snaps.values())[0], '同步后存了这一周的快照')

        B = await device(b, gh, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36')
        await B.click('[data-act=create]')
        await connect(B)
        check((await state(B))['bank'] == 55 and gh.n == 1, '新设备第一次连接：下载，不覆盖 GitHub')

        await deduct(A, 5)
        await sync_now(A)
        check(gh.data()['state']['bank'] == 50, 'A 记了一笔：上传')
        await sync_now(B)
        check((await state(B))['bank'] == 50, 'B 没有新记录：自动下载 A 的')

        gh.fail_next_put = True
        await deduct(A, 5)
        await sync_now(A)
        check(gh.data()['state']['bank'] == 45, '上传被抢先（409）：重新判断后上传成功')
        await sync_now(B)

        await deduct(A, 10)
        await sync_now(A)
        await deduct(B, 1)
        await sync_now(B)
        txt = await B.inner_text('#layer')
        check('都有新记录' in txt, '两边都改了：弹出冲突窗口')
        check('iPhone' in txt and '最新一笔记录' in txt and '手动扣除' in txt, '冲突窗口显示对方设备和最新一笔记录')
        await B.click('[data-act=sync-remote]')
        await B.wait_for_timeout(500)
        check((await state(B))['bank'] == 35, '选「用 GitHub 上的」：B 换成 GitHub 的数据')

        await deduct(A, 1)
        await sync_now(A)
        await deduct(B, 2)
        await sync_now(B)
        await B.click('[data-act=sync-local]')
        await B.wait_for_timeout(500)
        check(gh.data()['state']['bank'] == 33, '选「用这台的」：GitHub 换成 B 的数据')

        check(len(gh.snaps) == 1 and gh.snap_puts <= 2, f'一周只存一份快照（A、B 各试过一次，共 {gh.snap_puts} 次）')
        # GitHub 上是更新版本的 App 写的数据：不下载、不覆盖，提示先更新
        newer = gh.data(); newer['state']['v'] = 99; newer_text = json.dumps(newer)
        gh.set(newer_text)
        await deduct(A, 1)
        await sync_now(A)
        check(gh.text == newer_text, '更新版本的数据：不覆盖')
        cfg = await A.evaluate("JSON.parse(localStorage.getItem('bank-gh-sync'))")
        check('更新版本的 App' in (cfg.get('lastErr') or ''), '提示先更新这里的 App')

        n0 = gh.n
        gh.set('{"hello": "not ours"}')
        await deduct(A, 1)
        await sync_now(A)
        check(gh.text == '{"hello": "not ours"}', '读不懂的文件：不覆盖')
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
