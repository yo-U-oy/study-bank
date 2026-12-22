# 给 AI 助手的项目说明（AGENTS.md）

接手这个项目前请先读完本文件。适用于任何 AI 编程助手（Claude、ChatGPT/Codex 等）。

## 1. 项目是什么

「学习抽卡银行」：学习换抽奖券，抽奖换游戏时间的个人网页应用。
作者的主要困难是开始学习和坚持学习。这个应用是为了用奖励把"想玩游戏"的动力接到学习上。

**设计原则（改功能时必须遵守）**
- 以奖励为主。已经拿到的奖励不会过期，不做连续打卡、排行榜，不出现责备性的文字。
- 唯一的"扣分"是游戏超时会记成欠账（作者自己要求的），之后的奖励先还账。
- 2.0.0-beta45 起有一个**可选的惩罚**（作者要求加的，默认关闭，见 6「可选的惩罚」）。除此之外不要再加任何会扣东西的规则。
- 界面有简体中文和英文两种（1.9.0 起），语气温和、直接。**不要使用任何 emoji。**
- 作者是编程新手。向作者解释时用日常语言，少用术语；需要作者操作时给出一步一步的说明。

## 2. 技术栈

- 纯 HTML + CSS + JavaScript，**没有框架、没有构建步骤、没有 npm 依赖**。改完文件直接就能运行。
- 唯一外部资源：Google Fonts（只有数字用的 Cinzel；加载失败会回退到系统字体）。
- 代码格式（2.0.0-beta26 起）：JS 文件用 Prettier 排版，设置在 `.prettierrc`。改完可以跑 `npx prettier --write js/*.js logic.js i18n.js sw.js tests/*.js`；这只是排版，不是构建步骤，不跑也能用。`index.html` 里的 CSS 和 `i18n-en.js` 不用 Prettier（保持一行一条规则 / 一行几条词条）。

| 文件 | 内容 |
|---|---|
| `index.html` | 页面骨架、全部 CSS（2.0 起白底蓝色主题，颜色集中在开头的 CSS 变量里）、PWA 标签、Service Worker 注册与"新版本"提示 |
| `attendance.js` | 出勤的纯规则（课程、课次、统计、补丁、合并）。挂在 `window.ATT`，不碰界面和存储，可以在 Node 里测试（`tests/attendance.test.js`） |
| `logic.js` | 纯规则：结算奖励、抽奖、跨日跨周、旧数据升级（`migrate`）。**不碰界面、不碰存储**，可以在 Node 里直接测试 |
| `js/*.js` | 界面渲染、按钮事件（`ACT` 对象）、计时器、撤销、统计、闹铃、存储读写、备份导入导出、同步。分成 11 个文件，见下面「代码结构」 |
| `i18n.js` | 界面语言：`tt('中文')` 在英文模式下把中文片段换成英文；`ttLabel()` 只在提示里翻译流水标签；语言存在 localStorage 的 `bank-lang` |
| `i18n-en.js` | 英文词典 `window.I18N_EN`，键是中文片段（去掉首尾空格），值是英文 |
| `sw.js` | Service Worker：离线缓存与更新 |
| `manifest.webmanifest`、`icons/` | PWA（添加到主屏幕）用的名称和图标 |

## 2.1 代码结构

原来的 `app.js`（一个大函数，6000 多行）按功能拆成 `js/` 里的普通脚本，在 `index.html` 里按这个顺序加载：

| 文件 | 内容 |
|---|---|
| `js/html.js` | 拼 HTML 的小工具 `html`（自动转义）和 `raw`，最先加载，可以在 Node 里测试 |
| `js/base.js` | 版本号 `APP_VERSION` / `APP_DATE`、常量、全局状态（`S`、`view`、`modal`……）、格式化、保存 |
| `js/sync.js` | 同步到 GitHub、写流水 `logAppend` |
| `js/timer.js` | 启动 `boot`、提示气泡、计时 |
| `js/undo.js` | 撤销、计时中的检查、提醒和闹铃、系统通知 |
| `js/today.js` | 银行和心愿单、今天页：日常任务、生效时间、特别任务列表 |
| `js/special.js` | 长期任务、特别任务的新建 / 修改 / 完成确认（滑动） |
| `js/draw.js` | 游戏页：抽奖 |
| `js/records.js` | 流水、流水修正、本周回顾、统计 |
| `js/settings.js` | 设置页 |
| `js/modals.js` | 弹出窗口、导入任务、模板 |
| `js/attend.js` | 出勤页：日历、课程、统计、导入导出，按钮表 `ATT_ACT`（`main.js` 的点击处理会在 `ACT` 里找不到时再来这里找）。在 `modals.js` 之后、`main.js` 之前加载 |
| `js/main.js` | 备份提醒、通知 / 语言设置、叫法（`termsHtml`，放在设置「奖励数值」里）、渲染、按钮事件 `ACT`、拖动排序、最后调用 `boot()` |

**规则（不遵守页面会打不开）**
- 这些文件没有包在函数里，**共用同一个全局作用域**：一个文件里定义的顶层 `const / let / function`，别的文件都能直接用（和以前在一个大函数里一样）。
- 顶层名字不能重复（`tests/release.test.js` 会检查）。也不要用浏览器已有的全局名字当顶层名字（如 `name`、`status`、`top`、`location`、`open`、`close`）。
- 加载时就执行的代码（顶层的 `const x = f()`、立即执行的函数）只能用到**前面文件**或本文件前面已经定义的东西。真正开始运行（`boot()`）在 `main.js` 的最后，那时所有文件都已经加载好，所以函数里面随便互相调用。
- 新加文件时：加进 `index.html` 的 `<script>` 列表和 `sw.js` 的 `SHELL`（发布检查会对比这两处）。
- 调试方便：浏览器控制台里可以直接看 `S`、`modal`、`view`。
- 拼 HTML：新代码用 `html\`<b>${名字}</b>\``（`${}` 里自动转义），已经是 HTML 的内容用 `raw()` 包起来；返回给旧代码拼接时用 `String(html\`...\`)`。`${数量 && ...}` 在 0 时会显示「0」，要写 `${!!数量 && ...}`。旧代码（`'...' + esc(x) + '...'`）不用一次全改，改到哪里顺手换。已经换好的：设置里的通知、今天拿到、心愿单、流水修正表单、本周回顾、抽奖记录、长期任务进度记录

## 3. 运行环境与数据

