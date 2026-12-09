"""界面冒烟测试：中文、英文 × 手机竖屏、手机横屏、iPad 横屏、iPad 竖屏，把主要页面和窗口点一遍。
检查：控制台没有报错、英文界面没有漏翻的中文、页面没有横向溢出。

用法（在仓库根目录）：
  python3 -m http.server 8000 &
  python3 tests/ui_smoke.py            # 默认 http://localhost:8000
需要：pip install playwright && playwright install chromium
"""
import os, asyncio, sys
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8000'
VIEWPORTS = [(390, 844), (844, 390), (1180, 820), (820, 1180)]


async def visit(b, lang, vp):
    ctx = await b.new_context(locale='zh-CN', viewport={'width': vp[0], 'height': vp[1]}, service_workers='block')
    pg = await ctx.new_page()
    await pg.route('**/fonts.*/**', lambda r: r.fulfill(status=200, content_type='text/css', body=''))  # 不依赖外网字体
    errs, problems = [], []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'fonts' not in m.text else None)
    await pg.add_init_script(f"localStorage.setItem('bank-lang','{lang}'); window.I18N_MISSING = new Set();")
    await pg.goto(BASE + '/index.html')
    await pg.click('[data-act=create]')
    await pg.wait_for_timeout(200)

    async def overflow(where):
        w = await pg.evaluate('document.documentElement.scrollWidth - window.innerWidth')
        if w > 1: problems.append(f'{where}: 横向溢出 {w}px')

    async def click_all(sel):
        for i in range(await pg.locator(sel).count()):
            try:
                await pg.locator(sel).nth(i).click(timeout=600)
            except Exception:
                pass

    for tab in ['today', 'draw', 'settings']:
        await pg.click(f'#tabs [data-tab={tab}]')
        await pg.wait_for_timeout(150)
        if tab == 'settings':
            await click_all('details:not([open]) > summary')
        await overflow(tab)
    await pg.click('#tabs [data-tab=today]')
    for page in ['routine', 'special']:
        sw = pg.locator(f'[data-act=tpage][data-p={page}]')
        if await sw.count():
            await sw.first.click()
        await pg.wait_for_timeout(150)
        await overflow('today/' + page)
    for act in ['imp-open', 'ledger', 'stats', 'review', 'wish-open', 'tpl-open']:
        loc = pg.locator(f'[data-act="{act}"]')
        if await loc.count():
            try:
                await loc.first.click(timeout=600)
                await pg.wait_for_timeout(150)
                await overflow(act)
            except Exception:
                pass
            await click_all('[data-act=m-close]')
    miss = await pg.evaluate('Array.from(window.I18N_MISSING || [])') if lang == 'en' else []
    await ctx.close()
    return errs, problems, miss


async def main():
    bad = 0
    async with async_playwright() as p:
        b = await getattr(p, os.environ.get('BROWSER', 'chromium')).launch()  # BROWSER=webkit 时用 Safari 的内核
        for lang in ['zh', 'en']:
            for vp in VIEWPORTS:
                errs, problems, miss = await visit(b, lang, vp)
                ok = not errs and not problems and not miss
                bad += not ok
                print(('ok  ' if ok else 'FAIL'), lang, f'{vp[0]}x{vp[1]}')
                for e in errs: print('    报错：', e)
                for x in problems: print('    ', x)
                for m in miss: print('    漏翻：', m)
        await b.close()
    sys.exit(1 if bad else 0)

asyncio.run(main())
