#!/bin/sh
# Runs verification journeys against a fresh app on port 8788, then stops it.
#   .agents/skills/verify-secret-santa/scripts/run.sh <journey> [playwright options]
# <journey>: a file (or part of its name) in .wrangler/verify/journeys/. Chromium unless a
# --project option is given (--project=firefox, --project=webkit). Other options go to Playwright
# (--headed, -g "<test title>"). Prints where the evidence went.
set -eu
ROOT=$(cd "$(dirname "$0")/../../../.." && pwd)
SKILL="$ROOT/.agents/skills/verify-secret-santa"
VERIFY="$ROOT/.wrangler/verify"
if [ $# -lt 1 ]; then
	echo "usage: $0 <journey> [playwright options]" >&2
	exit 2
fi
if [ -f "$VERIFY/run.pgid" ]; then
	echo "A verification run (process group $(cat "$VERIFY/run.pgid")) is still recorded: run scripts/cleanup.sh first." >&2
	exit 1
fi
VERIFY_RUN="${VERIFY_RUN:-$(date -u +%Y-%m-%dT%H-%M-%SZ)}"
export VERIFY_RUN
mkdir -p "$VERIFY"
case " $* " in
*" --project"*) ;;
*) set -- "$@" --project=chromium ;;
esac

# A process group of its own (job control), so cleanup.sh can stop everything this run started,
# even what was orphaned: Playwright, the fake siteverify, wrangler dev and workerd.
set -m
"$ROOT/node_modules/.bin/playwright" test -c "$SKILL/playwright.config.ts" "$@" &
pid=$!
echo "$pid" >"$VERIFY/run.pgid"
trap 'kill -TERM -- "-$pid" 2>/dev/null || true' INT TERM
status=0
wait "$pid" || status=$?
sleep 1 # Playwright's teardown stops wrangler dev: give its processes a moment to exit
if pgrep -g "$pid" >/dev/null 2>&1; then
	# Left running (Playwright was killed, say): keep the record so cleanup.sh can stop them.
	echo "Processes from this run are still running (process group $pid): run scripts/cleanup.sh." >&2
	[ "$status" -eq 0 ] && status=1
else
	rm -f "$VERIFY/run.pgid"
fi
echo "evidence: $VERIFY/evidence/$VERIFY_RUN"
exit "$status"