- 网址：GitHub Pages，`https://yo-u-oy.github.io/study-bank/`，作者用手机"添加到主屏幕"当 App 用（PWA）。
- 数据存在浏览器的 `localStorage`（键：`bank-local-state`、`bank-local-logs`），只在那台设备里。
- **同步到 GitHub（1.7.0 起上传，1.19.0 起双向）**：设置里填入作者自己的私有仓库和令牌（fine-grained token，只给那一个仓库的 Contents 读写权限）后，手机、iPad 填同一个仓库就共用同一份数据（`data.json`，格式与导出备份一致，`{app, v, exported, state, logs}`，2.0.0-beta27 起上传时多一个 `device`（`deviceName()` 从浏览器信息猜的 iPhone / iPad / Mac 等，只在冲突窗口里显示，不参与比较），但 `state` 里没有 `timer / undo / hist / timerBase`）。配置存在 localStorage 的 `bank-gh-sync`（`{repo, token, lastOk, lastErr, baseSha, baseHash}`），不进 state、不进备份。AI 要看作者的流水、做统计时，读那个私有仓库的 `data.json`（仓库名问作者，不要写进这个公开仓库）。规则见 6「同步」。
- 历史：项目最早在 Claude artifact 里开发，1.8.0 后迁出成为现在的独立网页；当时的云端存储代码已在 1.16.2 删除。
- 离线缓存（sw.js）：App 自己的文件**只用当前版本缓存里的**（缓存里没有才上网取），不在后台一个个更新，保证同一时间所有文件都是同一个版本（以前后台更新可能让新旧文件混在一起，拆成多个文件后这会直接出错）。新版本只能靠改 `VERSION` 的新 sw.js 整批下载、整批换上——所以**改了 App 的文件一定要改版本号**（PR 上的自动检查会拦）。字体照旧先用缓存、后台更新。测试 `tests/ui_offline.py`（自己复制网站、开服务器：断网打开、只改文件不改版本、发新版自动换上）
- 意外的错误：index.html 里最先运行的小脚本监听 `error` / `unhandledrejection`，记进 localStorage 的 `bank-errors`（最近 5 条，只存本机），每次打开只提示一次「出了点问题……数据没有丢」。`window.reportError(msg, where, quiet)` 也可以手动记（`quiet` 为真时不提示）。设置「关于」里有「复制错误信息」（`errorsHtml`），作者可以复制给 AI。测试 `tests/ui_errors.py`
- 更新机制：index.html 末尾的脚本在新版 sw 接管后，`window.appBusy()`（js/main.js 提供：计时中、有窗口、正在输入）为假时自动 `location.reload()`，否则显示按钮并每 15 秒再试；回到前台时调用 `reg.update()`。

## 4. 功能说明（按主题）

每一条后面的括号是加入的版本，详细经过见 CHANGELOG.md。

### 4.1 日常任务（每日 / 每周 / 非必要）
- 三组在 `logic.js` 的 `GROUPS`。今天页分两页（`PAGES = ['routine','special']`，左右滑动）：「日常任务」放三组任务，「特别任务」单独一页。
- **怎么记**（2.0.0-beta39）：任务修改窗口里「怎么记」（`t-how`：time / check / count，`taskHow()`）。计时是默认；打勾就是 `manual: true`；计数是 `manual: true` 再加 `goal`（每完成一次要多少）和 `unit`（单位，是数据，不翻译）。数量记在 `per.manual[id]`：`L.manualCheck(state, id, n)` 一次加 n 个，最多到 `target × goal`；`L.taskCount` 按 `floor(数量 / goal)` 算完成次数，`L.countUnits` 取数量。卡片上的「记数量」打开 modal type `count`。测试 `tests/ui_count.py`
- **长时间计时**：专注计时达到 `LONG_SEC`（5 小时）时 `checkLong()` 弹出调整窗口，`tryCheckpoint()` 在确认前不发奖；选继续后门槛加 `LONG_STEP`。改成的分钟数少于已结算的时间时，`finishAdjusted()` 先回到 `S.timerBase.prev` 再结算。
- **专注的几处小设计**（2.0.0-beta50，作者 2026-12-09 定：抽奖要帮的是「中途想停」和「做完的满足感」）：
  - 计时途中拿到券（`tryCheckpoint`）：计时界面开着时 `ticketPop(n)` 在圆圈上弹出「+N 张券」。这次计时拿到的券数累计在 `S.timer.tix`（计时只在本机，不同步）。
  - 点「结束」时 `nextTixLeft(now)`（离下一张时长券或启动奖还差几秒）在 `ALMOST_SEC`（5 分钟）以内：先弹 modal type `almost` 问要不要继续；「继续」接着计时（暂停着就恢复），「结束」走 `stopTimer(true)` 照常结束。不扣任何东西，也不再追问。ACT 里要写 `stop: () => stopTimer()`，不能直接传 `stopTimer`（ACT 会把按钮当成第一个参数）。
  - 结束后的小结 modal type `done`（`doneHtml`）：这次多久、这次一共拿到几张券（途中的也算）、今天一共专注多久，按钮「去抽奖」（能抽时）。**不写钱**：作者担心「为了抽钱才做事」，所以今天页、计时界面、小结都不出现零花钱，钱只在抽奖页（和大屏的侧边面板）看。只记录时间的长期任务计时不出小结。
  - 「帮我选一个」：日常任务页上方的按钮（还没做完的日常任务多于 1 件时才有）。`pickList()` 是每日 / 每周 / 非必要里生效中、没结束、今天还没做完的任务；`pickTask(not)` 随机挑一件（「换一个」不会又是同一件），modal type `pick` 里名字先转几下再停（少一点动画时直接停）。计时的任务可以直接「开始计时」；打勾 / 计数的只提示做完回来记。不额外给奖励，不挑特别任务。
  - 测试 `tests/ui_focus_flow.py`
- **倒计时 / 番茄钟到点**（2.0.0-beta34）：`checkTarget` 响一下并提示一次（每次计时只提示一次）。
- **拖动排序**（2.0.0-beta12）：长按拖动在 js/main.js 的 `initSort()`（卡片带 `data-sort data-id data-sg`，`sg` 是排序范围：`t-<分组>` 或 `sp-long`）。顺序就是 `S.tasks` / `S.specials` 数组的顺序，`applySort` 只重排这一组可见项占用的位置；长期任务页按数组顺序显示（其它类别仍按日期）。拖动期间不要重画页面（每分钟刷新已避开）。

