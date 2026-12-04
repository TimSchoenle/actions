#!/usr/bin/env bash
# Writes each file PATHS names into the workspace exactly as the commit would hold it, for the
# caller's own checks to compare with its blob at the fetched head (HEAD).
#
# The whole merged patch is applied to a throwaway index holding HEAD, as commit-patch applies it, so
# a rename, copy, deletion or mode change is seen the way the commit would make it, whatever path git
# would attribute the hunk to. Each file must then still be a regular file (mode 100644) both at HEAD
# and in that index; its blob there is what reaches the workspace.
#
# The workspace holds a repository fetch-head created without a checkout, so these are the only files
# from the branch that reach it. They are written as data, never executed: nothing is checked out, so
# no attributes or filters apply, and git apply --cached writes the patch's bytes as commit-patch does.
#
# Writes `check_paths`, the paths one per space, to GITHUB_OUTPUT.
#
# Env: PATHS  whitespace-separated paths, relative to the repository root
#      PATCH  the merged patch, as find-patch validated it
set -euo pipefail

fail() {
  echo "::error::$1"
  exit 1
}

read -r -a paths <<< "$(tr '\n\t' '  ' <<< "${PATHS}")"
[ "${#paths[@]}" -gt 0 ] || fail "check_paths names no file."
[ -f "${PATCH}" ] || fail "The merged patch is not at ${PATCH}."

# Plain relative paths only: each is also a pathspec and a revision path, so a glob character, a parent
# walk, a .git segment or a leading dash could make git read another file. No segment may start with
# '.' or '-', which rules out all of those at once.
segment='[A-Za-z0-9_][A-Za-z0-9._-]*'
declare -A seen=()
for path in "${paths[@]}"; do
  if ! [[ "${path}" =~ ^${segment}(/${segment})*$ ]]; then
    fail "check_paths path '${path}' must be a relative path whose segments start with a letter, digit or '_'."
  fi
  [ -z "${seen[${path}]:-}" ] || fail "check_paths names '${path}' more than once."
  seen[${path}]=1
  if [ -e "${path}" ] || [ -L "${path}" ]; then
    fail "'${path}' already exists in the workspace; this step writes it from the fetched head only."
  fi
done

scratch="$(mktemp -d)"
trap 'rm -rf "${scratch}"' EXIT
export GIT_INDEX_FILE="${scratch}/index"
git read-tree HEAD || fail "The fetched head cannot be read."
git apply --cached --whitespace=nowarn -- "${PATCH}" \
  || fail "The merged patch does not apply to the pull request head."

for path in "${paths[@]}"; do
  # Paths are plain (checked above), so each lists exactly that entry; a folder shows as mode 040000.
  head_mode="$(git ls-tree --format='%(objectmode)' HEAD -- "${path}")"
  [ "${head_mode}" = 100644 ] || fail "'${path}' is not a regular file at the pull request head."

  # Captured first so a git failure stops the script under set -e.
  listed="$(git ls-files --format='%(objectmode) %(objectname) %(path)' -- "${path}")"
  committed=""
  while read -r mode object entry; do
    if [ "${entry}" = "${path}" ]; then
      committed="${mode} ${object}"
    fi
  done <<< "${listed}"
  [ -n "${committed}" ] || fail "The merged patch deletes or renames '${path}'."
  [ "${committed%% *}" = 100644 ] || fail "The merged patch makes '${path}' something other than a regular file."

  mkdir -p -- "$(dirname -- "${path}")"
  git cat-file blob "${committed#* }" > "${path}"
done
echo "check_paths=${paths[*]}" >> "${GITHUB_OUTPUT}"
echo "Wrote ${paths[*]} as the merged patch leaves them."
