#!/bin/sh
# Stops what a verification run left running (only its own process group), and removes its
# scratch state: the journeys, Playwright's results and the run's database in .wrangler/e2e/.
# The evidence in .wrangler/verify/evidence/ stays.
#   .agents/skills/verify-secret-santa/scripts/cleanup.sh
set -u
ROOT=$(cd "$(dirname "$0")/../../../.." && pwd)
VERIFY="$ROOT/.wrangler/verify"

if [ -f "$VERIFY/run.pgid" ]; then
	pgid=$(cat "$VERIFY/run.pgid")
	if pgrep -g "$pgid" >/dev/null 2>&1; then
		echo "stopping process group $pgid (this skill's run)"
		kill -TERM -- "-$pgid" 2>/dev/null
		i=0
		while pgrep -g "$pgid" >/dev/null 2>&1 && [ "$i" -lt 20 ]; do
			sleep 0.5
			i=$((i + 1))
		done
		pgrep -g "$pgid" >/dev/null 2>&1 && kill -KILL -- "-$pgid" 2>/dev/null
	fi
	rm -f "$VERIFY/run.pgid"
fi

held=$(lsof -nP -tiTCP:8788 -sTCP:LISTEN 2>/dev/null | head -1)
if [ -n "$held" ]; then
	echo "port 8788 is still held, by something this skill didn't start (pid $held): left alone, and so is .wrangler/e2e/." >&2
	exit 1
fi

rm -rf "$VERIFY/journeys" "$VERIFY/results" "$ROOT/.wrangler/e2e"
echo "cleaned up; evidence kept in $VERIFY/evidence/"
