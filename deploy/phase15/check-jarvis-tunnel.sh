#!/usr/bin/env bash
# Read-only no-cookie proof. Run on the JARVIS VPS after owner config/DNS changes.
# Does not authenticate, follow redirects, print Location values, or touch any route.
set -Eeuo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec node "$HERE/jarvis-tunnel-route.mjs" check "$@"
