#!/usr/bin/env bash
# Drives cargo-deny-configs.sh against a real repository fetched without a checkout, as fetch-head
# leaves it. Usage: cargo-deny-configs-test.sh <path to cargo-deny-configs.sh>
set -euo pipefail

script="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
scratch="$(mktemp -d)"
trap 'rm -rf "${scratch}"' EXIT
failures=0

git_quiet() { git -c init.defaultBranch=main -c user.name=test -c user.email=test@example.com "$@"; }

# The branch the patches are made from: two configurations and one other file.
source="${scratch}/source"
git_quiet init -q "${source}"
mkdir -p "${source}/cli"
printf '[bans]\nskip = [\n    { crate = "a" },\n    { crate = "b" },\n]\n' > "${source}/deny.toml"
cp "${source}/deny.toml" "${source}/cli/deny.toml"
printf 'version = 1\n' > "${source}/Cargo.lock"
git_quiet -C "${source}" add .
git_quiet -C "${source}" commit -q -m base

# make_patch <name> <command run in the source tree>: the diff the command leaves, then reset.
make_patch() {
  (cd "${source}" && eval "$2" && git diff --binary > "${scratch}/$1.patch" && git checkout -q -- . && git clean -qfd)
}
make_patch lockfile "printf 'version = 2\n' > Cargo.lock"
make_patch prune "sed -i.bak '/crate = \"b\"/d' deny.toml && rm deny.toml.bak && printf 'version = 2\n' > Cargo.lock"
make_patch prune-cli "sed -i.bak '/crate = \"a\"/d' cli/deny.toml && rm cli/deny.toml.bak"
make_patch delete "rm deny.toml"

# run_case <name> <expected exit> <patch> <configs> [setup command run in the workspace]
# Prints the workspace's files after the run into ${scratch}/files for the assertions below.
run_case() {
  local name="$1" want_exit="$2" patch="$3" configs="$4" setup="${5:-}"
  local workspace="${scratch}/ws-${RANDOM}${RANDOM}"
  git_quiet init -q "${workspace}"
  git -C "${workspace}" fetch -q "${source}" HEAD
  git -C "${workspace}" update-ref HEAD FETCH_HEAD
  if [ -n "${setup}" ]; then (cd "${workspace}" && eval "${setup}"); fi

  local status=0
  (cd "${workspace}" && env -i PATH="${PATH}" HOME="${scratch}" CONFIGS="${configs}" PATCH="${scratch}/${patch}" \
    bash "${script}" > /dev/null 2>&1) || status=$?
  last_workspace="${workspace}"

  if [ "${status}" != "${want_exit}" ]; then
    echo "FAIL ${name}: exit ${status} (wanted ${want_exit})"
    failures=$((failures + 1))
    return 1
  fi
  echo "ok   ${name}"
}

# expect_file <case name> <path in the last workspace> <expected content, or ABSENT>
expect_file() {
  local name="$1" file="${last_workspace}/$2" want="$3"
  if [ "${want}" = ABSENT ]; then
    [ ! -e "${file}" ] && return 0
    echo "FAIL ${name}: $2 exists"
  else
    [ -f "${file}" ] && [ "$(cat "${file}")" = "$(printf '%b' "${want}")" ] && return 0
    echo "FAIL ${name}: $2 does not hold the expected text"
  fi
  failures=$((failures + 1))
}

full='[bans]\nskip = [\n    { crate = "a" },\n    { crate = "b" },\n]'
without_b='[bans]\nskip = [\n    { crate = "a" },\n]'
without_a='[bans]\nskip = [\n    { crate = "b" },\n]'

if run_case 'patch that leaves the configuration alone' 0 lockfile.patch deny.toml; then
  expect_file 'untouched configuration is the head copy' deny.toml "${full}"
  expect_file 'other paths of the patch are not written' Cargo.lock ABSENT
fi

if run_case 'patch that prunes the configuration' 0 prune.patch deny.toml; then
  expect_file 'pruned configuration' deny.toml "${without_b}"
  expect_file 'the lockfile hunk is left out' Cargo.lock ABSENT
fi

if run_case 'several configurations, newline-separated, one of them in a folder' 0 prune-cli.patch $'deny.toml\ncli/deny.toml\n'; then
  expect_file 'root configuration unchanged' deny.toml "${full}"
  expect_file 'folder configuration pruned' cli/deny.toml "${without_a}"
fi

# Deleting the file is left for verify to refuse: there is nothing regular to compare.
if run_case 'patch that deletes the configuration' 0 delete.patch deny.toml; then
  expect_file 'deleted configuration is absent' deny.toml ABSENT
fi

run_case 'configuration missing at the head' 1 lockfile.patch other/deny.toml || true
run_case 'a folder at the head is not a configuration' 1 lockfile.patch cli || true
run_case 'no configuration named' 1 lockfile.patch ' ' || true
run_case 'patch file missing' 1 missing.patch deny.toml || true
run_case 'a file already in the workspace is not overwritten' 1 lockfile.patch deny.toml 'printf x > deny.toml' || true
run_case 'a link already in the workspace is not followed' 1 lockfile.patch deny.toml 'ln -s .git/HEAD deny.toml' || true

for path in '../deny.toml' 'cli/../deny.toml' './deny.toml' '.git/config' '-deny.toml' '/deny.toml' \
  'cli//deny.toml' 'de*ny.toml' 'deny.toml:x' 'cli\deny.toml'; do
  if run_case "refuses the path ${path}" 1 lockfile.patch "${path}"; then
    expect_file "nothing written for ${path}" deny.toml ABSENT
  fi
done

if [ "${failures}" -ne 0 ]; then
  echo "${failures} case(s) failed"
  exit 1
fi
echo "All cases passed"
