#!/usr/bin/env bash
# Writes each cargo-deny configuration CONFIGS names into the workspace exactly as the commit would hold
# it, for cargo-deny-prune's verify mode to compare with its blob at the fetched head (HEAD).
#
# The whole merged patch is applied to a throwaway index holding HEAD, as commit-patch applies it, so
# a rename, copy, deletion or mode change is seen the way the commit would make it, whatever path git
# would attribute the hunk to. Each configuration must then still be a regular file (mode 100644) both
# at HEAD and in that index; its blob there is what reaches the workspace.
#
# The workspace holds a repository fetch-head created without a checkout, so these are the only files
# from the branch that reach it. They are read as data, never executed: nothing is checked out, so no
# attributes or filters apply, and git apply --cached writes the patch's bytes as commit-patch does.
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

# Plain relative paths only: each is also a pathspec and a revision path, so a glob character, a parent
# walk, a .git segment or a leading dash could make git read another file. No segment may start with
# '.' or '-', which rules out all of those at once.
segment='[A-Za-z0-9_][A-Za-z0-9._-]*'
declare -A seen=()
for config in "${configs[@]}"; do
  if ! [[ "${config}" =~ ^${segment}(/${segment})*$ ]]; then
    fail "cargo_deny_configs path '${config}' must be a relative path whose segments start with a letter, digit or '_'."
  fi
  [ -z "${seen[${config}]:-}" ] || fail "cargo_deny_configs names '${config}' more than once."
  seen[${config}]=1
  if [ -e "${config}" ] || [ -L "${config}" ]; then
    fail "'${config}' already exists in the workspace; this step writes it from the fetched head only."
  fi
done

scratch="$(mktemp -d)"
trap 'rm -rf "${scratch}"' EXIT
export GIT_INDEX_FILE="${scratch}/index"
git read-tree HEAD || fail "The fetched head cannot be read."
git apply --cached --whitespace=nowarn -- "${PATCH}" \
  || fail "The merged patch does not apply to the pull request head."

for config in "${configs[@]}"; do
  # Paths are plain (checked above), so each lists exactly that entry; a folder shows as mode 040000.
  head_mode="$(git ls-tree --format='%(objectmode)' HEAD -- "${config}")"
  [ "${head_mode}" = 100644 ] || fail "'${config}' is not a regular file at the pull request head."

  # Captured first so a git failure stops the script under set -e.
  listed="$(git ls-files --format='%(objectmode) %(objectname) %(path)' -- "${config}")"
  committed=""
  while read -r mode object path; do
    if [ "${path}" = "${config}" ]; then
      committed="${mode} ${object}"
    fi
  done <<< "${listed}"
  [ -n "${committed}" ] || fail "The merged patch deletes or renames '${config}'."
  [ "${committed%% *}" = 100644 ] || fail "The merged patch makes '${config}' something other than a regular file."

  mkdir -p -- "$(dirname -- "${config}")"
  git cat-file blob "${committed#* }" > "${config}"
done
echo "Wrote ${configs[*]} as the merged patch leaves them."
