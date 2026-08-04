#!/usr/bin/env bash
# run_playwright_tests.sh - run mock or live Playwright browser checks.
#
# Contract:
#   - Normal mode requires node and npm on PATH, node_modules/, and
#     playwright.config.ts at the repo root.
#   - Assumption: playwright.config.ts owns the test server via its webServer
#     block. This script does NOT start run_web_server.sh; Playwright spins up
#     its own dev/preview server as configured in playwright.config.ts.
#   - If dist/index.html or dist/main.js is missing, the webServer block will
#     likely fail. Pass --build (or let the auto-check trigger) to rebuild first.
#   - Pass --build to force a rebuild even when dist/ is already present.
#   - Remaining arguments are forwarded to 'npx playwright test'.
#   - Live mode requires an already-running loopback service and delegates to
#     tests/playwright/e2e/live_image_studio.mjs. It does not build or start a
#     server and does not forward Playwright-runner arguments.
#   - Exits with playwright's exit code.
#   - Prints a clear PASS or FAIL line on completion.
#
# Flags:
#   -h, --help       Print usage and exit 0.
#   --build          Force rebuild of dist/ before running mock tests.
#   --live           Run the paid live walkthrough instead of mock tests.
#   --base-url URL   Required with --live; URL must target localhost.
#
# Examples:
#   bash run_playwright_tests.sh
#   bash run_playwright_tests.sh --build
#   bash run_playwright_tests.sh tests/playwright/smoke.spec.ts
#   bash run_playwright_tests.sh --live --base-url http://127.0.0.1:8123

set -euo pipefail

# Usage
usage() {
	cat <<'USAGE'
Usage: run_playwright_tests.sh [-h|--help] [--build] [PLAYWRIGHT_ARGS...]
       run_playwright_tests.sh --live --base-url http://127.0.0.1:PORT

  -h, --help       Print this help and exit 0.
  --build          Force a dist/ rebuild before running mock tests.
  --live           Run the live localhost walkthrough instead of mock tests.
  --base-url URL   Loopback URL for the already-running live app and backend.

Normal mode is deterministic and makes no paid image requests. Remaining
arguments are forwarded to 'npx playwright test'.

Live mode makes 3 browser generation submissions requesting 4 images total.
Provider billing depends on the backend and model. It never accepts or stores
credentials.
USAGE
}

# Detect live mode before parsing so normal Playwright arguments remain untouched.
LIVE_MODE=0
for argument in "$@"; do
	if [ "$argument" = "--live" ]; then
		LIVE_MODE=1
	fi
done

if [ "$LIVE_MODE" -eq 1 ]; then
	LIVE_BASE_URL=""

	while [ "$#" -gt 0 ]; do
		case "$1" in
			-h|--help)
				usage
				exit 0
				;;
			--live)
				shift
				;;
			--base-url)
				if [ "$#" -lt 2 ]; then
					echo "ERROR: --base-url requires a localhost URL." >&2
					usage >&2
					exit 2
				fi
				case "$2" in
					-*)
						echo "ERROR: --base-url requires a localhost URL." >&2
						usage >&2
						exit 2
						;;
				esac
				LIVE_BASE_URL="$2"
				shift 2
				;;
			--build)
				echo "ERROR: --build is for mock tests and cannot be combined with --live." >&2
				exit 2
				;;
			*)
				echo "ERROR: unsupported live-test argument: $1" >&2
				usage >&2
				exit 2
				;;
		esac
	done

	if [ -z "$LIVE_BASE_URL" ]; then
		echo "ERROR: --live requires --base-url http://127.0.0.1:PORT." >&2
		usage >&2
		exit 2
	fi

	cd "$(git rev-parse --show-toplevel)"

	if ! command -v node >/dev/null 2>&1; then
		echo "ERROR: node not found on PATH. Run ./devel/setup_typescript.sh first." >&2
		exit 1
	fi

	if [ ! -d node_modules/playwright ]; then
		echo "ERROR: Playwright is missing. Run ./devel/setup_playwright.sh first." >&2
		exit 1
	fi

	if [ ! -f tests/playwright/e2e/live_image_studio.mjs ]; then
		echo "ERROR: live Image Studio walkthrough is missing." >&2
		exit 1
	fi

	echo "==> Live walkthrough: 3 browser generation submissions requesting 4 images total."
	echo "==> Provider billing depends on the configured backend and model."
	LIVE_EXIT=0
	set +e
	node tests/playwright/e2e/live_image_studio.mjs --base-url "$LIVE_BASE_URL"
	LIVE_EXIT=$?
	set -e

	if [ "$LIVE_EXIT" -eq 0 ]; then
		echo "PASS: live Playwright walkthrough passed."
	else
		echo "FAIL: live Playwright walkthrough failed (exit code $LIVE_EXIT)." >&2
	fi

	exit "$LIVE_EXIT"
fi

# Parse script-level flags; collect the rest for playwright.
FORCE_BUILD=0
PLAYWRIGHT_ARGS=()

while [ "$#" -gt 0 ]; do
	case "$1" in
		-h|--help)
			usage
			exit 0
			;;
		--build)
			FORCE_BUILD=1
			shift
			;;
		*)
			PLAYWRIGHT_ARGS+=("$1")
			shift
			;;
	esac
done

cd "$(git rev-parse --show-toplevel)"

# Preflight: ensure required tools and project state are present.
if ! command -v node >/dev/null 2>&1; then
	echo "ERROR: node not found on PATH. Install Node.js first." >&2
	exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
	echo "ERROR: npm not found on PATH. Install Node.js first." >&2
	exit 1
fi

if [ ! -d node_modules ]; then
	echo "ERROR: node_modules/ missing. Run 'npm install' first." >&2
	exit 1
fi

if [ ! -f playwright.config.ts ]; then
	echo "ERROR: playwright.config.ts not found at repo root." >&2
	echo "  Is this the right repo? Expected: $(pwd)/playwright.config.ts" >&2
	exit 1
fi

# Build gate: rebuild dist/ when forced or when expected outputs are missing.
if [ "$FORCE_BUILD" -eq 1 ]; then
	echo "==> --build flag set: rebuilding dist/..."
	bash build_github_pages.sh
elif [ ! -f dist/index.html ] || [ ! -f dist/main.js ]; then
	echo "==> dist/index.html or dist/main.js missing: running build_github_pages.sh..."
	bash build_github_pages.sh
fi

# Run Playwright; capture exit code so we can print the summary line.
# ${arr[@]+...} expands to nothing when the array is empty under set -u (bash 3.2 safe).
# [*] on the echo joins args into one display string; [@] on the run line preserves word splitting.
echo "==> npx playwright test ${PLAYWRIGHT_ARGS[*]+"${PLAYWRIGHT_ARGS[*]}"}"
PW_EXIT=0
set +e  # allow playwright to exit non-zero; captured in PW_EXIT below
npx playwright test ${PLAYWRIGHT_ARGS[@]+"${PLAYWRIGHT_ARGS[@]}"}
PW_EXIT=$?
set -e  # re-enable exit-on-error

# Summary line.
if [ "$PW_EXIT" -eq 0 ]; then
	echo "PASS: playwright tests passed."
else
	echo "FAIL: playwright tests failed (exit code $PW_EXIT)."
fi

exit "$PW_EXIT"
