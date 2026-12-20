#!/usr/bin/env bash
# Copies the newest releases of Enerthya Host into this repository.
#
#   scripts/sync.sh          # write files/ and, when a package is missing, the packages branch
#   scripts/sync.sh --push   # and push both
#
# Packages go first: versions.json never names one that is not there yet.
set -euo pipefail

SOURCE="Versune/enerthya-host"
CDN="https://cdn.enerthya.website"
KEEP=3
PUSH=0
[ "${1:-}" = "--push" ] && PUSH=1

cd "$(dirname "$0")/.."
ROOT="$PWD"
TMP="$(mktemp -d)"
trap 'cd "$ROOT"; git worktree remove --force "$TMP/tree" >/dev/null 2>&1 || true; git worktree prune; rm -rf "$TMP"' EXIT

# A release exists some minutes before its package does. Only the ones that have
# both files count.
gh api "repos/$SOURCE/releases?per_page=20" | jq --argjson keep "$KEEP" '
  [.[] | select((.draft or .prerelease) | not)
       | . as $release
       | select(.tag_name | test("^v[0-9]+\\.[0-9]+\\.[0-9]+$"))
       | select([.assets[].name] | contains(["SHA256SUMS", "enerthya-host-\($release.tag_name).tar.gz"]))]
  | sort_by(.tag_name | ltrimstr("v") | split(".") | map(tonumber)) | reverse | .[:$keep]' >"$TMP/releases.json"
mapfile -t TAGS < <(jq -r '.[].tag_name' "$TMP/releases.json")
[ "${#TAGS[@]}" -gt 0 ] || { echo "No release with a package." >&2; exit 1; }

# The branch is called packages and has a folder for each version, so its raw
# address is the one the CDN shows: packages/vX.Y.Z/file.
# ---- packages: one commit without history, so old packages do not pile up ----
git fetch -q origin packages 2>/dev/null && HAVE="$(git ls-tree --name-only FETCH_HEAD | sort)" || HAVE=""
WANT="$(printf '%s\n' "${TAGS[@]}" | sort)"
if [ "$HAVE" != "$WANT" ]; then
  git worktree add -q --detach "$TMP/tree"
  cd "$TMP/tree"
  git checkout -q --orphan "packages-$$"
  git rm -rfq .
  for tag in "${TAGS[@]}"; do
    mkdir "$tag"
    gh release download "$tag" -R "$SOURCE" -D "$tag" \
      -p SHA256SUMS -p "enerthya-host-$tag.tar.gz"
    (cd "$tag" && sha256sum --check --strict SHA256SUMS)
  done
  git add .
  git commit -qm "chore: packages up to ${TAGS[0]}"
  COMMIT="$(git rev-parse HEAD)"
  cd "$ROOT"
  git worktree remove --force "$TMP/tree"
  git branch -qD "packages-$$"
  git branch -qf packages "$COMMIT"
  [ "$PUSH" = 0 ] || git push -q --force origin packages
  echo "packages: ${TAGS[*]}"
fi

# ---- files ---------------------------------------------------------------------
LATEST="${TAGS[0]}"
gh api -H 'Accept: application/vnd.github.raw' "repos/$SOURCE/contents/install.sh?ref=$LATEST" >"$TMP/install.sh"
bash -n "$TMP/install.sh"
head -1 "$TMP/install.sh" | grep -q '^#!/usr/bin/env bash$'
cp "$TMP/install.sh" files/install.sh

SUM="$(git show "packages:$LATEST/SHA256SUMS" 2>/dev/null || git show "FETCH_HEAD:$LATEST/SHA256SUMS")"
jq --arg cdn "$CDN" --arg sum "${SUM%% *}" '.[0] | {
  "enerthya-host": {
    version: (.tag_name | ltrimstr("v")),
    published: .published_at,
    package: "\($cdn)/packages/\(.tag_name)/enerthya-host-\(.tag_name).tar.gz",
    sha256: $sum
  }}' "$TMP/releases.json" >files/versions.json
jq '[.[] | {version: (.tag_name | ltrimstr("v")), published: .published_at, url: .html_url, notes: .body}]' \
  "$TMP/releases.json" >files/releases.json

# ---- templates ----------------------------------------------------------
# The catalog is generated from the main repo's SERVICE_TEMPLATES and checked
# in there; the CDN publishes it as index.json plus one file per template.
gh api -H 'Accept: application/vnd.github.raw' \
  "repos/$SOURCE/contents/catalog/templates.json?ref=$LATEST" >"$TMP/templates.json"
node scripts/sync-templates.mjs "$TMP/templates.json" files/enerthya-host/templates

git add files
if git diff --cached --quiet; then
  echo "files: nothing new"
else
  git commit -qm "chore: Enerthya Host ${LATEST#v}"
  [ "$PUSH" = 0 ] || git push -q origin HEAD
  echo "files: $LATEST"
fi
