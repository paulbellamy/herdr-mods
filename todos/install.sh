#!/bin/sh
# Installs the todos mod and puts the `todo` CLI on PATH.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
mods="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods"
bin="${BIN_DIR:-$HOME/.local/bin}"

if [ -e "$mods/todos" ]; then
  echo "$mods/todos already exists; not overwriting" >&2
  exit 1
fi
mkdir -p "$mods" "$bin"
cp -R "$here/mods/todos" "$mods/todos"
ln -sf "$here/bin/todo" "$bin/todo"

case ":$PATH:" in
  *":$bin:"*) ;;
  *) echo "add $bin to PATH" ;;
esac
echo "installed todos mod and $bin/todo"
