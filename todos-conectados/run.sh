#!/bin/sh
# One command. Nothing is installed: Node and PHP are enough, and everything stays in this folder and in 127.0.0.1.
#   ./run.sh          the whole day for real: companies on, off, frozen, killed at random; the result in run/recording.json (some minutes)
#   ./run.sh page     the page, with the last result: http://127.0.0.1:31860
#   ./run.sh check my-company.json my-sample.csv     try your own file, alone, with invented data
#   ./run.sh link folder/                            run the link of one company
#   ./run.sh test     all the tests
#   ./run.sh protections     removes each protection from the code and demands that a test notices (some minutes)
set -eu
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Missing: node (22.6 or newer)"; exit 1; }
node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 6) ? 0 : 1)' || { echo "Node 22.6 or newer is needed"; exit 1; }
TS="node --no-warnings --experimental-strip-types"
case "${1:-run}" in
  run)   exec $TS demo/run.ts ;;
  page)  command -v php >/dev/null || { echo "Missing: php (8.4 or newer)"; exit 1; }
         echo "http://127.0.0.1:31860  (Ctrl-C to stop)"; exec php -S 127.0.0.1:31860 -t web/public ;;
  check) shift; exec $TS link/check.ts "$@" ;;
  link)  shift; exec $TS link/link.ts "$@" ;;
  test)  $TS --test --test-force-exit tests/link.test.ts
         if command -v php >/dev/null; then php tests/page_test.php; else echo "php is missing: the page was not tested"; fi ;;
  protections) exec $TS tests/protections.ts ;;
  *) echo "Unknown: $1"; exit 2 ;;
esac
