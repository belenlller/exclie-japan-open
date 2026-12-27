#!/bin/sh
# One command. The first time it creates .venv/ in this folder and installs two Python packages there; nothing else is installed.
#   ./run.sh          everything from zero, and the result in run/result.json
#   ./run.sh live     the same, slowly, with the pages open in http://127.0.0.1:31714
#   ./run.sh page     only the pages, with the last result
#   ./run.sh test     all the tests
#   ./run.sh check my-system.json my-sample.hl7     conformance test for your own mapping
set -eu
cd "$(dirname "$0")"
for need in node python3 php; do command -v "$need" >/dev/null || { echo "Missing: $need (Node 22.6+, Python 3.12+, PHP 8.4+)"; exit 1; }; done
node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 6) ? 0 : 1)' || { echo "Node 22.6 or newer is needed"; exit 1; }
TS="node --disable-warning=ExperimentalWarning --experimental-strip-types"
if [ "${1:-}" = check ]; then shift; exec $TS receiver/conformance.ts "$@"; fi
PY=${PYTHON:-python3}
"$PY" -c 'import sys; sys.exit(sys.version_info < (3, 12))' || { echo "Python 3.12 or newer is needed"; exit 1; }
if ! .venv/bin/python -c 'import pynetdicom' 2>/dev/null; then
  "$PY" -m venv .venv
  .venv/bin/python -m pip install --quiet --disable-pip-version-check -r requirements.txt
fi
case "${1:-run}" in
  run)  exec .venv/bin/python -m demo.run ;;
  live) exec .venv/bin/python -m demo.run --live ;;
  page) echo "http://127.0.0.1:31714  (Ctrl-C to stop)"; exec php -S 127.0.0.1:31714 -t web/public ;;
  test)
    $TS --test --test-reporter=dot tests/receiver.test.ts
    .venv/bin/python -W ignore -m unittest tests.test_linking tests.test_cohort tests.test_nodes tests.test_worlds tests.test_run
    .venv/bin/python -m demo.run
    php tests/cohort_test.php run ;;
  *) echo "Unknown: $1"; exit 2 ;;
esac