### 4.2 导入任务和模板
- 解析在 logic.js 的 `parseTaskImport(text, state)`（纯函数）：每行「分组｜名称｜选项……」，返回 items / errors / skipped / specials / progs / plans；界面在 js/modals.js 的 `importHtml` / `importApply`（modal type `import`，两步：输入、预览）。
- 每日、每周、非必要：每日、每周各最多 6 个（GROUP_CAP）；同名跳过；看不懂的行不加，并说明原因。选项有倒计时25、番茄钟、打勾（`手动` 也还认）、计数20个、每周3次、满10分钟。
- 分组「特别」（1.21.0）：`parseSpecialLine`，一行一件事，「组名」相同的行合成一组；没写奖励默认 1 券；日期过去的拒绝；同日同名跳过。分组「限时」必须有截止时间；特别任务行里写「16:00前」「截止16:00」也算限时。
- 分组「长期」（2.0.0-beta11）：`parseLongLine`，结果在 `progs`，应用时用 `L.newSpecial(S, spec)`（spec.kind === 'progress'）。格式：长期｜名称｜共N单位｜每M单位K券（或每格K券、每格奖励X分钟）｜截止｜开始｜全部完成奖。默认分 10 格、每格 1 券，最多 60 格。按条目的进度任务还不能导入。
- 带时间的行（日历功能删掉以前的格式）只被数一下（`plans`）、提示「已忽略」。
- 给 AI 的说明文字是 `IMPORT_PROMPT`（数据，不经过 tt）。**改格式时要同步四处**：解析（logic.js）、导入预览和添加（importHtml / importApply）、IMPORT_PROMPT、模板 `TEMPLATES`，再写 CHANGELOG。
- 模板（2.0.0-beta28）：`TEMPLATES`（js/modals.js，`importHtml` 上方）就是现成的导入文字，点按钮（`imp-tpl`）追加进输入框，之后照常预览、添加。测试 `tests/ui_templates.py`

### 4.3 特别任务
- 规则在 `logic.js` 的 `newSpecial / specialVisible / completeSpecial`；每天重复的特别任务用 `repeat: 'daily'`（`'gap'` 也是每天最多一次，奖励按隔了几天算），完成状态按天记在 `doneDay`，`date` 表示开始日期。特别任务页有「全部 / 每天 / 待办 / 长期」筛选。
- **完成必须经过两步确认**（点完成 → 确认窗口 + 滑动到底），这是作者特意要求的，不要简化成一键完成。
- 难度档位（1.22.0）只是新建、修改窗口里的快捷按钮（`L.TIERS`：小 1、中 2、大 3、BOSS 5 张券），不存进数据，存的还是 min / tix。
- 步骤（1.22.0）存在任务项上：`item.steps = [{ name, done, doneDay }]`，没有步骤就没有这个字段。重复类的步骤按 doneDay 记，所以每天自动重置。`L.toggleStep`、`L.stepsLeft`；勾步骤不发奖，`completeSpecial` 在步骤没勾完时直接不发奖。
- 今日限时（1.23.0）：普通特别任务加一个组上的 `dueTime: 'HH:MM'`（注意进度类本来就有 `due` 日期字段，别混用）。`L.isLimited(g)`、`L.dueMs(g)`（0:00 到 3:59 算第二天的凌晨）。不能和每天重复、按间隔天数同时用。在 dueMs 之前完成额外发 `ONTIME_TIX`（1 张）并记「准时奖：名字」；过了时间不发这一张，任何情况下都不扣东西。显示在特别任务页（待办），卡片 `spCard` 上用 `limTag` 显示「几点前、还剩多久」，`updateLimited` 每秒更新。
- **长期任务（进度型，1.16.0）**：`kind: 'progress'`，`mode` 为 `count`（按数量：`total / step / stepMin / stepTix / cur / paid`，章节在 `marks`）或 `items`（按条目）。规则在 `newProgress / updateProgress / progressAdvance / progressTick`；进度只能往前，改错用撤销。`date` 开始、`due` 截止只用来显示，过了不扣东西、不收起；`specialVisible` 对进度任务恒为真（做完也显示，只能自己删除）。记进度也要走确认窗口 + 滑动（`sp-confirm` 带 `prog`）。处理特别任务的代码要先用 `L.isProgress(g)` 分开。
- 长期任务计时只记录（2.0.0-beta13）：`startTimer('study', {rec:true, pg})`，`S.timer.rec` 为真时 `tryCheckpoint` 不发奖，`finishTimer` 走 `L.recordSec`（记在条目 `sec` 或 `g.sec`），不调用 `addStudy` / `settle`，所以不进今天的专注时间、不发专注券。`L.progSec(g)` 是总用时。
- 进度记录（2.0.0-beta30）：详情里折叠的「进度记录」（`progTimelineHtml`），数据来自 `L.progTimeline(g)`：按数量的用 `g.hist`（每次记进度存的 `{ t, to }`），按条目的用 `doneAt`，按天合计。测试 `tests/ui_progress.py`

