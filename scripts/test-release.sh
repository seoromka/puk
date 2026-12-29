#!/bin/sh
set -eu

archive="puk-${1:?expected target, e.g. linux-x64}.tar.gz"
expected=${2:?expected version from package.json}
cd dist/release
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

awk -v name="$archive" '$2 == name {print; count++} END {exit count != 1}' checksums.txt > "$tmp/checksum"
if command -v sha256sum >/dev/null; then
    sha256sum -c "$tmp/checksum"
else
    shasum -a 256 -c "$tmp/checksum"
fi

contents=$(tar -tzf "$archive")
test "$contents" = puk
tar -xzf "$archive" -C "$tmp"
test -x "$tmp/puk"

(
    cd "$tmp"
    version=$(env -i PATH="$PWD" LC_ALL=C ./puk --version)
    if [ "$version" != "$expected" ]; then
        echo "Expected puk $expected, got $version" >&2
        exit 1
    fi
    help=$(env -i PATH="$PWD" LC_ALL=C ./puk --help)
    echo "$help" | grep -F 'Usage: puk'
    echo "$help" | grep -F -- '--version'
    echo "puk $version OK"
)
