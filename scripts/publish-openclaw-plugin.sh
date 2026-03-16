#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PLUGIN_DIR="$ROOT_DIR/packages/openclaw-flowmail"
LOCAL_TOKEN=""
if [[ -f "$ROOT_DIR/.env.local" ]]; then
  LOCAL_TOKEN_LINE="$(grep -E '^FLOWMAIL_NPM_TOKEN=' "$ROOT_DIR/.env.local" || true)"
  if [[ -n "$LOCAL_TOKEN_LINE" ]]; then
    LOCAL_TOKEN="${LOCAL_TOKEN_LINE#FLOWMAIL_NPM_TOKEN=}"
  fi
fi
TOKEN="${FLOWMAIL_NPM_TOKEN:-${NODE_AUTH_TOKEN:-${LOCAL_TOKEN}}}"

if [[ -z "$TOKEN" ]]; then
  echo "Missing FLOWMAIL_NPM_TOKEN or NODE_AUTH_TOKEN." >&2
  echo "Create a granular npm token with publish access to @flowmail and bypass 2FA, then retry." >&2
  exit 1
fi

TMP_NPMRC="$(mktemp /tmp/flowmail-npmrc.XXXXXX)"
cleanup() {
  rm -f "$TMP_NPMRC"
}
trap cleanup EXIT

cat >"$TMP_NPMRC" <<EOF
registry=https://registry.npmjs.org/
//registry.npmjs.org/:_authToken=${TOKEN}
EOF

cd "$PLUGIN_DIR"
npm publish --userconfig "$TMP_NPMRC"
