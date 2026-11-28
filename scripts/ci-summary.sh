#!/usr/bin/env bash
# Builds the Markdown test report shown on each GitHub Actions run, from the logs the test steps wrote.
# A suite whose log is missing is reported as "未執行" (not run), never as passed.
set -uo pipefail
cd "$(dirname "$0")/.."
R=test-results

node_counts() {
  local f="$R/$1"
  if [[ ! -s "$f" ]]; then echo "| $2 | 未執行 | – | – | – |"; return; fi
  local t p fl s
  t=$(grep -Eo '^ℹ tests [0-9]+' "$f" | tail -1 | awk '{print $3}')
  p=$(grep -Eo '^ℹ pass [0-9]+' "$f" | tail -1 | awk '{print $3}')
  fl=$(grep -Eo '^ℹ fail [0-9]+' "$f" | tail -1 | awk '{print $3}')
  s=$(grep -Eo '^ℹ skipped [0-9]+' "$f" | tail -1 | awk '{print $3}')
  if [[ -z "$t" ]]; then echo "| $2 | 中途失敗（見紀錄） | – | – | – |"; return; fi
  local mark="✅"
  [[ "${fl:-0}" != "0" ]] && mark="❌"
  echo "| $2 | $mark | ${p:-0}/${t} | ${fl:-0} | ${s:-0} |"
}

echo "## 測試報告"
echo ""
echo "Commit \`${GITHUB_SHA:-local}\`・資料模式 \`${VITE_DATA_MODE:-demo}\`（只有在網址與公開金鑰都設定時才會真正啟用 live）"
echo ""
echo "| 項目 | 結果 | 通過 | 失敗 | 略過 |"
echo "| --- | --- | --- | --- | --- |"
if [[ -f "$R/typecheck.log" ]]; then
  if grep -q 'error TS' "$R/typecheck.log"; then echo "| 型別檢查 | ❌ | – | $(grep -c 'error TS' "$R/typecheck.log") | – |"; else echo "| 型別檢查 | ✅ | – | 0 | – |"; fi
else echo "| 型別檢查 | 未執行 | – | – | – |"; fi
node_counts unit.log '單元＋整合測試'
node_counts tz.log '時區測試（America/Los_Angeles）'
if [[ -s "$R/db.log" ]]; then
  line=$(grep -E '^資料庫測試：' "$R/db.log" | tail -1)
  dp=$(sed -E 's/.*：([0-9]+) 通過.*/\1/' <<<"$line")
  df=$(sed -E 's/.*，([0-9]+) 失敗.*/\1/' <<<"$line")
  if [[ -n "$line" ]]; then
    mark="✅"; [[ "$df" != "0" ]] && mark="❌"
    echo "| 資料庫測試（PostgreSQL 16） | $mark | $dp/$((dp + df)) | $df | 0 |"
  else echo "| 資料庫測試（PostgreSQL 16） | 中途失敗（見紀錄） | – | – | – |"; fi
else echo "| 資料庫測試（PostgreSQL 16） | 未執行 | – | – | – |"; fi
if [[ -s "$R/build.log" ]]; then
  if grep -q 'built in' "$R/build.log"; then echo "| 建置 | ✅ | – | – | – |"; else echo "| 建置 | ❌ | – | – | – |"; fi
else echo "| 建置 | 未執行 | – | – | – |"; fi
node_counts e2e.log '端對端＋無障礙＋版面（Chromium）'
echo ""
if [[ -s "$R/e2e.log" ]]; then
  skipped=$(grep -E '^﹣ ' "$R/e2e.log" || true)
  if [[ -n "$skipped" ]]; then
    echo "**略過的項目**"
    echo ""
    echo '```'
    echo "$skipped"
    echo '```'
  fi
  fails=$(grep -hE '^✖ ' "$R/e2e.log" "$R/unit.log" 2>/dev/null | grep -v 'failing tests' | sed -E 's/ \([0-9.]+ms\)$//' | sort -u || true)
  if [[ -n "$fails" ]]; then
    echo "**失敗的項目**"
    echo ""
    echo '```'
    echo "$fails"
    echo '```'
  fi
fi
shots=$(ls "$R/screens" 2>/dev/null | wc -l | tr -d ' ')
echo ""
echo "畫面截圖：${shots} 張（在本次執行的 Artifacts「test-results」中）。"
