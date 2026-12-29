#!/bin/sh
set -eu

mkdir -p dist/release
tmp=$(mktemp -d dist/build.XXXXXX)
trap 'rm -rf "$tmp"' EXIT

for target in darwin-arm64 darwin-x64 linux-x64 linux-arm64; do
    bun build --compile --target="bun-$target" src/cli.ts --outfile "$tmp/puk"
    chmod 755 "$tmp/puk"
    COPYFILE_DISABLE=1 tar --format=ustar --numeric-owner -czf "$tmp/puk-$target.tar.gz" -C "$tmp" puk
done

(
    cd "$tmp"
    if command -v sha256sum >/dev/null; then
        sha256sum puk-*.tar.gz > checksums.txt
    else
        shasum -a 256 puk-*.tar.gz > checksums.txt
    fi
    mv puk-*.tar.gz checksums.txt ../release/
)
