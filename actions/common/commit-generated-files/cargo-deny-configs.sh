#!/usr/bin/env bash
# Writes each cargo-deny configuration CONFIGS names into the workspace as the merged patch would leave
# it: the blob at the fetched head (HEAD), then only that file's hunks of PATCH. cargo-deny-prune's
# verify mode then compares each file with its blob at HEAD.
#
# The workspace holds a repository fetch-head created without a checkout, so these are the only files
# from the branch that reach it. They are read as data, never executed: no attributes or filters apply,
# because none are checked out, and git apply runs with autocrlf off so the bytes are the patch's.
#
# Env: CONFIGS  whitespace-separated paths, relative to the repository root
#      PATCH    the merged patch, as find-patch validated it
set -euo pipefail

fail() {
  echo "::error::$1"
  exit 1
}

read -r -a configs <<< "$(tr '\n\t' '  ' <<< "${CONFIGS}")"
[ "${#configs[@]}" -gt 0 ] || fail "cargo_deny_configs names no configuration."
[ -f "${PATCH}" ] || fail "The merged patch is not at ${PATCH}."

# Plain relative paths only: each is also a pathspec for --include and a revision path for cat-file, so a
# glob character, a parent walk, a .git segment or a leading dash could make either read another file. No
# segment may start with '.' or '-', which rules out all of those at once.
segment='[A-Za-z0-9_][A-Za-z0-9._-]*'
includes=()
for config in "${configs[@]}"; do
  if ! [[ "${config}" =~ ^${segment}(/${segment})*$ ]]; then
    fail "cargo_deny_configs path '${config}' must be a relative path whose segments start with a letter, digit or '_'."
  fi
  if [ -e "${config}" ] || [ -L "${config}" ]; then
    fail "'${config}' already exists in the workspace; this step writes it from the fetched head only."
  fi
  if [ "$(git cat-file -t "HEAD:${config}" 2> /dev/null)" != "blob" ]; then
    fail "'${config}' is not a file at the pull request head."
  fi

  mkdir -p -- "$(dirname -- "${config}")"
  git cat-file blob "HEAD:${config}" > "${config}"
  includes+=("--include=${config}")
done

# Hunks for any other path are left out; a patch touching none of these files changes nothing here.
git -c core.autocrlf=false apply --whitespace=nowarn "${includes[@]}" -- "${PATCH}"
echo "Wrote ${configs[*]} as the merged patch leaves them."
