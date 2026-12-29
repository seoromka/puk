#!/bin/sh
set -eu

tag=${1:?expected a release tag}
# The releases list includes drafts for this job's write token. Read all pages
# before checking for absence so a failed request cannot trigger a new release.
pages=$(gh api --paginate --slurp 'repos/{owner}/{repo}/releases?per_page=100')
state=$(printf '%s\n' "$pages" | jq -er --arg tag "$tag" '
    if type != "array" or length == 0 or any(.[]; type != "array")
    then error("Invalid release list") else . end
    | [.[][] | select(.tag_name == $tag)]
    | if length == 0 then "missing"
      elif length != 1 then error("Multiple releases for " + $tag)
      elif .[0].draft == false then "published"
      elif .[0].draft != true then error("Invalid release for " + $tag)
      elif (.[0].body // "" | test("\\S")) then "draft"
      else error("Draft " + $tag + " has no release notes") end
')
case "$state" in
    published)
        echo "Release $tag is already published"
        exit 0 ;;
    missing) gh release create "$tag" --verify-tag --draft --generate-notes ;;
    draft) : ;;
    *) exit 1 ;;
esac

# A failed upload leaves the draft available for the next attempt.
gh release upload "$tag" --clobber \
    dist/release/puk-darwin-arm64.tar.gz dist/release/puk-darwin-x64.tar.gz \
    dist/release/puk-linux-arm64.tar.gz dist/release/puk-linux-x64.tar.gz \
    dist/release/checksums.txt
gh release edit "$tag" --draft=false
