#!/bin/sh
set -eu

version=$(node -p 'require("./package.json").version')
if [ "$1" != "v$version" ] || ! echo "$version" | grep -Eq '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$'; then
    echo "Expected a stable tag matching package.json (v$version), got $1" >&2
    exit 1
fi

registry=https://registry.npmjs.org
set -- puk-cli-darwin-arm64 puk-cli-darwin-x64 puk-cli-linux-arm64 puk-cli-linux-x64 puk-cli
for name do
    test -f "dist/npm/$name-$version.tgz" || { echo "Missing $name@$version" >&2; exit 1; }
done
for name do
    status=$(curl -sS --max-time 30 -o /dev/null -w '%{http_code}' "$registry/$name/$version")
    case "$status" in
        200) echo "Skipping published $name@$version" ;;
        404) npm publish "dist/npm/$name-$version.tgz" --registry="$registry" --access public ;;
        *) echo "Cannot check $name@$version (HTTP $status)" >&2; exit 1 ;;
    esac
done