### 4.4 奖励：抽奖、零花钱、心愿单
- 奖池 `settings.pool` 五档（S A B C D），每档 `{ k, p, m }`，带 `u: 'y'` 的是日元档。`L.draw` 只在能发的档里按概率重新归一；保底（`pityN` 抽没出前两档，下一抽出第二档，顺序 [1,0,2,3,4]）；暴击 `critPct` 翻倍。抽奖清空撤回栈（不能靠撤回重抽）。
- **奖励方式三选一**（2.0.0-beta43，设置「奖池」最上面，`modeHtml`）：只有游戏时间（time）/ 游戏时间 + 零花钱（mix，`moneyOn`）/ 只有零花钱（money，`settings.noGame = true`）。`L.rewardMode(settings)`、`L.withRewardMode(settings, mode)`（换方式时套用推荐奖池 `RECOMMEND_MONEY_POOL` / `RECOMMEND_NO_GAME_POOL`；只有零花钱时 segReward / dailyAllMin / weeklyAllMin 设成 0）。开户页有两个按钮：`create`（55 分钟礼包）和 `create-money`（只有零花钱，送 3 张券）。
- 推荐的零花钱奖池（2.0.0-beta42，作者定的）：只有 S 是日元 1000、3.5%，约 30 抽一次；A 60 / B 30 / C 20 / D 12 分钟。专注 1 小时约 50 分钟游戏 + 约 100 日元。奖池设置里有「填入推荐的零花钱奖池」按钮（只填不存）。
- 只有零花钱时（`noGame`）：`moneyCfg().on` 为真、`show` 固定 money；分钟档抽不到（`tierOk`）；底部第二个标签叫「抽奖」（`relabelTabs`）；设置里不显示和游戏有关的数值（`GAME_FIELDS`，照样保存）、银行显示、借着玩与信用、叫法里的「游戏」。任务里写的奖励分钟在 `give()` 里按 `NO_GAME_YEN_PER_MIN`（1 分钟 = 5 日元）发成零花钱，`rewardText` 也这样显示。测试 `tests/ui_money_only.py`、`ui_money_pool.py`
- 零花钱数据（2.0.0-beta15）：`settings.moneyOn / moneyCapMonth / bankShow`（没有这些字段时按 moneyCfg 的默认值：关闭、3000、both）；`state.money`（整数日元，不会为负）和 `state.moneyMonth = { key: 'YYYY-MM', paid }`（本月已发，换月自动当 0）。规则 `moneyRoom / canDraw / spendMoney / moneyCfg`。流水条目可选字段 `yen`（正为抽到，负为花掉）。`bankShow` 是显示偏好，立即生效，不走「什么时候生效」。当时计划的第二步（还没做）：AI 提示词里「5 分钟版 / 完整版」。
- **累积大奖**（2.0.0-beta41）：`settings.jackpot = { on, step, maxX }`（奖池规则，跟着「保存设置」走；没有这个字段 = 关闭，老数据要自己打开；新用户默认 2 分钟 / 2 倍）。`state.jackpot` 是现在累积的数量，`state.jackpotU` 记它的单位（传说档换单位时从 0 开始）。抽中第一档拿「基础 + 累积」并清零；没中就加 `jackpotStep`（分钟档 step 分钟，日元档 step × 10 日元），最多加到基础 ×(maxX−1)。抽奖结果多一个 `jackpot`，流水标签多「（累积大奖 +N 分钟）」。抽奖页 `jackpotHtml()` 显示传说现在是多少。测试 `tests/ui_jackpot.py`
- **游戏时间兑换零花钱**（2.0.2，作者 2026-12-22 要求：想买零食时把存着的游戏时间换成钱）：`settings.moneyRate`（1 小时换多少日元，没有这个字段按 100，0 关闭兑换；设置「奖池」里改，跟着「保存设置」走）。规则 `L.exchangeMoney(state, 想要的日元)`：按 `ceil(日元 × 60 / 比例)` 分钟扣游戏时间，钱加进 `state.money`，**也算进每月上限**（`moneyMonth.paid`）；没打开零花钱、只有零花钱（`noGame`）、比例为 0、时间不够、超过本月上限都不能换。界面：银行页「换成零花钱」按钮（`exchange`）、modal type `exchange`（输入日元，实时显示要用多少分钟）、ACT `m-exchange`（走 `act()`，可以撤销），流水标签「游戏时间换零花钱」，`min` 为负、`yen` 为正。测试 `tests/ui_exchange.py`、logic.test.js
- **借零花钱**（2.0.3，作者 2026-12-22 要求「要有贷款系统」）：`settings.moneyLoan`（最多能借多少，没有这个字段或 0 = 关闭，默认关闭；设置「奖池」里改）、`state.debt`（现在借了多少，没有 = 0）。规则 `L.borrowMoney`、`moneyIn`：借到的钱进 `state.money`、`debt` 加上，**不算进每月上限**；之后每一笔进来的钱（`give` 发的、抽到的日元、兑换）先还债，整笔照常算进每月上限（`moneyMonth.paid`）。**没有利息，不扣券和游戏时间，不做逾期惩罚**；这是作者要求加的，不要再加利息、罚款之类。流水：借的时候「借零花钱」（`yen` 为正），还的时候另记一条「还借的钱」（`yen` 为负），所以流水里 `yen` 的总和仍等于 `state.money`。界面：银行页「借钱」按钮、modal type `borrow`、ACT `borrow / m-borrow`、`debtNote` 一行「借了 ¥X」。测试 `tests/ui_loan.py`、logic.test.js
- **心愿单**（2.0.0-beta31）：`state.wishes = [{ id: 'w…', name, price, doneAt }]`（会同步）。规则 `addWish / removeWish / buyWish`（钱够才扣）；界面 `wishHtml()` 在游戏页，只在打开零花钱时显示；「买了」走 `act()`（可以撤销），流水「心愿：名字」、`yen` 为负。加、删心愿不进撤回栈，也不问生效时间。测试 `tests/ui_wish.py`

### 4.5 记录：流水、撤销、回顾、统计
- **撤销**：每个操作前用 `begin()` 保存快照，流水条目带操作编号 `a`。`S.undo` 是最近一步，`S.hist` 是更早的（最多 `HIST_MAX` 条），`undoTo(i)` 撤回第 i 步及之后的全部操作。快照里不带 `undo / hist / timerBase`；导出和同步用 `plainState()` 去掉它们。换日不清栈；抽奖清空整个栈。正在计时时只能撤回计时开始之后的操作。
- **流水备注**（1.17.1）：条目可选字段 `note`（最多 `NOTE_MAX` 字；没有备注时不要留空字段）。`note-edit` / `m-note` 修改（按 `t`、`a`、`label` 找条目，直接改 `logCache` 并写回），不动余额、不进撤回栈。备注是用户写的数据，不要用 `tt()` 翻译。
- **流水修正**（2.0.0-beta33）：同一个窗口（modal type `note`）下面折叠的「数量记错了？修正」（`fixFormHtml`）。原来那一笔不改，另记一笔「修正：原标签」，数量是差值，条目带 `fix: '时间:操作编号'`（`entryKey`）；`fixedSum(e)` 把所有指向它的修正加起来，原来那一笔标「已修正」。规则 `fixError / applyFix`（券和零花钱不能扣成负数，游戏时间可以变成欠账）。走 `act()`。抽奖、修正记录本身、已撤销的不能修正（`canFix`）。测试 `tests/ui_fix.py`
- 流水存在 localStorage 的 `bank-local-logs`（`{ 日期: { entries, sessions } }`）。读进 `logCache`：`loadLog(k)` 读一天，`openLedger()` 一次读完整份（不要逐天调用 `loadLog`，那样每天都会重新解析整份，两年数据要等将近 2 秒；`tests/ui_perf.py` 会检查）。
- **本周回顾**（2.0.0-beta29）：js/records.js 的 `weekStats / reviewHtml / reviewCardHtml`，modal type `review`，`off` 是相对本周的周数。数据全部从流水算：`sessions` 是专注时长，`entries` 里拿到的券 / 分钟 / 日元、「抽奖 …（X 赏）」、「特别任务：」、「玩游戏 」。周日和周一今天页上有一张卡片（那一周专注过或拿到过券才放，`weekHasData`），看过就不再显示（localStorage 的 `bank-review-seen`）。原则：只写做到的，和上一周比只在变多时写。测试 `tests/ui_review.py`
- 「今天的流水」上面一行「今天拿到：」（`todayGainHtml`，只加拿到的）；统计页最下面「抽奖记录」（`drawStatsHtml`，从流水标签数出来）。

