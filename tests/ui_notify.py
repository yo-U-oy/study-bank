"""系统通知：倒计时到点会响、弹提示；打开通知且 App 在后台时发系统通知，在前台时不发。
用法：python3 tests/ui_notify.py http://localhost:8000
"""
import os, asyncio, sys
from datetime import datetime, timezone, timedelta
from playwright.async_api import async_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8000'
STUB = """
window.__hidden = false; window.__notes = [];
Object.defineProperty(document, 'hidden', { get: () => window.__hidden });
class FakeNote { constructor(t, o) { window.__notes.push(t + '|' + (o && o.body || '')); } }
FakeNote.permission = 'granted'; FakeNote.requestPermission = async () => 'granted';
window.Notification = FakeNote;
localStorage.setItem('bank-lang', 'zh');
"""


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
        await pg.clock.install(time=datetime(2026, 12, 6, 10, 0, tzinfo=timezone(timedelta(hours=9))))
        await pg.add_init_script(STUB)
        await pg.goto(BASE + '/index.html')
        await pg.click('[data-act=create]')
        await pg.evaluate("""() => { const s = JSON.parse(localStorage.getItem('bank-local-state'));
          s.tasks[0].mode = 'down'; s.tasks[0].downMin = 1; s.tasks[1].mode = 'down'; s.tasks[1].downMin = 1;
          localStorage.setItem('bank-local-state', JSON.stringify(s)); }""")
        await pg.reload()
        await pg.click('#tabs [data-tab=settings]')
        await pg.click('[data-act=notify][data-v="1"]')
        await pg.wait_for_timeout(100)
        check(await pg.evaluate("localStorage.getItem('bank-notify')") == '1', '设置里打开了通知')

        # 前台：响 + 提示，但不发系统通知
        await pg.click('#tabs [data-tab=today]')
        await pg.click('[data-act=start][data-id=t1]')
        await pg.clock.run_for(62000)
        check('时间到了' in await pg.inner_text('#toasts'), '倒计时到点：弹出提示')
        check(await pg.evaluate('window.__notes.length') == 0, '在前台时不发系统通知')
        await pg.clock.run_for(5000)
        check(await pg.evaluate("document.querySelectorAll('#toasts .toast').length") <= 2, '同一次计时只提示一次')

        # 后台：发系统通知
        await pg.evaluate("""() => { const s = JSON.parse(localStorage.getItem('bank-local-state')); s.timer = null; localStorage.setItem('bank-local-state', JSON.stringify(s)); }""")
        await pg.reload()
        await pg.click('[data-act=start][data-id=t2]')
        await pg.evaluate('window.__hidden = true')
        await pg.clock.run_for(62000)
        notes = await pg.evaluate('window.__notes')
        check(len(notes) == 1 and notes[0].startswith('时间到了'), '在后台时发了一条系统通知：' + ' '.join(notes))
        check(not errs, '没有报错 ' + ' '.join(errs))
        await b.close()
    sys.exit(1 if fails else 0)

asyncio.run(main())
