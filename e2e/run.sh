#!/usr/bin/env bash
# Browser end-to-end suites: the real app (vite dev) against an in-memory mock backend.
#   bash e2e/run.sh all | stage1-tingkat | reservations | reservation-recovery | food | admin-menu | catering | mini-buffet
# Each suite gets a fresh mock backend. Nothing here ever talks to the real database: the app is
# started with mock credentials, and the run stops if either port is already taken by something else.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${E2E_OUT:-$ROOT/e2e/.output}"
APP_PORT=8080
MOCK_PORT=54321
ALL=(stage1-tingkat reservations reservation-recovery food admin-menu catering mini-buffet)
mkdir -p "$OUT"
export E2E_OUT="$OUT"

port_busy() { (echo >"/dev/tcp/127.0.0.1/$1") >/dev/null 2>&1; }
wait_for() { for _ in $(seq 1 120); do curl -s -o /dev/null "$1" && return 0; sleep 0.5; done; return 1; }

if [ "$#" -eq 0 ] || [ "$1" = "all" ]; then SUITES=("${ALL[@]}"); else SUITES=("$@"); fi
for s in "${SUITES[@]}"; do
  [ -f "$ROOT/e2e/suites/$s.cjs" ] || { echo "Unknown suite: $s (choose from: ${ALL[*]})"; exit 2; }
done

if port_busy "$MOCK_PORT"; then
  echo "Port $MOCK_PORT is in use (a local Supabase?). Stop it first: the suites need the mock backend there."
  exit 2
fi
APP_PID=""
if port_busy "$APP_PORT"; then
  if [ "${E2E_REUSE_APP:-}" != "1" ]; then
    echo "Port $APP_PORT is in use. Stop that dev server (it may point at the real backend), or set"
    echo "E2E_REUSE_APP=1 if it was started by this script's settings against the mock."
    exit 2
  fi
else
  (cd "$ROOT" && SUPABASE_URL="http://localhost:$MOCK_PORT" SUPABASE_PUBLISHABLE_KEY=sb_publishable_mock \
    SUPABASE_SERVICE_ROLE_KEY=mock-service-role VITE_SUPABASE_URL="http://localhost:$MOCK_PORT" \
    VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_mock \
    npx vite dev --host 127.0.0.1 --port "$APP_PORT" --strictPort >"$OUT/vite.log" 2>&1) &
  APP_PID=$!
fi

MOCK_PID=""
cleanup() {
  [ -n "$MOCK_PID" ] && kill "$MOCK_PID" 2>/dev/null
  if [ -n "$APP_PID" ]; then
    # npx starts vite as a grandchild: stop exactly the server this script started.
    pkill -f "vite dev --host 127.0.0.1 --port $APP_PORT --strictPort" 2>/dev/null
    kill "$APP_PID" 2>/dev/null
  fi
}
trap cleanup EXIT

STATUS=0
SUMMARY=()
for s in "${SUITES[@]}"; do
  node "$ROOT/e2e/mock/backend.mjs" >"$OUT/mock-$s.log" 2>&1 &
  MOCK_PID=$!
  wait_for "http://localhost:$MOCK_PORT/" || { echo "Mock backend didn't start"; exit 2; }
  wait_for "http://127.0.0.1:$APP_PORT/" || { echo "App didn't start (see $OUT/vite.log)"; exit 2; }
  echo "== $s"
  node "$ROOT/e2e/suites/$s.cjs" 2>&1 | tee "$OUT/$s.log" | grep -E "^(FAIL|FAILED)|passed" || true
  code=${PIPESTATUS[0]}
  [ "$code" -ne 0 ] && STATUS=1
  SUMMARY+=("$s: $(grep -E 'passed' "$OUT/$s.log" | tail -1) (exit $code)")
  kill "$MOCK_PID" 2>/dev/null; wait "$MOCK_PID" 2>/dev/null; MOCK_PID=""
done
echo; printf '%s\n' "${SUMMARY[@]}"
exit $STATUS