### 4.6 设置页和显示
- 大板块用 `foldSection()` 包成可以折叠的 `<details>`，默认收起，打开状态记在 `foldOpen`（只在本次打开页面期间记住）。新增大板块时加进 `viewSettings()` 末尾的列表。
- **大屏排版**（1.18.0）：宽度 >= 700px 且高度 >= 600px 算大屏（`index.html` 的媒体查询和 `js/base.js` 的 `bigMQ` 用同一个条件）。>= 1000px 是横屏排版：左边竖导航，中间 `main`，右边常驻面板 `#side`；700–999px 是竖屏排版：顶部 `#side` + 底部导航。`#side` 由 `renderSide()` 生成（`bankHtml`、`runningHtml('runS')`、`daylineHtml`、`recentHtml`），面板里已有的内容主页面里用 CSS 隐藏（`main .dayline / .running / .bank / .recent`）。面板在 `renderMain()` 末尾、每分钟的计时刷新、写入流水后都会刷新。计时时间面板用 `#runS`、主页面用 `#runT`，`updateClock()` 两个都更新；不要让同一个 id 出现两次。新加的全屏弹层要想一下大屏的尺寸（计时界面用 `--cs` 统一缩放）。跨过界线时 `bigMQ` 的 change 事件会重新 `render()`。手机、手机横屏、iPad 横竖屏都要测（390x844、844x390、1180x820、820x1180），并检查没有横向溢出。
- **计时中的小点**（2.0.0-beta49，作者要的：计时时在很小的地方一直有个东西，不用显示时间）：`timerMark()`（js/main.js，每次 `renderMain` 调用）给 `<body>` 设 `data-timer`（study 或 play）和 `tpaused` 类，CSS 在底部导航对应那一格（学习计时在「今天」，游戏计时在「游戏」）右上角画一个 8px 的小点，慢慢一圈圈往外淡开；暂停时是空心的；少一点动画时不动。读屏软件用按钮的 `aria-label`（「今天（正在计时）」）。测试 `tests/ui_timer_dot.py`
- 提示气泡（toast）在屏幕下方、底部导航上面（横屏大屏贴底）；有窗口开着时（`#layer` 不为空）挪到上面，不挡按钮。
- **只存在本机的偏好**（不进 state、不同步）：`bank-calm`（2.0.0 起设置里没有「动画」开关了，作者去掉的；只剩 index.html 在第一次画页面前读它，为 1 时给 `<html>` 加 `calm` 类，CSS `html.calm *` 关掉动画和过渡，`calmOn()` 判断，自动测试靠它跳过等待。不要在界面里加回开关，除非作者要）；系统通知 `bank-notify`；语言 `bank-lang`；今天页默认哪一页 `bank-today-page`；回顾看过 `bank-review-seen`；上次导出 `bank-last-export`。
- **备份提醒**：`backupDue()`：开始使用超过 7 天，并且同步成功时间（`bank-gh-sync` 的 `lastOk`）和上次导出时间都在 7 天以前，就在设置「备份」里写一行。只写提示，不弹窗。
- **本地空间**（2.0.0-beta38）：`save()` / `writeLog()` 存不进去时 `saveFailed()` 提醒导出备份（每次打开只提醒一次）。设置「备份」里显示用了多少（`storeUsed()`，按「字数 × 2」估，因为 Safari 按 UTF-16 算；超过 `STORE_WARN` 3.5 MB 时提醒）。启动时调用 `navigator.storage.persist()`。按每天 15 笔流水估算，大约 3 年多会到提醒线。测试 `tests/ui_storage.py`
- **系统通知**（2.0.0-beta34）：设置「系统通知」打开后存 `bank-notify` 并请求权限。`notify(title, body)` 只在 App 在后台（`document.hidden`）时发，用 Service Worker 的 `showNotification`（没有 SW 时用 `new Notification`）；点通知回到 App（sw.js 的 `notificationclick`）。发通知的地方：`alarmOpen()`（游戏时间用完、超出、借着玩提醒）、游戏时间只剩 10 分钟、倒计时 / 番茄钟到点。**限制要对作者说清楚**：没有推送服务器，App 被系统完全关掉后收不到；iPhone / iPad 要从主屏幕打开（iOS 16.4 以上）。真正的定时推送需要一台服务器（Web Push + VAPID），现在不做。测试 `tests/ui_notify.py`

