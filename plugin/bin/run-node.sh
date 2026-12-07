#!/usr/bin/env bash
set -euo pipefail

find_node() {
  local candidates=(
    "/opt/homebrew/bin/node"
    "/usr/local/bin/node"
  )
  local c
  for c in "${candidates[@]}"; do
    if [ -x "$c" ]; then
      printf '%s\n' "$c"
      return 0
    fi
  done

  if command -v node >/dev/null 2>&1; then
    command -v node
    return 0
  fi

  local extra_dirs=(
    "${HOME}/.volta/bin"
    "${HOME}/.fnm/aliases/default/bin"
    "${HOME}/.local/share/fnm/aliases/default/bin"
    "${HOME}/.nvm/versions/node"
  )
  for c in "${extra_dirs[@]}"; do
    if [ -x "${c}/node" ]; then
      printf '%s\n' "${c}/node"
      return 0
    fi
  done

  if [ -d "${HOME}/.nvm/versions/node" ]; then
    local latest_nvm
    latest_nvm="$(ls -1d "${HOME}/.nvm/versions/node"/v*/bin/node 2>/dev/null | sort -V | tail -n 1 || true)"
    if [ -n "$latest_nvm" ] && [ -x "$latest_nvm" ]; then
      printf '%s\n' "$latest_nvm"
      return 0
    fi
  fi

  return 1
}

NODE_BIN="$(find_node || true)"
if [ -z "$NODE_BIN" ]; then
  echo "stack-agy-usage: node executable not found" >&2
  exit 127
fi

exec "$NODE_BIN" "$@"
