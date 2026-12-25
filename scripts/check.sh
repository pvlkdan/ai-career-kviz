#!/usr/bin/env bash
# Все проверки проекта career-adaptability одной командой.
set -euo pipefail
cd "$(dirname "$0")/.."

command -v node >/dev/null 2>&1 || { echo "Нужен Node.js 18+" >&2; exit 1; }

for file in js/data.js js/logic.js js/ui.js js/metrika.js; do
    node --check "$file"
done
echo "node --check: OK ($(node -v))"

node --test tests/*.test.js