### 4.8 出勤（2.0.0-beta51，作者 2026-12-10 决定）
- 是什么：课程的月历（点一下出席、再点一下缺席、第三下回未记录），每门课的缺席上限和出勤率，总出勤率和按月份统计。底部第三个标签「出勤」，`view === 'attend'`，界面在 `js/attend.js`，规则在根目录 `attendance.js`。
- **数据放在哪里（作者 2026-12-10 两次决定）**：先是「数据放本机，不要放到 GitHub，我不想被别人看到」；之后作者说自己有私有仓库用来同步，要求「合并并且同步」，所以现在是：本机 localStorage 的 `bank-attendance`（导入覆盖前的上一版在 `bank-attendance-prev`，发过出勤奖励的课次在 `bank-attendance-rewarded`），再同步到**作者自己的私有仓库**（和银行同一个仓库、同一个令牌）里的 `attendance.json`。**不放进 `state`、不进 `plainState`、不进 `syncPayload`（`data.json`）、不进银行的导出备份**，`tests/ui_attendance.py` 会检查没有漏进去。以后不要为了方便把它塞进 `state` 或 `data.json`：单独一个文件，银行自己的同步格式才不会变，旧版本的 App 也不会把出勤数据覆盖掉。作者的真实出勤数据不要提交到这个公开仓库（测试只用自己造的小数据）；这个文件在私有仓库里，仓库名问作者，不要写进公开仓库。出勤页也有「导出备份」「导入」。
- **出勤同步（2.0.0-beta53，`js/attsync.js`）**：只有设置了「同步到 GitHub」（`bank-gh-sync` 里有仓库和令牌）才会同步，出勤页「数据」里可以关掉（`bank-attendance-sync` 的 `off`，只在本机）。文件格式 `{ app: 'study-gacha-bank-attendance', v: 1, exported, device, data: <出勤数据>, rewarded: [已发过奖的课次] }`。**不用冲突窗口**：出勤数据有按条目的合并（`ATT.mergeDocs`：同一课次以 `updatedAt` 更新的为准，删除有墓碑，不在对方那边的条目保留），所以每次先读远端、合并、有变化才上传；上传带 `sha`，被抢先写返回 409/422 就重新读、重新合并（最多 3 轮）。远端文件读不懂（`app` 字段不对或不是 JSON）一律不覆盖。撤销、重做走 `ATT.reconcile`（算一次新的修改），不然同步时会被远端的旧状态盖回去。检查的时机：打开出勤页、切回前台、改了之后约 30 秒。测试 `tests/ui_attend_sync.py`（假 GitHub，两台设备）。
- 撤销只在内存里（`attUndoStack`，最多 60 步），关掉页面就没了；持久的只有导入前那一份。所有修改走 `attMutate(label, fn)`。
- 数据格式：`{ schema: 'attendance/v1', meta, courses: [{ id, name, short, teacher, room, policy, fuzzy, sessions: [{ id, date, start, end, label, week, slot, status, note, tentative, guess }] }], tombstones }`。状态：none / present / absent / late / early / excused / cancelled / expected。课次 id 是 `<课程>-wNN[-slot]`，没有周次时是 `<课程>-dYYYYMMDD[-HHMM]`。
- 统计规则：出勤率 = (出席 + 迟到 + 早退) ÷ (出席 + 迟到 + 早退 + 缺席[+ 请假，若该课设为计入])；停课不进分母；没记录和预计缺席不算缺席；未来的课不会被当成缺席。每门课可以设缺席上限（固定次数，或总课次的几分之一，不含停课）、几次迟到或早退折算 1 次缺席、请假是否算缺席。
- **记不清的记录**：课程上的 `fuzzy`（「缺席约 3 次，日期不详」）会计入缺席数、出勤率，并从「待补记」里扣掉同样数量；查清日期后先标好课次，再移除这一笔。课次上的 `guess: true` 表示只凭记忆，界面上有「凭记忆」标记，用户点按切换状态就算确认。
- **语气（按银行的原则）**：不用红色，不写责备的话。风险只用「还有余地 / 接近上限 / 到上限了 / 计划后会超过 / 超过上限」，缺席用安静的深灰蓝。`tests/attendance.test.js` 会检查标签里没有「危险、超限、失败、警告」这类词。不要加连续出勤、排名这类东西。
- 导入：出勤页「导入」收两种 JSON，都先预览再写入：增量补丁（`format: 'attendance-patch/v1'`，操作 set_status / update_session / upsert_session / delete_session / upsert_course / set_policy / delete_course / add_fuzzy / remove_fuzzy，每一项独立，出错的跳过，重复导入不会重复生效）和完整数据（和现有数据合并，同一条以更新的为准，不在导入里的课程不删）。「复制给 AI 的说明」（`ATT.buildAIBrief`）里有补丁格式和当前的课程、课次索引。
- **出勤奖励（2.0.0-beta52，默认关闭）**：`settings.attendReward = { on, tix }`（会同步，属于规则，所以走「什么时候生效」，在 `OWN_KEYS` 里；设置板块 `attendRewardSectionHtml / saveAttendReward`）。规则 `L.attendRewardCfg / L.grantAttend`：打开后，在出勤页**当天**把课次标成出席、迟到或早退发 `tix` 张券（`attend.js` 的 `attMaybeReward`，走 `act()` 可撤销）；每节课只发一次（已发的课次记在 localStorage 的 `bank-attendance-rewarded`，只在本机）；改回缺席不收回；补记过去的课、导入数据不发；缺席不扣任何东西。流水标签固定是「出勤奖励」，**不带课程名**，不要改成带课程名：银行的流水（`data.json`）里不放出勤内容。作者 2026-12-10 说「先做好，不要开启」，所以默认关闭，不要替他打开。测试 `tests/ui_attend_reward.py`、logic.test.js
- 格式名（2.0.1）：`attendance/v1` 和 `attendance-patch/v1`，读的时候 `ATT.isSchema` / `ATT.isPatchFormat` 也认旧版带前缀的写法。**公开仓库里不要写学校名、课程名、真实出勤记录**（作者要求；测试只用编造的数据）。
- 界面文字照常用 `tt()`，英文词典只补了标签名「出勤」，其余出勤页文字在英文界面暂时保持中文。
- 测试：`tests/attendance.test.js`（规则）、`tests/ui_attendance.py`（界面、数据隔离、横向溢出）。

### 4.7 界面文字、翻译、叫法
- 新加的界面文字一律写成 `tt('中文')`，并在 `i18n-en.js` 里补上英文（同一个中文只能写一次，写两次时后面的会盖掉前面的，`release.test.js` 会检查）。检查漏翻：`tests/ui_en_new.py`、`ui_smoke.py`（页面里设 `window.I18N_MISSING = new Set()`，切到英文点一遍）。
- **不要翻译数据**：写进流水的标签（`logAppend` 的 `label`、`logic.js` 的 `give()`）、计时记录的名字、用户自己起的任务名，一律保持原样，不包 `tt()`。流水页显示原文；提示气泡里用 `ttLabel()` 翻译（规则在 i18n.js 的 `LABELS`）。
- 句子里夹数字时，英文语序不同就用占位符：`tt('第 # 项').replace('#', n)`。`js/` 里已有局部变量叫 `t` 和 `T`，所以翻译函数叫 `tt`。切换语言会重新加载页面（`setLang`）。
- **自定义叫法**（2.0.0-beta40，只在中文界面）：`settings.terms = { play, focus }`（会同步；排队的整份设置生效时保留现在的，见 6「修改都要问生效时间」）。`tt()` 在中文模式下把「玩游戏 / 游戏」换成 `play`、「专注」换成 `focus`（通过 `window.currentTerms()`）。所以**界面文字一定要经过 `tt()` 才会跟着换**；数据不经过 `tt()`，保持原样，这是故意的。底部导航的字在 `relabelTabs()` 里按 `data-raw` 重写。设置在 `termsHtml`（2.0.0 起放在设置「奖励数值」折叠板块里面，作者要求合并），规则 `L.termsError`。抽奖券的叫法没做（「张券」的量词换了不通顺）。测试 `tests/ui_terms.py`

## 5. 发布新版本（每次都要做，不能漏）

1. 改 `js/base.js` 开头的 `APP_VERSION` 和 `APP_DATE`（两行）。
2. 改 `sw.js` 开头的 `VERSION`，**必须与 `APP_VERSION` 相同**。不改的话，已经安装在主屏幕的 App 不会更新。
3. 如果新增了需要离线使用的文件，加进 `sw.js` 的 `SHELL` 列表。
4. 在 `CHANGELOG.md` 最上面写这次改了什么。
5. 跑 `sh tests/run.sh`，全部通过再提交。
6. 版本号规则（作者要求，2026-11-20 起）：**大部分改动只升第三位**（1.16.0 → 1.16.1），包括小功能、排版调整、修正；只有很大的新模块才升第二位。不要让版本号涨太快。

## 6. 不能破坏的地方

