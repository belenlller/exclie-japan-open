#!/bin/sh
# ./run.sh          the whole demonstration, from zero (about 10 minutes; ./run.sh demo 5 for a short one)
# ./run.sh test     the tests
# ./run.sh help     the steps one by one
set -e
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then
  python3 -c 'import sys; sys.exit(sys.version_info < (3, 12))' || { echo "Python 3.12 or newer is needed" >&2; exit 1; }
  python3 -m venv .venv
fi
.venv/bin/python -c 'import pydicom, pynetdicom, pg8000' 2>/dev/null || .venv/bin/python -m pip install -q --disable-pip-version-check -r requirements.txt
case "${1:-demo}" in
  demo) exec .venv/bin/python -m mudanza.demo "${2:-60}" ;;
  test) shift; if [ $# -eq 0 ]; then set -- discover -s tests; fi; exec .venv/bin/python -W ignore::ResourceWarning -m unittest "$@" ;;
  help) exec .venv/bin/python -m mudanza --help ;;
  *) exec .venv/bin/python -m mudanza "$@" ;;
esac
