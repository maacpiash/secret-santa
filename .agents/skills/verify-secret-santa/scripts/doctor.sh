#!/bin/sh
# Read-only: is this checkout ready for a verification run, and is port 8788 ours to use?
#   .agents/skills/verify-secret-santa/scripts/doctor.sh
# Exit 0: ready to run (8788 free), or a run of ours is up and answering. Exit 1: something to fix
# first; the output says what. It never stops, starts or deletes anything.
set -u
ROOT=$(cd "$(dirname "$0")/../../../.." && pwd)
VERIFY="$ROOT/.wrangler/verify"
ok=0
say() { printf '%s\n' "$*"; }
bad() {
	printf 'PROBLEM: %s\n' "$*"
	ok=1
}

cd "$ROOT" || exit 1
dirty=$(git status --porcelain --untracked-files=no | head -1)
say "build: $(git rev-parse --short HEAD)${dirty:+ plus uncommitted changes}"

for bin in playwright wrangler; do
	[ -x "node_modules/.bin/$bin" ] || bad "node_modules/.bin/$bin is missing: run bun install"
done
[ -x node_modules/.bin/playwright ] && say "playwright: $(node_modules/.bin/playwright --version)"
[ -f public/vendor/trix/trix.umd.min.js ] || bad "public/vendor/trix/ is missing (the message editor needs it): run bun install"

ours=""
[ -f "$VERIFY/run.pgid" ] && ours=$(cat "$VERIFY/run.pgid")

pids=$(lsof -nP -tiTCP:8788 -sTCP:LISTEN 2>/dev/null)
if [ -z "$pids" ]; then
	say "port 8788: free, ready for scripts/run.sh"
	[ -n "$ours" ] && bad "a run is recorded (process group $ours) but nothing listens on 8788: run scripts/cleanup.sh"
else
	for pid in $pids; do
		pgid=$(ps -o pgid= -p "$pid" | tr -d ' ')
		if [ -n "$ours" ] && [ "$pgid" = "$ours" ]; then
			say "port 8788: this skill's run (process group $ours)"
			status=$(curl -s -o /dev/null -w '%{http_code}' http://localhost:8788/login)
			[ "$status" = 200 ] && say "GET /login: 200" || bad "GET /login answered $status"
		else
			bad "port 8788 is held by something this skill didn't start (pid $pid: $(ps -o command= -p "$pid" | cut -c1-120)). Perhaps bun run test:e2e. Don't stop it: wait, or ask."
		fi
	done
fi

dev=$(lsof -nP -tiTCP:8787 -sTCP:LISTEN 2>/dev/null | head -1)
[ -n "$dev" ] && say "port 8787: the developer's own server (pid $dev). Never drive or stop it."

exit "$ok"