- **不要用旧数据覆盖新数据**：以前因为旧缓存覆盖新数据丢过一次余额。以后做多设备同步时，写入前要先确认远端没有更新的版本（比如 GitHub 的 `sha`）。
- **同步（1.19.0 起）**：核心是**永远不去覆盖更新的数据**。`ghSync()` 每次先读远端 `data.json`（`ghRemote`，超过 1MB 时改读 blob），再按这个顺序判断（`ghSyncOnce`）：远端没有文件 → 上传；内容和这台一样 → 什么都不做；远端 sha 等于上次同步的 `baseSha` → 这台有新记录就上传，上传一定带上 sha，被别人抢先改过 GitHub 会返回 409/422，这时重新判断，不能硬写；远端变了且这台没有新记录 → 下载并替换（`ghApply`，替换前存 `bank-gh-undo`）；远端变了且这台也有新记录 → 冲突，弹窗让用户选，**不自动合并**。比较用 `syncHash`（键排序后算指纹，忽略 `timer / undo / hist / timerBase / act`）。计时只留在开始它的那台：不上传 `timer`，下载时丢掉远端的 `timer`，这台正在计时就先不下载、也不弹冲突窗。检查的时机：打开 App、从后台切回前台、记账后约 30 秒。远端文件读不懂（`app` 字段不对或不是 JSON）一律不覆盖；远端是更新版本的 App 写的（`state.v` 大于 `L.STATE_V`），既不下载也不上传，提示先更新这台的 App。新增 state 字段如果是只属于这台设备的（像计时），要加进 `GH_LOCAL_ONLY`。改同步代码后要跑模拟两台设备的测试 `tests/ui_sync.py`（假 GitHub，覆盖首次连接、下载、上传、三种冲突选择、409 抢先写、计时中、大文件、读不懂的文件、旧设置升级）。
- **每周快照**：同步结果是 pushed / same / pulled（两边一致）之后调用 `ghSnapshot()`：这一周（`L.weekKey`，周一的日期）还没存过，就把同样的内容（`syncPayload()`）PUT 到 `snapshots/<周一>.json`，不带 sha，所以只会新建，文件已存在时 GitHub 返回 422，当作已经存过。存过的周记在 `bank-gh-sync` 的 `snapWeek`。快照格式和导出备份一样，可以直接「导入备份」。
- **数据结构向后兼容**：state 有版本号 `v`（`L.STATE_V`，当前 8；第 8 版去掉日历留下的任务 `slots` 和 `today.plan`；第 5 版加入特别任务 `state.specials`，第 6 版把临时任务并入特别任务，第 7 版加入修改排队 `state.scheduled` 和任务的 `startDate / endDate`，去掉了 `pendingSettings`、任务的 `pending / activeFrom / endAt`）。改数据结构时把 `STATE_V` 加一，并在 `logic.js` 的 `migrate()` 里加升级步骤，不要让旧数据读不出来。读进来的数据（打开、导入、从 GitHub 下载）一律走 `prepareState(now)`：先 `migrate`，再 `L.repairState`（数字变成「不是数字」、券或零花钱变负数、缺了列表这类明显坏掉的值就地修好，正常的数据一点不改；修过会提示作者并记进 `bank-errors`）。导入的备份如果 `v` 比 `STATE_V` 大（更新版本的 App 导出的），不导入，提醒先更新 App。
- **日界线**：东京时间凌晨 4:00 算新的一天，每周从周一开始（`dayKey` / `weekKey`）。
- **修改都要问生效时间（1.12.0 起）**：改奖励数值 / 奖池、增删改任务、增删改特别任务时，都要显示「什么时候生效？」（`whenHtml` / `readWhen`），选项是立即（默认）、下周一、自选日期。以后的日子用 `L.schedule()` 放进 `state.scheduled` 排队，换日时 `applyScheduled()` 按日期先后执行，可以排多条，设置页「准备生效的修改」可以取消。这是作者要求的：给自己时间适应新规则，防止一时冲动改规则。新增可修改的东西时也要接上这套。排队的整份设置（`{ settings }`，只来自「保存设置」）生效时，不归设置主表单管的字段保留现在的值（logic.js 的 `OWN_KEYS`：bankShow、terms、penalty、credit），不然排队后再单独改的惩罚、信用会被悄悄改回去（2.0.0-beta47 修好）；以后有新的单独保存的设置板块，也要加进 `OWN_KEYS`。只改名字时例外（2.0.0-beta38）：修改已有的任务 / 特别任务时，如果变的只有名字（`NAME_FIELD`：`t-name / pg-name / sp-name / sp-n数字`），「什么时候生效」自动藏起来、保存后马上生效（`whenAuto` 在窗口第一次画出来时记下表单的值 `modal.whenSnap`，之后每次输入都比较）。调用 `whenHtml(sel, date, pre, edit)` 时 `edit` 为真才有这个行为；新建、删除、奖励、规则照常问。新加的名字类输入框要加进 `NAME_FIELD`。测试 `tests/ui_when.py`
- **可选的惩罚（2.0.0-beta45 起，默认关闭）**：`settings.penalty = { on, perDaily, perWeekly, capDay, restPerWeek, since }`。规则在 logic.js 的 `applyPenalty(state, now)`：必须在 `rollover` **之前**调用（js/timer.js 的 `checkRollover` 里），因为要看前一天的 `state.today`。前一天每少完成一项每日任务扣 `perDaily`（一天最多 `capDay`）；换周时每少完成一项每周任务扣 `perWeekly`。有游戏时间时扣分钟（可以成欠账）；只有零花钱时扣日元（最多扣到 0）。打开后第一次换日只记 `since`，打开当天不算；好几天没打开不补扣；`state.today.rest`（「今天休息」，`L.takeRest`，每周最多 `restPerWeek` 天，次数记在 `state.week.rests`）那天不扣每日任务。流水条目的时间固定为新一天 4:00、操作编号 0（两台设备各自换日算出来完全一样，同步不会冲突），标签「惩罚：每日任务少完成 N 项」。设置在「惩罚（可选）」板块（`penaltySectionHtml / savePenalty`，排队时只排 `{ patch: { penalty } }`）；今天页有一行规则说明和「今天休息」（`penaltyTodayHtml`，不写还剩几项）。想回到没有惩罚的版本：git 分支 `before-penalty-beta43`。测试 `tests/ui_penalty.py`、logic.test.js
- **信用与借着玩（1.13.0 / 1.14.0 起）**：余额 <= 0 时也能开始游戏计时（先确认），按 `logic.js` 的 `canBorrow()` 判断能不能借。信用 `state.credit = { score, day, prevBank }`（可选字段，没有时 `ensureCredit()` 从 70 分建起），每天换日时 `updateCredit()` 按前一天结束时的余额加减分。设计原则：只看还款趋势，掉得慢、涨得快，只限制借，不扣已经拿到的东西；**不要在主界面显示信用分数，也不要弹出信用相关的提示；也不要显示「还剩 N 项」这类待办计数（作者觉得有压力），只有今天截止的才提示**（作者看到分数会紧张，1.15.0 起只在设置的折叠板块「借着玩与信用」里写等级和规则）。借着玩默认每 2 小时提醒一次（作者觉得更频繁会焦虑）。1.16.3 起规则可在设置里改：`settings.credit`（没有时用 `CREDIT_PRESETS.normal`，通过 `L.creditCfg(state)` 读取）；排队时只排 `{ patch: { credit } }`，不要整份设置覆盖。

## 7. 修改数据（不是功能）

