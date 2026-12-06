# 测试

改完代码、发布之前跑一遍：

```
sh tests/run.sh
```

| 文件 | 测什么 | 需要 |
|---|---|---|
| `logic.test.js` | 奖励规则：换日、专注发券、抽奖保底和暴击、欠账、信用、特别任务、长期任务、零花钱、旧数据升级、导入格式 | Node 18 以上 |
| `release.test.js` | 发布检查：两处版本号一致、CHANGELOG 写了这一版、离线缓存的文件都在、英文词典没有用不到的词条 | Node |
| `ui_smoke.py` | 中英文 × 四种屏幕尺寸，把各页和窗口点一遍：没有报错、没有漏翻、没有横向溢出 | Python、Playwright |
| `ui_*.py` | 某个功能的界面测试（同步、流水修正等），`run.sh` 会自动全部跑 | Python、Playwright |

GitHub 上也会自动跑（`.github/workflows/test.yml`）：每次推到 main、每个 PR 都跑，PR 页面上显示绿勾或红叉。

只跑规则测试：`node --test tests/*.test.js`

第一次装 Playwright：`pip install playwright && playwright install chromium`
