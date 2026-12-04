#!/usr/bin/env bash
# Drives check-paths.sh against a real repository fetched without a checkout, as fetch-head
# leaves it. Usage: check-paths-test.sh <path to check-paths.sh>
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

# make_patch <name> <command run in the source tree> [line the patch must hold]: the staged diff the
# command leaves, then reset. create-patch diffs with --no-renames; -M here stands for a crafted
# artifact, which find-patch does not stop from carrying renames.
make_patch() {
  (cd "${source}" && eval "$2" && git add -A && git diff --cached --binary -M > "${scratch}/$1.patch" && git_quiet reset -q --hard && git clean -qfd)
  if [ -n "${3:-}" ] && ! grep -qxF -- "$3" "${scratch}/$1.patch"; then
    echo "FAIL $1.patch holds no line '$3'"
    exit 1
  fi
}
make_patch lockfile "printf 'version = 2\n' > Cargo.lock"
make_patch prune "sed -i.bak '/crate = \"b\"/d' deny.toml && rm deny.toml.bak && printf 'version = 2\n' > Cargo.lock"
make_patch prune-cli "sed -i.bak '/crate = \"a\"/d' cli/deny.toml && rm cli/deny.toml.bak"
make_patch delete "rm deny.toml" 'deleted file mode 100644'
make_patch rename "git mv deny.toml evil.rs" 'rename from deny.toml'
make_patch rename-cli "git mv cli/deny.toml cli/old.toml && printf 'x\n' > Cargo.lock" 'rename from cli/deny.toml'
make_patch executable "chmod +x deny.toml && git update-index --chmod=+x deny.toml" 'new mode 100755'
# The link is staged by hand: a checkout without symlink support would stage a copy, and make_patch's
# own `git add -A` would put that copy back over the link.
(cd "${source}" \
  && git update-index --cacheinfo "120000,$(printf Cargo.lock | git hash-object -w --stdin),deny.toml" \
  && git diff --cached --binary > "${scratch}/link.patch" \
  && git_quiet reset -q --hard)
grep -qxF 'new file mode 120000' "${scratch}/link.patch" || { echo "FAIL link.patch holds no link"; exit 1; }
# Content reaching the configuration from another path: its own hunk is only the deletion, so only
# applying the whole patch shows what the commit would hold.
printf '%s\n' 'diff --git a/deny.toml b/deny.toml' 'deleted file mode 100644' '--- a/deny.toml' '+++ /dev/null' \
  '@@ -1,5 +0,0 @@' '-[bans]' '-skip = [' '-    { crate = "a" },' '-    { crate = "b" },' '-]' \
  'diff --git a/Cargo.lock b/deny.toml' 'similarity index 100%' 'copy from Cargo.lock' 'copy to deny.toml' \
  > "${scratch}/copy.patch"
printf '%s\n' 'diff --git a/deny.toml b/deny.toml' '--- a/deny.toml' '+++ b/deny.toml' '@@ -1 +1 @@' '-[nope]' '+[bans]' \
  > "${scratch}/stale.patch"