- 1.19.0 起网页会从 GitHub 下载更新的数据（见 6「同步」），所以 AI 可以直接改私有仓库里的 `data.json`：作者的设备在打开或切回前台时会发现远端变了，没有未上传的新记录就自动下载，有就弹窗让作者选。改的时候必须保持 `{app:'study-gacha-bank', v:1, exported, state, logs}` 的格式（`app` 字段不对，网页会拒绝同步），`exported` 写成当前时间；余额 `state.bank` 和流水要一起改；改之前先读到最新的 `data.json`，不要拿旧的覆盖。作者正在计时或刚记过账的话，可能会进入冲突弹窗，提前告诉作者。下面这条是 1.19.0 之前的做法，仍然可用：拿私有仓库里最新的 `data.json`（或请作者导出备份），在上面修改，发回一个新的备份 JSON，请作者在设置里"导入备份"。
- 导入会覆盖整份数据：提醒作者先更新到最新版本，导入前不要再记新的东西。先看 `data.json` 的同步时间，确认它是最新的。
- 修改时余额 `state.bank` 和流水 `logs[日期].entries` 要一起改，保持一致。新增特别任务时用 `logic.js` 的 `newSpecial()` 生成，格式才不会错。
- **个人数据备份文件不要提交到仓库**（`.gitignore` 已排除）。

## 8. 测试

- 全部测试：`sh tests/run.sh`（说明见 `tests/README.md`）。2.0.0-beta38 起 GitHub 会自动跑（`.github/workflows/test.yml`）：每次推到 main、每个 PR，结果在 PR 页面上显示绿勾或红叉。红叉时先修好再合并。规则测试和发布检查只需要 Node：`node --test tests/*.test.js`；界面测试用 Python + Playwright。
- 改了 logic.js 的规则，就在 `tests/logic.test.js` 里加一条；新功能的界面测试写成 `tests/ui_功能名.py`，`run.sh` 会自动跑。
- 随机操作测试 `tests/fuzz.test.js`（2.0.0-beta47）：固定种子，模拟几百种「很多天乱用」的顺序，每一步检查没有坏数字、券和零花钱不为负、每月发的钱不超上限、App 自己算出来的数据不会被 `repairState` 当成坏数据。失败时打印种子和第几步。加了新的规则函数，也加进它的 `ops`。
- `release.test.js` 会检查两处版本号一致、CHANGELOG 第一条是这一版、`sw.js` 的 `SHELL` 里的文件都存在、js/ 顶层名字不重复、英文词典没有用不到的词条（删了界面文字，词典也要删）、也没有重复的中文。
- 手动测试：Playwright 的 `page.clock` 可以快进时间测试计时、闹铃和换日。新用户的界面语言按系统语言决定：测试中文界面时把浏览器 locale 设成 `zh-CN`。特别任务在学习页第二页（`[data-act=tpage][data-p=special]`）；设置页的板块默认收起。
- 测试 Service Worker 需要用 `python3 -m http.server` 在 localhost 打开（`tests/ui_offline.py` 自己会开）。
- 浏览器：界面测试默认用 Chromium；环境变量 `BROWSER=webkit` 时用 WebKit（iPhone / iPad 上 Safari 的内核）。GitHub 的自动检查里有单独的 `webkit` 任务，把大部分界面测试在 WebKit 上再跑一遍（`ui_offline / ui_perf / ui_errors` 依赖 Chrome 的特性或只看速度，不在 WebKit 上跑）。这台开发用的电脑可能下载不了 WebKit，那就看 PR 上的结果。新写的界面测试要用 `getattr(p, os.environ.get('BROWSER', 'chromium')).launch()`。
- PR 上的自动检查还会看：改了 App 的文件（index.html、js/、logic.js、i18n、manifest、icons）却没改 `sw.js` 的 `VERSION`，就报错。
- 速度：`tests/ui_perf.py` 放进两年的流水，检查打开 App、打开全部流水、记一笔的时间。

## 9. 路线图和作者的决定

1. 自己用得非常顺手（完成）：多设备同步 1.19.0，流水修正 2.0.0-beta33，备份提醒 2.0.0-beta25。
2. 像 Anki 一样高度自定义 + 最基本的新 UI：已做的有自定义叫法、奖励方式三选一、计数任务、大屏排版。
3. 新手引导 + 复杂精致的 UI：原创角色与动画、多档案（家长与孩子）、推送通知、日语界面、无障碍、导出表格，之后作为作品集放到简历上。

**作者已经决定的（2026-12-06 / 07），不要再当成新建议提出来**
- 出勤（2026-12-10）：作为「出勤」标签合并进来，配色沿用白底蓝色；数据放本机，并同步到作者的私有仓库里单独的 `attendance.json`（见 4.8）。出勤奖励（出席一节课得 x 张券）做了但默认关闭，不要替作者打开。
- 不做：「下次从这里开始」、先做 2 分钟、快捷指令 / Siri 开始、回来券、简化信用系统、奖励商店、深色主题、规则开关（欠账、余额上限、日界线）。
- 抽奖设计（2026-12-09）：抽奖要帮的是「中途想停」和「做完的满足感」，做了上面「专注的几处小设计」；「帮我选一个」做了（不加奖励）。开始专注时的随机惊喜：作者回答前后矛盾（又选了「只在抽奖时」），先不做，以后再问。担心「为了抽钱才做事」：做事的页面不出现钱。
- 放到第三阶段：日语界面、无障碍、导出 CSV。
- 计时提示（2026-12-09）：只要 App 里底部导航上的小点。不做主屏幕图标角标（像「有新消息」）。锁屏、灵动岛、状态栏上的显示（实时活动）网页 App 做不到，要等以后做成正式的 iPhone App 再说。
- 抽奖：零花钱留在奖池里（不做独立的「彩蛋」），不在界面上显示换算；要「期待感」，所以做了累积大奖；游戏时间和零花钱原来决定不能互换，但作者 2026-12-22 自己要求加「游戏时间兑换成零花钱」（见 4.4），所以现在可以换；担心的是「太在意钱」和「数字不合理」。

## 10. 历史

- 项目最早在 Claude artifact 里开发，1.8.0 后迁出成为独立网页；云端存储代码已在 1.16.2 删除。
- 2.0（2026-12-02）：配色改成白底蓝色；去掉了所有同伴角色（来自《博德之门 3》的立绘和台词，旧版在 git 标记 `v1.25.4`）。确认弹窗里只剩任务名和滑动步骤。
- 2.0.0-beta9 / beta14：去掉了日历（作者的时间安排放在自己的 iCloud 日历里），旧版是 git 标记 `v2.0.0-beta8`；数据里的 `slots`、`today.plan` 在第 8 版（beta27）删掉。
- 2.0.0-beta35：`app.js` 拆成 `js/` 里的文件。
- 计划中：把「学习」泛化为通用「目标」；作者不想让 App 给人「自律、健身」的暗示。

完整计划见 `ROADMAP.md`，版本历史见 `CHANGELOG.md`。
