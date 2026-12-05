#!/bin/bash
# Instala o Dayshift: curl -fsSL https://raw.githubusercontent.com/zaiinehaniel/dayshift/main/install.sh | bash
set -euo pipefail
[ "$(uname)" = "Darwin" ] || { echo "O Dayshift ainda é só para macOS."; exit 1; }
platform=darwin-x86_64; [ "$(uname -m)" = "arm64" ] && platform=darwin-aarch64
latest=$(curl -fsSL https://github.com/zaiinehaniel/dayshift/releases/latest/download/latest.json)
version=$(printf '%s' "$latest" | /usr/bin/plutil -extract version raw -o - -)
url=$(printf '%s' "$latest" | /usr/bin/plutil -extract "platforms.$platform.url" raw -o - -)
dir=/Applications; [ -w "$dir" ] || { dir="$HOME/Applications"; mkdir -p "$dir"; }
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
echo "Baixando o Dayshift $version…"
curl -fsSL "$url" -o "$tmp/Dayshift.app.tar.gz"
tar -xzf "$tmp/Dayshift.app.tar.gz" -C "$tmp"
rm -rf "$dir/Dayshift.app"
ditto "$tmp/Dayshift.app" "$dir/Dayshift.app"
echo "Pronto: $dir/Dayshift.app"
open "$dir/Dayshift.app"