# run_case <name> <0, or the refusal the output must hold> <patch> <configs> [setup run in the workspace]
# A refusal must exit 1 and name its reason, so a case cannot pass on some other failure.
run_case() {
  local name="$1" want="$2" patch="$3" configs="$4" setup="${5:-}"
  local workspace="${scratch}/ws-${RANDOM}${RANDOM}"
  git_quiet init -q "${workspace}"
  git -C "${workspace}" fetch -q "${source}" HEAD
  git -C "${workspace}" update-ref HEAD FETCH_HEAD
  # Its last command must succeed: set -e does not reach a function called under `|| true`.
  if [ -n "${setup}" ] && ! (cd "${workspace}" && eval "${setup}"); then
    echo "FAIL ${name}: setup failed"
    failures=$((failures + 1))
    return 1
  fi

  local status=0 output
  output="$(cd "${workspace}" && env -i PATH="${PATH}" HOME="${scratch}" PATHS="${configs}" GITHUB_OUTPUT="${workspace}.output" PATCH="${scratch}/${patch}" \
    bash "${script}" 2>&1)" || status=$?
  last_workspace="${workspace}"

  if [ "${want}" = 0 ]; then
    if [ "${status}" != 0 ]; then
      echo "FAIL ${name}: exit ${status} (wanted 0): ${output}"
      failures=$((failures + 1))
      return 1
    fi
  elif [ "${status}" != 1 ] || [[ "${output}" != *"${want}"* ]]; then
    echo "FAIL ${name}: exit ${status}, wanted 1 with '${want}': ${output}"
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
  if [ "$(cat "${last_workspace}.output")" != 'check_paths=deny.toml cli/deny.toml' ]; then
    echo "FAIL the check_paths output is not the paths one per space"
    failures=$((failures + 1))
  fi
fi

# Written as the commit would hold it, for verify to refuse.
if run_case 'patch that copies another file over the configuration' 0 copy.patch deny.toml; then
  expect_file 'the copied content is what is written' deny.toml 'version = 1'
fi

# The commit would hold no configuration, or another file in its place: refused before any check runs.
gone='deletes or renames'
not_file='something other than a regular file'
run_case 'patch that deletes the configuration' "${gone}" delete.patch deny.toml || true
run_case 'patch that renames the configuration to an allowed path' "${gone}" rename.patch deny.toml || true
run_case 'patch that renames a later configuration' "${gone} 'cli/deny.toml'" rename-cli.patch 'deny.toml cli/deny.toml' || true
run_case 'patch that makes the configuration executable' "${not_file}" executable.patch deny.toml || true
run_case 'patch that replaces the configuration with a link' "${not_file}" link.patch deny.toml || true
run_case 'patch that does not apply to the head' 'does not apply' stale.patch deny.toml || true

at_head='is not a regular file at the pull request head'
run_case 'configuration missing at the head' "${at_head}" lockfile.patch other/deny.toml || true
run_case 'a folder at the head is not a configuration' "${at_head}" lockfile.patch cli || true
# Run in a workspace: makes the head's deny.toml a link to Cargo.lock, which the lockfile patch still
# applies to.
link_head() {
  local link tree
  link="$(printf Cargo.lock | git hash-object -w --stdin)"
  tree="$(git ls-tree HEAD \
    | awk -v link="${link}" '$4 == "deny.toml" { $1 = "120000"; $3 = link } { printf "%s %s %s\t%s\n", $1, $2, $3, $4 }' \
    | git mktree)"
  git update-ref HEAD "$(git_quiet commit-tree -p HEAD -m link "${tree}")"
  [ "$(git ls-tree --format='%(objectmode)' HEAD -- deny.toml)" = 120000 ]
}
run_case 'a link at the head is not a configuration' "${at_head}" lockfile.patch deny.toml link_head || true
run_case 'no configuration named' 'names no file' lockfile.patch ' ' || true
run_case 'a configuration named twice' 'more than once' lockfile.patch 'deny.toml deny.toml' || true
run_case 'patch file missing' 'merged patch is not at' missing.patch deny.toml || true
exists='already exists in the workspace'
run_case 'a file already in the workspace is not overwritten' "${exists}" lockfile.patch deny.toml 'printf x > deny.toml' || true
run_case 'a link already in the workspace is not followed' "${exists}" lockfile.patch deny.toml 'ln -s .git/HEAD deny.toml' || true

for path in '../deny.toml' 'cli/../deny.toml' './deny.toml' '.git/config' '-deny.toml' '/deny.toml' \
  'cli//deny.toml' 'de*ny.toml' 'deny.toml:x' 'cli\deny.toml'; do
  if run_case "refuses the path ${path}" 'must be a relative path' lockfile.patch "${path}"; then
    expect_file "nothing written for ${path}" deny.toml ABSENT
  fi
done

if [ "${failures}" -ne 0 ]; then
  echo "${failures} case(s) failed"
  exit 1
fi
echo "All cases passed"
