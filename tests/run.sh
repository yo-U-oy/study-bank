#!/bin/sh
# 跑全部测试：sh tests/run.sh
# 1) 规则和发布检查（只需要 Node）  2) 界面冒烟测试（需要 Python + Playwright）
set -e
cd "$(dirname "$0")/.."
node --test tests/*.test.js
python3 -m http.server 8765 >/dev/null 2>&1 &
SERVER=$!
trap 'kill $SERVER' EXIT
sleep 1
python3 tests/ui_smoke.py http://localhost:8765
for t in tests/ui_*.py; do
  [ "$t" = tests/ui_smoke.py ] || python3 "$t" http://localhost:8765
done
