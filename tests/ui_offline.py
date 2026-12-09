"""离线和更新：主屏幕上的 App 最怕「断网打不开」和「发了新版换不上」。
这个测试把整个网站复制到临时文件夹，自己开一个服务器：
1. 第一次打开后断网，再打开，页面照常能用；
2. 只改了文件、没改版本号时，App 继续完整地用旧版本，不会新旧文件混用；
3. 把复制出来的版本号改成新的（模拟发新版），App 回到前台时会自动换成新版本，而且换完后所有文件都是同一个版本。
用法：python3 tests/ui_offline.py（不需要先开服务器）
"""
import asyncio, os, re, shutil, socket, subprocess, sys, tempfile, time
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p


def bump(site, ver):
    for f, pat in [('sw.js', r"const VERSION = '[^']+'"), ('js/base.js', r"const APP_VERSION = '[^']+'")]:
        p = os.path.join(site, f); s = open(p, encoding='utf-8').read()
        open(p, 'w', encoding='utf-8').write(re.sub(pat, pat.split(' = ')[0].replace('\\', '') + " = '" + ver + "'", s, count=1))
    # 新版本里改一个函数的写法，确认它真的被换上了
    p = os.path.join(site, 'js/main.js'); s = open(p, encoding='utf-8').read()
    open(p, 'w', encoding='utf-8').write(s + "\nwindow.__NEW_MAIN = '" + ver + "';\n")


async def main():
    fails = []
    def check(c, w):
        print(('ok  ' if c else 'FAIL'), w)
        if not c: fails.append(w)
    tmp = tempfile.mkdtemp(); site = os.path.join(tmp, 'site')
    shutil.copytree(ROOT, site, ignore=shutil.ignore_patterns('.git', 'tests', 'node_modules'))
    port = free_port()
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(port), '--bind', '127.0.0.1'], cwd=site, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    base = f'http://localhost:{port}/index.html'
    try:
        async with async_playwright() as p:
            b = await getattr(p, os.environ.get('BROWSER', 'chromium')).launch()  # BROWSER=webkit 时用 Safari 的内核
            ctx = await b.new_context(locale='zh-CN', viewport={'width': 390, 'height': 844})
            await ctx.route('**/fonts.*/**', lambda r: r.fulfill(status=200, content_type='text/css', body=''))
            pg = await ctx.new_page()
            errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.add_init_script("localStorage.setItem('bank-lang','zh')")
            await pg.goto(base)
            await pg.click('[data-act=create]')
            await pg.wait_for_function("navigator.serviceWorker.controller !== null", timeout=10000)
            old = await pg.evaluate('APP_VERSION')

            await ctx.set_offline(True)
            await pg.reload()
            await pg.wait_for_selector('#tabs:not([hidden])', timeout=10000)
            check(await pg.evaluate('typeof render === "function" && !!S'), '断网后重新打开：页面照常能用')
            await pg.click('#tabs [data-tab=draw]')
            check('命运之骰' in await pg.inner_text('#main'), '断网时各页都能打开')
            await ctx.set_offline(False)

            # 只改了文件、忘了改版本号：App 应该继续完整地用旧版本，不能新旧文件混着用
            p2 = os.path.join(site, 'js/main.js')
            open(p2, 'a', encoding='utf-8').write("\nwindow.__NEW_MAIN = 'no-bump';\n")
            for _ in range(2):
                await pg.reload()
                await pg.wait_for_selector('#tabs:not([hidden])', timeout=10000)
            check(await pg.evaluate('window.__NEW_MAIN') is None, '只改文件没改版本号：继续完整地用旧版本（不会新旧混用）')

            bump(site, 'test-next')
            await pg.evaluate("document.dispatchEvent(new Event('visibilitychange'))")  # 回到前台：检查新版本
            try:
                await pg.wait_for_function("window.APP_VERSION === 'test-next'", timeout=20000)
            except Exception:
                pass
            v = await pg.evaluate('window.APP_VERSION')
            check(v == 'test-next', f'发新版后自动换上（{old} → {v}）')
            check(await pg.evaluate('window.__NEW_MAIN') == 'test-next', '换上后所有文件都是新版本（没有新旧混在一起）')
            check(not errs, '没有报错 ' + ' '.join(errs))
            await b.close()
    finally:
        srv.terminate(); shutil.rmtree(tmp, ignore_errors=True)
    sys.exit(1 if fails else 0)

asyncio.run(main())
