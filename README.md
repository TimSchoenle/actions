<!--
Generated from scripts/templates/README.md by `bun run generate-docs`. Edit the template, not this
file.

Every row below is read out of the repository itself. Each `action.yaml` and `configs/*.json`
supplies its own name and description, `.release-please-manifest.json` supplies the released
version, and every tag is resolved to the commit it points at, so the `uses:` lines are SHA pins
rather than moving references.

The update-readme job in .github/workflows/update-files.yml runs the same command on every pull
request and commits the result back to the branch. An edit made here is overwritten, not merged.
-->

# Actions

Composite and Node GitHub Actions and shared Renovate presets, each released under its own tag.

[![CI](https://img.shields.io/github/actions/workflow/status/TimSchoenle/actions/scripts-ci.yml?branch=main&label=ci)](https://github.com/TimSchoenle/actions/actions/workflows/scripts-ci.yml)
[![License](https://img.shields.io/github/license/TimSchoenle/actions)](LICENSE)

## What this is

One repository holding the CI parts the other repositories in this account call: the actions under
`actions/`, and the Renovate presets and branch rulesets under `configs/`.

Each directory is its own release-please component, so `actions/rust/clippy` and
`actions/bun/setup-cached` are versioned and tagged apart from each other. A tag names the component
it belongs to, as `actions-<path>-vX.Y.Z` or `configs-<path>-vX.Y.Z`. The tables below carry the
current tag of every component and the `uses:` line that pins it.

`main` holds sources only. Each release tag points at a build commit on the `releases` branch: the
released source commit plus every action bundle, built from it in CI and attested. The
`src-<component>-vX.Y.Z` tags mark the released source commits on `main` for release-please and are
not meant to be pinned. [docs/release-pipeline.md](docs/release-pipeline.md) describes the pipeline,
and [SECURITY.md](SECURITY.md#verifying-a-release) how to verify a release.

## Quick start

Copy a `uses:` line from the tables below. It pins the released tag to the build commit that tag
points at, and repeats the tag in a trailing comment.

Then extend the shared Renovate preset in your `renovate.json`:

```json
{
  "extends": ["github>TimSchoenle/actions//configs/renovate/base"]
}
```

The preset installs a regex manager that matches exactly that shape. It also turns Renovate's
built-in github-actions manager off for this repository, so a pin written without its `# tag=`
comment matches nothing and never moves. The versioning regex carries the component prefix through
as its `compatibility` group. That is what stops a release of `actions-rust-clippy` being offered as
an upgrade to `actions-bun-setup-cached`.

## Table of contents

- [Usage](#usage)
  - [Actions](#actions)
  - [Shared configurations](#shared-configurations)
- [Documentation](#documentation)
- [Contributing](#contributing)
- [Security](#security)
- [License](#license)

## Usage

### Actions

The first column links to the action's directory. Its `action.yaml` declares the inputs and the
outputs. Where an action needs more than that, a README sits next to it.

#### Bun

| Action | Description | Version | Usage |
| --- | --- | --- | --- |
| [Bun Setup-cached](./actions/bun/setup-cached) | Sets up a pinned Bun and installs dependencies from the lockfile, with a node_modules cache that by default only trusted events write to. | [actions-bun-setup-cached-v4.0.0](https://github.com/TimSchoenle/actions/releases/tag/actions-bun-setup-cached-v4.0.0) | `uses: TimSchoenle/actions/actions/bun/setup-cached@49acdef9979f343817ec2a85ddd25e5f34befc8b # tag=actions-bun-setup-cached-v4.0.0` |

#### Common

| Action | Description | Version | Usage |
| --- | --- | --- | --- |
| [Close Pull Request](./actions/common/close-pull-request) | Closes a pull request | [actions-common-close-pull-request-v2.0.15](https://github.com/TimSchoenle/actions/releases/tag/actions-common-close-pull-request-v2.0.15) | `uses: TimSchoenle/actions/actions/common/close-pull-request@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-common-close-pull-request-v2.0.15` |
| [Commit Changes](./actions/common/commit-changes) | Commits changes using the GitHub API to ensure verified bot commits. | [actions-common-commit-changes-v3.1.10](https://github.com/TimSchoenle/actions/releases/tag/actions-common-commit-changes-v3.1.10) | `uses: TimSchoenle/actions/actions/common/commit-changes@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-common-commit-changes-v3.1.10` |
| [Common Commit Generated Files](./actions/common/commit-generated-files) | Commits the merged generator patch from a pull_request run to the pull request branch as a GitHub App, from a workflow_run job. | [actions-common-commit-generated-files-v1.4.6](https://github.com/TimSchoenle/actions/releases/tag/actions-common-commit-generated-files-v1.4.6) | `uses: TimSchoenle/actions/actions/common/commit-generated-files@a912c7f4ca575ec774c791fb5f9dbb695f82c9e5 # tag=actions-common-commit-generated-files-v1.4.6` |
| [Common Commit Patch](./actions/common/commit-patch) | Commits a common/create-patch artifact from this run or from the run run_id names as a verified commit, refusing any path outside allowed_paths, under .github/workflows/ or below a symbolic link. | [actions-common-commit-patch-v3.2.7](https://github.com/TimSchoenle/actions/releases/tag/actions-common-commit-patch-v3.2.7) | `uses: TimSchoenle/actions/actions/common/commit-patch@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-common-commit-patch-v3.2.7` |
| [Common Commit Prepared Files](./actions/common/commit-prepared-files) | Commits the merged generator patch common/prepare-generated-files prepared to the pull request branch as a GitHub App, from the same workflow_run job. | [actions-common-commit-prepared-files-v1.1.6](https://github.com/TimSchoenle/actions/releases/tag/actions-common-commit-prepared-files-v1.1.6) | `uses: TimSchoenle/actions/actions/common/commit-prepared-files@a912c7f4ca575ec774c791fb5f9dbb695f82c9e5 # tag=actions-common-commit-prepared-files-v1.1.6` |
| [Common Create Patch](./actions/common/create-patch) | Uploads the working-tree changes as a binary git patch against HEAD, for common/commit-patch to commit from a job that runs no repository code. Can also upload an empty patch for a given commit without a checkout. | [actions-common-create-patch-v2.1.7](https://github.com/TimSchoenle/actions/releases/tag/actions-common-create-patch-v2.1.7) | `uses: TimSchoenle/actions/actions/common/create-patch@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-common-create-patch-v2.1.7` |
| [Common Download Release Asset](./actions/common/download-release-asset) | Downloads a GitHub release asset, through the REST API asset endpoint when the release download fails, and verifies it against a pinned SHA-256 or a pinned checksums file. | [actions-common-download-release-asset-v1.1.11](https://github.com/TimSchoenle/actions/releases/tag/actions-common-download-release-asset-v1.1.11) | `uses: TimSchoenle/actions/actions/common/download-release-asset@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-common-download-release-asset-v1.1.11` |
| [Common Fetch Head](./actions/common/fetch-head) | Fetches one commit into an empty repository and points HEAD at it without checking anything out, for steps that read only git objects. | [actions-common-fetch-head-v2.1.5](https://github.com/TimSchoenle/actions/releases/tag/actions-common-fetch-head-v2.1.5) | `uses: TimSchoenle/actions/actions/common/fetch-head@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-common-fetch-head-v2.1.5` |
| [Common Find Patch](./actions/common/find-patch) | Reports whether a run uploaded a non-empty common/create-patch artifact, without any secret, so a workflow_run job can skip minting a write token when there is nothing to commit. | [actions-common-find-patch-v1.2.5](https://github.com/TimSchoenle/actions/releases/tag/actions-common-find-patch-v1.2.5) | `uses: TimSchoenle/actions/actions/common/find-patch@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-common-find-patch-v1.2.5` |
| [Common Generated Files Verdict](./actions/common/generated-files-verdict) | Fails a pull request while a generator job failed or left changes uncommitted, and merges every pending generator patch into one artifact for common/commit-patch. | [actions-common-generated-files-verdict-v1.2.16](https://github.com/TimSchoenle/actions/releases/tag/actions-common-generated-files-verdict-v1.2.16) | `uses: TimSchoenle/actions/actions/common/generated-files-verdict@a912c7f4ca575ec774c791fb5f9dbb695f82c9e5 # tag=actions-common-generated-files-verdict-v1.2.16` |
| [Common Modify YAML](./actions/common/modify-yaml) | A action to modify a value in a YAML file while strictly preserving comments and structure | [actions-common-modify-yaml-v3.0.10](https://github.com/TimSchoenle/actions/releases/tag/actions-common-modify-yaml-v3.0.10) | `uses: TimSchoenle/actions/actions/common/modify-yaml@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-common-modify-yaml-v3.0.10` |
| [Common Prepare Generated Files](./actions/common/prepare-generated-files) | Finds the merged generator patch of a pull_request run, fetches the pull request head without a checkout and writes the files the caller checks as the commit would leave them, from a workflow_run job. Uses no secret. | [actions-common-prepare-generated-files-v1.1.8](https://github.com/TimSchoenle/actions/releases/tag/actions-common-prepare-generated-files-v1.1.8) | `uses: TimSchoenle/actions/actions/common/prepare-generated-files@a912c7f4ca575ec774c791fb5f9dbb695f82c9e5 # tag=actions-common-prepare-generated-files-v1.1.8` |
| [Common Read YAML](./actions/common/read-yaml) | A action to read a value from a YAML file using dot notation | [actions-common-read-yaml-v3.0.10](https://github.com/TimSchoenle/actions/releases/tag/actions-common-read-yaml-v3.0.10) | `uses: TimSchoenle/actions/actions/common/read-yaml@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-common-read-yaml-v3.0.10` |
| [Common Readme Variables](./actions/common/readme-variables) | Collect the standard README render payload — repository facts, release, toolchain and a docs index — as strict JSON for render-template | [actions-common-readme-variables-v2.1.15](https://github.com/TimSchoenle/actions/releases/tag/actions-common-readme-variables-v2.1.15) | `uses: TimSchoenle/actions/actions/common/readme-variables@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-common-readme-variables-v2.1.15` |
| [Common Render README](./actions/common/render-readme) | Renders README.md from its Handlebars template with the shared README payload, and either uploads the result as a create-patch artifact or fails when the committed file is stale. | [actions-common-render-readme-v1.1.11](https://github.com/TimSchoenle/actions/releases/tag/actions-common-render-readme-v1.1.11) | `uses: TimSchoenle/actions/actions/common/render-readme@a912c7f4ca575ec774c791fb5f9dbb695f82c9e5 # tag=actions-common-render-readme-v1.1.11` |
| [Common Rotate-app-token](./actions/common/rotate-app-token) | Mints an installation token for each of several GitHub Apps and returns the one whose installation has the most REST budget left, revoking the others. | [actions-common-rotate-app-token-v1.1.3](https://github.com/TimSchoenle/actions/releases/tag/actions-common-rotate-app-token-v1.1.3) | `uses: TimSchoenle/actions/actions/common/rotate-app-token@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-common-rotate-app-token-v1.1.3` |
| [Create Branch](./actions/common/create-branch) | Creates or resets a git branch using GitHub API. | [actions-common-create-branch-v2.0.15](https://github.com/TimSchoenle/actions/releases/tag/actions-common-create-branch-v2.0.15) | `uses: TimSchoenle/actions/actions/common/create-branch@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-common-create-branch-v2.0.15` |
| [Create Pull Request](./actions/common/create-pull-request) | Creates or updates a pull request using GitHub App authentication with optional branch reset. | [actions-common-create-pull-request-v1.0.43](https://github.com/TimSchoenle/actions/releases/tag/actions-common-create-pull-request-v1.0.43) | `uses: TimSchoenle/actions/actions/common/create-pull-request@a912c7f4ca575ec774c791fb5f9dbb695f82c9e5 # tag=actions-common-create-pull-request-v1.0.43` |
| [Delete-Branch](./actions/common/delete-branch) | Deletes a branch from a repository. Fails gracefully if the branch does not exist. | [actions-common-delete-branch-v2.0.16](https://github.com/TimSchoenle/actions/releases/tag/actions-common-delete-branch-v2.0.16) | `uses: TimSchoenle/actions/actions/common/delete-branch@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-common-delete-branch-v2.0.16` |
| [Get App Git Identity](./actions/common/get-app-git-identity) | Resolves the git identity (username, email, user ID) for a GitHub App bot. | [actions-common-get-app-git-identity-v2.0.15](https://github.com/TimSchoenle/actions/releases/tag/actions-common-get-app-git-identity-v2.0.15) | `uses: TimSchoenle/actions/actions/common/get-app-git-identity@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-common-get-app-git-identity-v2.0.15` |
| [Render Template](./actions/common/render-template) | A action to render a Handlebars template file to an output file from a JSON map of variables, deterministically | [actions-common-render-template-v3.0.15](https://github.com/TimSchoenle/actions/releases/tag/actions-common-render-template-v3.0.15) | `uses: TimSchoenle/actions/actions/common/render-template@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-common-render-template-v3.0.15` |
| [Render Template And Commit](./actions/common/render-template-and-commit) | Renders a Handlebars template to a file and commits the result as a verified bot commit, skipping the commit when the render changed nothing. | [actions-common-render-template-and-commit-v1.1.31](https://github.com/TimSchoenle/actions/releases/tag/actions-common-render-template-and-commit-v1.1.31) | `uses: TimSchoenle/actions/actions/common/render-template-and-commit@a912c7f4ca575ec774c791fb5f9dbb695f82c9e5 # tag=actions-common-render-template-and-commit-v1.1.31` |
| [Setup App Git Identity](./actions/common/setup-app-git-identity) | Configures git with the identity of a GitHub App bot and outputs the bot details. | [actions-common-setup-app-git-identity-v2.0.12](https://github.com/TimSchoenle/actions/releases/tag/actions-common-setup-app-git-identity-v2.0.12) | `uses: TimSchoenle/actions/actions/common/setup-app-git-identity@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-common-setup-app-git-identity-v2.0.12` |
| [Upsert Issue](./actions/common/upsert-issue) | Opens or updates a repository issue, updating the previous issue carrying the same identifier. | [actions-common-upsert-issue-v3.0.10](https://github.com/TimSchoenle/actions/releases/tag/actions-common-upsert-issue-v3.0.10) | `uses: TimSchoenle/actions/actions/common/upsert-issue@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-common-upsert-issue-v3.0.10` |
| [Upsert PR Comment](./actions/common/upsert-pr-comment) | Posts a comment on a pull request, updating the previous comment carrying the same identifier. | [actions-common-upsert-pr-comment-v3.0.10](https://github.com/TimSchoenle/actions/releases/tag/actions-common-upsert-pr-comment-v3.0.10) | `uses: TimSchoenle/actions/actions/common/upsert-pr-comment@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-common-upsert-pr-comment-v3.0.10` |

#### Docker

| Action | Description | Version | Usage |
| --- | --- | --- | --- |
| [Docker Image Check](./actions/docker/image-check) | Measures a locally loaded image, warns past a size threshold, scans it with Trivy, uploads the SARIF to code scanning and reports the result on the pull request. | [actions-docker-image-check-v1.1.28](https://github.com/TimSchoenle/actions/releases/tag/actions-docker-image-check-v1.1.28) | `uses: TimSchoenle/actions/actions/docker/image-check@a912c7f4ca575ec774c791fb5f9dbb695f82c9e5 # tag=actions-docker-image-check-v1.1.28` |
| [Docker Image Check Summary](./actions/docker/image-check-summary) | Collects the fragments docker/image-check legs uploaded with comment: summary and posts one table of every image on the pull request. | [actions-docker-image-check-summary-v2.0.18](https://github.com/TimSchoenle/actions/releases/tag/actions-docker-image-check-summary-v2.0.18) | `uses: TimSchoenle/actions/actions/docker/image-check-summary@a912c7f4ca575ec774c791fb5f9dbb695f82c9e5 # tag=actions-docker-image-check-summary-v2.0.18` |

#### Helm

| Action | Description | Version | Usage |
| --- | --- | --- | --- |
| [Apply Helm Chart Updates](./actions/helm/apply-chart-updates) | Applies a set of templated image updates to a Helm chart's values.yaml and bumps Chart.yaml, preserving comments and structure. Every image carries its own version and digest. | [actions-helm-apply-chart-updates-v2.0.15](https://github.com/TimSchoenle/actions/releases/tag/actions-helm-apply-chart-updates-v2.0.15) | `uses: TimSchoenle/actions/actions/helm/apply-chart-updates@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-helm-apply-chart-updates-v2.0.15` |
| [Update Helm Chart Version](./actions/helm/update-chart-version) | Updates a Helm chart's image tags, version and appVersion, then opens a Pull Request. Every image carries its own version and digest, so one call can move a chart with many services. This action requires a bot account with access to the charts repo. | [actions-helm-update-chart-version-v1.8.16](https://github.com/TimSchoenle/actions/releases/tag/actions-helm-update-chart-version-v1.8.16) | `uses: TimSchoenle/actions/actions/helm/update-chart-version@actions-helm-update-chart-version-v1.8.16 # tag=actions-helm-update-chart-version-v1.8.16` |

#### Helper

| Action | Description | Version | Usage |
| --- | --- | --- | --- |
| [Helper Verify-branch-name](./actions/helper/verify-branch-name) | Verify the head branch of a pull request matches a pattern and check whether it comes from a fork | [actions-helper-verify-branch-name-v3.0.10](https://github.com/TimSchoenle/actions/releases/tag/actions-helper-verify-branch-name-v3.0.10) | `uses: TimSchoenle/actions/actions/helper/verify-branch-name@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-helper-verify-branch-name-v3.0.10` |
| [Resolve Branch](./actions/helper/resolve-base-branch) | Resolve the given base branch or return default branch. With optional existence check. | [actions-helper-resolve-base-branch-v2.0.15](https://github.com/TimSchoenle/actions/releases/tag/actions-helper-resolve-base-branch-v2.0.15) | `uses: TimSchoenle/actions/actions/helper/resolve-base-branch@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-helper-resolve-base-branch-v2.0.15` |
| [Verify Commit Authors](./actions/helper/verify-commit-authors) | Verifies that every commit in a PR is authored by a specific set of users and is either signed by GitHub or committed and signed by one of those users. | [actions-helper-verify-commit-authors-v4.0.10](https://github.com/TimSchoenle/actions/releases/tag/actions-helper-verify-commit-authors-v4.0.10) | `uses: TimSchoenle/actions/actions/helper/verify-commit-authors@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-helper-verify-commit-authors-v4.0.10` |

#### Java-gradle

| Action | Description | Version | Usage |
| --- | --- | --- | --- |
| [Java-gradle Auto-spotless](./actions/java-gradle/auto-spotless) | Runs Gradle spotlessApply and uploads the changes as a patch artifact for common/commit-patch to commit from a separate job. Holds no token. | [actions-java-gradle-auto-spotless-v2.0.14](https://github.com/TimSchoenle/actions/releases/tag/actions-java-gradle-auto-spotless-v2.0.14) | `uses: TimSchoenle/actions/actions/java-gradle/auto-spotless@a912c7f4ca575ec774c791fb5f9dbb695f82c9e5 # tag=actions-java-gradle-auto-spotless-v2.0.14` |
| [Java-Gradle Coverage (Codecov)](./actions/java-gradle/coverage-codecov) | Action that measures Java and Kotlin test coverage with JaCoCo through Gradle, and uploads the coverage reports and the JUnit test results to Codecov. | [actions-java-gradle-coverage-codecov-v1.2.6](https://github.com/TimSchoenle/actions/releases/tag/actions-java-gradle-coverage-codecov-v1.2.6) | `uses: TimSchoenle/actions/actions/java-gradle/coverage-codecov@a912c7f4ca575ec774c791fb5f9dbb695f82c9e5 # tag=actions-java-gradle-coverage-codecov-v1.2.6` |
| [Java-Gradle default setup](./actions/java-gradle/setup-base-environment) | Setup Java and Gradle environment for building, with opinionated default settings | [actions-java-gradle-setup-base-environment-v1.2.17](https://github.com/TimSchoenle/actions/releases/tag/actions-java-gradle-setup-base-environment-v1.2.17) | `uses: TimSchoenle/actions/actions/java-gradle/setup-base-environment@dae42664f547544b445d1a5cefea468bff76a7b2 # tag=actions-java-gradle-setup-base-environment-v1.2.17` |

#### Maintenance

| Action | Description | Version | Usage |
| --- | --- | --- | --- |
| [Maintenance Auto-approve-pr](./actions/maintenance/auto-approve-pr) | Auto approve Pull Requests with the given user ids and branches. | [actions-maintenance-auto-approve-pr-v3.0.15](https://github.com/TimSchoenle/actions/releases/tag/actions-maintenance-auto-approve-pr-v3.0.15) | `uses: TimSchoenle/actions/actions/maintenance/auto-approve-pr@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-maintenance-auto-approve-pr-v3.0.15` |
| [Maintenance Auto-rebase](./actions/maintenance/auto-rebase) | Updates open pull requests carrying a label with the latest commits of their base branch, oldest first, through the update-branch API, which merges the base into the head. | [actions-maintenance-auto-rebase-v4.0.10](https://github.com/TimSchoenle/actions/releases/tag/actions-maintenance-auto-rebase-v4.0.10) | `uses: TimSchoenle/actions/actions/maintenance/auto-rebase@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-maintenance-auto-rebase-v4.0.10` |
| [Maintenance Ensure-actions-are-executed](./actions/maintenance/ensure-actions-are-executed) | Ensures selected checks completed successfully when they were started. | [actions-maintenance-ensure-actions-are-executed-v2.0.15](https://github.com/TimSchoenle/actions/releases/tag/actions-maintenance-ensure-actions-are-executed-v2.0.15) | `uses: TimSchoenle/actions/actions/maintenance/ensure-actions-are-executed@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-maintenance-ensure-actions-are-executed-v2.0.15` |
| [Maintenance Rerun-rate-limited](./actions/maintenance/rerun-rate-limited) | Re-runs the failed jobs of recent runs of one workflow when a failed job carries a GitHub API rate limit annotation, optionally only once a token's REST budget has reset. | [actions-maintenance-rerun-rate-limited-v1.1.4](https://github.com/TimSchoenle/actions/releases/tag/actions-maintenance-rerun-rate-limited-v1.1.4) | `uses: TimSchoenle/actions/actions/maintenance/rerun-rate-limited@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-maintenance-rerun-rate-limited-v1.1.4` |
| [Maintenance Timed-auto-merge](./actions/maintenance/timed-auto-merge) | Approve and enable auto-merge on aged pull requests whose head branch matches a pattern and whose commits are all signed by trusted authors. | [actions-maintenance-timed-auto-merge-v3.1.9](https://github.com/TimSchoenle/actions/releases/tag/actions-maintenance-timed-auto-merge-v3.1.9) | `uses: TimSchoenle/actions/actions/maintenance/timed-auto-merge@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-maintenance-timed-auto-merge-v3.1.9` |
| [Maintenance Trigger-coderabbit-review](./actions/maintenance/trigger-coderabbit-review) | Posts a CodeRabbit review command on a pull request as a user account, for repositories CodeRabbit no longer reviews automatically. Skips drafts, closed pull requests, forks and bot authors, and refuses a token that is not a user token. On a schedule, it can instead ask again on every open pull request CodeRabbit turned down on its review allowance once the cooldown has passed. | [actions-maintenance-trigger-coderabbit-review-v3.1.2](https://github.com/TimSchoenle/actions/releases/tag/actions-maintenance-trigger-coderabbit-review-v3.1.2) | `uses: TimSchoenle/actions/actions/maintenance/trigger-coderabbit-review@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-maintenance-trigger-coderabbit-review-v3.1.2` |
| [Maintenance Wipe-cache](./actions/maintenance/wipe-cache) | Deletes every GitHub Actions cache entry recorded for one branch or one pull request merge ref. Refuses the default branch unless allow_default_branch is true. | [actions-maintenance-wipe-cache-v3.1.10](https://github.com/TimSchoenle/actions/releases/tag/actions-maintenance-wipe-cache-v3.1.10) | `uses: TimSchoenle/actions/actions/maintenance/wipe-cache@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-maintenance-wipe-cache-v3.1.10` |

#### Release

| Action | Description | Version | Usage |
| --- | --- | --- | --- |
| [Release Build Actions](./actions/release/build-actions) | Builds JavaScript actions from source with a caller-supplied command, checks that every bundle their manifests name exists, and uploads the bundles with a manifest of their SHA-256 digests as one artifact for release/install-built-actions. | [actions-release-build-actions-v1.1.10](https://github.com/TimSchoenle/actions/releases/tag/actions-release-build-actions-v1.1.10) | `uses: TimSchoenle/actions/actions/release/build-actions@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-release-build-actions-v1.1.10` |
| [Release Install Built Actions](./actions/release/install-built-actions) | Downloads a release/build-actions artifact by ID, verifies every file against the manifest hash the build job published, and copies the bundles into a checkout, so the actions there run on bundles built from that commit. | [actions-release-install-built-actions-v1.4.2](https://github.com/TimSchoenle/actions/releases/tag/actions-release-install-built-actions-v1.4.2) | `uses: TimSchoenle/actions/actions/release/install-built-actions@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-release-install-built-actions-v1.4.2` |
| [Release Plan Release Please](./actions/release/plan-release-please) | Reads release-please state at a commit, read-only. preflight checks that every package has the source tag of its manifest version; plan reports whether the commit merges a pending release pull request and, if so, every release with its tags, name and notes. | [actions-release-plan-release-please-v1.1.10](https://github.com/TimSchoenle/actions/releases/tag/actions-release-plan-release-please-v1.1.10) | `uses: TimSchoenle/actions/actions/release/plan-release-please@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-release-plan-release-please-v1.1.10` |
| [Release Publish Build Commit](./actions/release/publish-build-commit) | Publishes bundles built by release/build-actions: a build commit B with the source commit tree plus the bundles, a fast-forwarded releases branch, consumer tags on B, source tags on the source commit, and GitHub Releases with checksum assets. Every step is idempotent and no repository code runs. | [actions-release-publish-build-commit-v2.0.9](https://github.com/TimSchoenle/actions/releases/tag/actions-release-publish-build-commit-v2.0.9) | `uses: TimSchoenle/actions/actions/release/publish-build-commit@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-release-publish-build-commit-v2.0.9` |
| [Release Resolve Actions](./actions/release/resolve-actions) | Resolves which actions of a checkout have to be built for a set of actions or workflows to run, or which a set of changed files affects: the build directories, the bundle paths and the source paths to filter triggers on. | [actions-release-resolve-actions-v1.1.10](https://github.com/TimSchoenle/actions/releases/tag/actions-release-resolve-actions-v1.1.10) | `uses: TimSchoenle/actions/actions/release/resolve-actions@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-release-resolve-actions-v1.1.10` |

#### Rust

| Action | Description | Version | Usage |
| --- | --- | --- | --- |
| [Rust Auto-format](./actions/rust/auto-format) | Runs cargo fmt and uploads the changes as a patch artifact for common/commit-patch to commit from a separate job. Holds no token. | [actions-rust-auto-format-v2.0.12](https://github.com/TimSchoenle/actions/releases/tag/actions-rust-auto-format-v2.0.12) | `uses: TimSchoenle/actions/actions/rust/auto-format@a912c7f4ca575ec774c791fb5f9dbb695f82c9e5 # tag=actions-rust-auto-format-v2.0.12` |
| [Rust Cargo Deny Prune](./actions/rust/cargo-deny-prune) | Delete the [bans] skip entries in a cargo-deny configuration that cargo-deny reports as unnecessary, so a dependency update that resolves a duplicate stops failing -D unnecessary-skip. In verify mode, check that a changed configuration only lost skip entries. | [actions-rust-cargo-deny-prune-v1.3.6](https://github.com/TimSchoenle/actions/releases/tag/actions-rust-cargo-deny-prune-v1.3.6) | `uses: TimSchoenle/actions/actions/rust/cargo-deny-prune@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-rust-cargo-deny-prune-v1.3.6` |
| [Rust Cargo-check](./actions/rust/cargo-check) | Action that runs cargo check to verify Rust code compiles without errors. | [actions-rust-cargo-check-v2.0.1](https://github.com/TimSchoenle/actions/releases/tag/actions-rust-cargo-check-v2.0.1) | `uses: TimSchoenle/actions/actions/rust/cargo-check@dae42664f547544b445d1a5cefea468bff76a7b2 # tag=actions-rust-cargo-check-v2.0.1` |
| [Rust Clippy](./actions/rust/clippy) | Action that runs clippy to catch common mistakes and improve your Rust code. | [actions-rust-clippy-v2.0.2](https://github.com/TimSchoenle/actions/releases/tag/actions-rust-clippy-v2.0.2) | `uses: TimSchoenle/actions/actions/rust/clippy@dae42664f547544b445d1a5cefea468bff76a7b2 # tag=actions-rust-clippy-v2.0.2` |
| [Rust Config Contract](./actions/rust/config-contract) | Action that checks a terrace-config contract, its Dockerfile LABEL block and a built image against the configuration types they claim to describe. | [actions-rust-config-contract-v2.0.15](https://github.com/TimSchoenle/actions/releases/tag/actions-rust-config-contract-v2.0.15) | `uses: TimSchoenle/actions/actions/rust/config-contract@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-rust-config-contract-v2.0.15` |
| [Rust Coverage (Codecov)](./actions/rust/coverage-codecov) | Action that measures Rust test coverage with cargo llvm-cov and nextest, and uploads the coverage report and the JUnit test results to Codecov. | [actions-rust-coverage-codecov-v2.1.15](https://github.com/TimSchoenle/actions/releases/tag/actions-rust-coverage-codecov-v2.1.15) | `uses: TimSchoenle/actions/actions/rust/coverage-codecov@a912c7f4ca575ec774c791fb5f9dbb695f82c9e5 # tag=actions-rust-coverage-codecov-v2.1.15` |
| [Rust Test](./actions/rust/test) | Action that runs cargo nextest to verify Rust code passes tests. | [actions-rust-test-v2.0.15](https://github.com/TimSchoenle/actions/releases/tag/actions-rust-test-v2.0.15) | `uses: TimSchoenle/actions/actions/rust/test@a912c7f4ca575ec774c791fb5f9dbb695f82c9e5 # tag=actions-rust-test-v2.0.15` |

#### Security

| Action | Description | Version | Usage |
| --- | --- | --- | --- |
| [Security CodeQL](./actions/security/codeql) | Runs CodeQL on one language with build-mode none, excluding test sources so fixtures and assertion messages do not raise alerts, and uploads the result to code scanning. | [actions-security-codeql-v1.1.19](https://github.com/TimSchoenle/actions/releases/tag/actions-security-codeql-v1.1.19) | `uses: TimSchoenle/actions/actions/security/codeql@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-security-codeql-v1.1.19` |
| [Security Jactionlint](./actions/security/jactionlint) | Installs a checksum-verified jactionlint release, checks the workflows, composite actions and Dependabot config, annotates the findings, uploads the SARIF to code scanning under the category jactionlint, and fails the job when a finding counts. | [actions-security-jactionlint-v1.1.14](https://github.com/TimSchoenle/actions/releases/tag/actions-security-jactionlint-v1.1.14) | `uses: TimSchoenle/actions/actions/security/jactionlint@a912c7f4ca575ec774c791fb5f9dbb695f82c9e5 # tag=actions-security-jactionlint-v1.1.14` |
| [Security Zizmor](./actions/security/zizmor) | Runs zizmor over workflows and actions with strict collection, uploads the SARIF to code scanning under the category zizmor, and fails the job on an input zizmor cannot parse or a finding at or above a severity. | [actions-security-zizmor-v2.0.15](https://github.com/TimSchoenle/actions/releases/tag/actions-security-zizmor-v2.0.15) | `uses: TimSchoenle/actions/actions/security/zizmor@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-security-zizmor-v2.0.15` |

#### Terrace

| Action | Description | Version | Usage |
| --- | --- | --- | --- |
| [Terrace Helm Check](./actions/terrace/helm-check) | Runs every offline configuration contract gate over the charts a change touched, with terrace-contract sync --check. Findings become annotations and a job summary. Writes nothing and needs no write token. | [actions-terrace-helm-check-v1.1.15](https://github.com/TimSchoenle/actions/releases/tag/actions-terrace-helm-check-v1.1.15) | `uses: TimSchoenle/actions/actions/terrace/helm-check@a912c7f4ca575ec774c791fb5f9dbb695f82c9e5 # tag=actions-terrace-helm-check-v1.1.15` |
| [Terrace Helm Diff](./actions/terrace/helm-diff) | Reports how the vendored configuration contracts changed against a base revision and what each change costs the charts, with terrace-contract diff. The report goes to the job summary and, given a token, into one pull request comment that later runs update. Never fails on differences. | [actions-terrace-helm-diff-v1.1.15](https://github.com/TimSchoenle/actions/releases/tag/actions-terrace-helm-diff-v1.1.15) | `uses: TimSchoenle/actions/actions/terrace/helm-diff@a912c7f4ca575ec774c791fb5f9dbb695f82c9e5 # tag=actions-terrace-helm-diff-v1.1.15` |
| [Terrace Helm Sync](./actions/terrace/helm-sync) | Brings every file derived from the vendored configuration contracts up to date with terrace-contract sync: pulls each contract from the image its chart pins, then rewrites the value schemas and README credential references. Given a token, commits the result to the branch as a verified commit. | [actions-terrace-helm-sync-v1.1.15](https://github.com/TimSchoenle/actions/releases/tag/actions-terrace-helm-sync-v1.1.15) | `uses: TimSchoenle/actions/actions/terrace/helm-sync@a912c7f4ca575ec774c791fb5f9dbb695f82c9e5 # tag=actions-terrace-helm-sync-v1.1.15` |
| [Terrace Image](./actions/terrace/image) | Holds a service image to the configuration contract its build produced, in any language: the document against the specification, the committed document against its generator, the Dockerfile label block against the document, and the built image itself, read through oras. Optionally attaches the document to the image digest and signs it. | [actions-terrace-image-v1.1.16](https://github.com/TimSchoenle/actions/releases/tag/actions-terrace-image-v1.1.16) | `uses: TimSchoenle/actions/actions/terrace/image@a912c7f4ca575ec774c791fb5f9dbb695f82c9e5 # tag=actions-terrace-image-v1.1.16` |
| [Terrace Release Contract](./actions/terrace/release-contract) | Releases the configuration contract of a pushed service image: verifies every platform of each image against it, attaches it to each digest as an OCI referrer and reads that back by digest, then signs the images and the referrers and publishes the document with its checksum on the GitHub release. Nothing is attached or signed until every image has passed. | [actions-terrace-release-contract-v1.1.6](https://github.com/TimSchoenle/actions/releases/tag/actions-terrace-release-contract-v1.1.6) | `uses: TimSchoenle/actions/actions/terrace/release-contract@a912c7f4ca575ec774c791fb5f9dbb695f82c9e5 # tag=actions-terrace-release-contract-v1.1.6` |
| [Terrace Setup](./actions/terrace/setup) | Installs a signature-verified terrace-contract release on PATH, together with cosign and, when asked, oras. The version comes from the version input or from the cli pin in terrace.yaml. | [actions-terrace-setup-v4.1.4](https://github.com/TimSchoenle/actions/releases/tag/actions-terrace-setup-v4.1.4) | `uses: TimSchoenle/actions/actions/terrace/setup@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-terrace-setup-v4.1.4` |

#### Test

| Action | Description | Version | Usage |
| --- | --- | --- | --- |
| [Setup E2E Test](./actions/test/setup-e2e) | Sets up the environment for E2E testing: generates token, checks out test repo, and checks out actions code. | [actions-test-setup-e2e-v1.2.9](https://github.com/TimSchoenle/actions/releases/tag/actions-test-setup-e2e-v1.2.9) | `uses: TimSchoenle/actions/actions/test/setup-e2e@6d3a21ef7d78ff5186a0e6adff94d5f73b5802b6 # tag=actions-test-setup-e2e-v1.2.9` |



### Shared configurations

The Renovate presets are consumed through `extends`. The ruleset files are GitHub's own export
format: download one and import it under the repository's Settings, then Rules.

Each Checkstyle ruleset lives in its own directory under `configs/checkstyle/`, alongside a
`configs/checkstyle/_shared/` directory holding Lombok-annotation suppressions common to every
ruleset. Checkstyle's `${config_loc}` is a convention property your build tool sets to a local
directory (Gradle's `checkstyle.configDirectory`, Maven's `propertyExpansion`) — it is never
derived from a remote `configLocation` URL — so a ruleset only resolves its suppression files, its
`../_shared/` sibling included, once you vendor both directories into your project and point your
build tool's config directory at your copy of the ruleset directory.

#### GitHub Rulesets

| Config | Description |
| --- | --- |
| [Default Branch: Default Protection Rules](./configs/github-rulesets/branch-default_default-rules.json) | Enforces standard protection rules on the default branch: requires squash-merged PRs with 1 approval that a new push dismisses, plus an extra approval for unattributed changes, signed commits, no force pushes, CodeQL code scanning, and the required status checks listed in scripts/lib/required-checks.ts. |
| [Release Please Branches: Trusted Bots & Admins Only](./configs/github-rulesets/branch-release-please_only-allow-trusted-bots-and-admins.json) | Restricts access to release-please branches, allowing only trusted bots and admins to create, update, or delete them, while enforcing code quality, code scanning and signature requirements. |
| [Release Tags: Only Allow Automatic Release Manager Bot](./configs/github-rulesets/release-tags_only-allow-automatic-release-manager-bot.json) | Enforces that only the Automatic Release Manager bot can create, update, or delete release tags. |
| [Releases Branch: Only Allow Release Bot](./configs/github-rulesets/branch-releases_only-allow-release-bot.json) | Protects the releases branch that every build commit is chained on: nobody else can create, update, delete or rewind it, or push an unsigned commit to it. The Automatic Release Manager bot bypasses every rule here; release/publish-build-commit only ever fast-forwards it with signed commits. |
| [Renovate Branches: Trusted Bots & Admins Only](./configs/github-rulesets/branch-renovate_only-allow-trusted-bots-and-admins.json) | Restricts access to Renovate branches, allowing only trusted bots (Renovate and the repository's GitHub Apps) and admins to manage them, while enforcing code quality, code scanning and signature requirements. |


#### Renovate

| Config | Description | Usage |
| --- | --- | --- |
| [actions](./configs/renovate/actions.json) | Versioning rules for all custom Github Actions defined in this repository | `"extends": ["github>TimSchoenle/actions//configs/renovate/actions"]` |
| [base](./configs/renovate/base.json) | Base configuration to handle custom versioning for all resources in this repository. | `"extends": ["github>TimSchoenle/actions//configs/renovate/base"]` |
| [ci-automerge](./configs/renovate/ci-automerge.json) | Auto-merge rules for all none major Github Actions including custom actions defined in this repository. | `"extends": ["github>TimSchoenle/actions//configs/renovate/ci-automerge"]` |
| [default](./configs/renovate/default.json) | Default configuration for Renovate | `"extends": ["github>TimSchoenle/actions//configs/renovate/default"]` |
| [rust-application](./configs/renovate/rust-application.json) | Rust applications: rust-toolchain plus `rust-version` in every Cargo.toml, moved in the same `rust toolchain` pull request. Not for libraries: there `rust-version` is the MSRV, a compatibility promise raised by decision, not a pin to keep current. | `"extends": ["github>TimSchoenle/actions//configs/renovate/rust-application"]` |
| [rust-toolchain](./configs/renovate/rust-toolchain.json) | Rust toolchain for any Rust repository: `channel` in rust-toolchain.toml and every `rust` Docker image tag move in one pull request that cannot ship half-done. Never touches `rust-version` in Cargo.toml; applications that want it moved too extend rust-application instead. | `"extends": ["github>TimSchoenle/actions//configs/renovate/rust-toolchain"]` |


#### Checkstyle

| Config | Description | Version |
| --- | --- | --- |
| [Application](./configs/checkstyle/application/checkstyle.xml) | Latest Palantir Baseline Checkstyle plus strict final locals/parameters, explicit `this` qualification, and Lombok-annotation-aware suppressions, for application and service code. Unlike the Library ruleset, it omits DesignForExtension and JavadocMethod since this code has no public API surface to document or keep extension-safe. | [configs-checkstyle-application-v1.0.2](https://github.com/TimSchoenle/actions/releases/tag/configs-checkstyle-application-v1.0.2) |
| [Library](./configs/checkstyle/library/checkstyle.xml) | Latest Palantir Baseline Checkstyle plus strict final locals/parameters, explicit `this` qualification, and Lombok-annotation-aware suppressions. Enforces DesignForExtension and a strengthened JavadocMethod so every public and protected member of the library's API is documented and safe to extend. | [configs-checkstyle-library-v1.0.2](https://github.com/TimSchoenle/actions/releases/tag/configs-checkstyle-library-v1.0.2) |

##### Application

Vendor `configs/checkstyle/application/` and `configs/checkstyle/_shared/` into your project, then point your build tool's config directory (Gradle `configDirectory`, Maven `config_loc`) at your copy of `configs/checkstyle/application/`. Or depend on it directly via [JitPack](https://jitpack.io), no vendoring or config directory required:

**Gradle (Kotlin DSL)**

```kotlin
val checkstyleConfig: Configuration by configurations.creating

repositories {
    maven { url = uri("https://jitpack.io") }
}

checkstyle {
    toolVersion = "<your checkstyle version>"
    config = resources.text.fromArchiveEntry(checkstyleConfig, "checkstyle.xml")
}

dependencies {
    checkstyleConfig("de.timscho.actions:checkstyle-application:configs-checkstyle-application-v1.0.2")
    checkstyle("de.timscho.actions:checkstyle-application:configs-checkstyle-application-v1.0.2")
    checkstyle("com.puppycrawl.tools:checkstyle:${checkstyle.toolVersion}")
}
```

**Maven**

```xml
<repositories>
  <repository>
    <id>jitpack.io</id>
    <url>https://jitpack.io</url>
  </repository>
</repositories>

<build>
  <plugins>
    <plugin>
      <groupId>org.apache.maven.plugins</groupId>
      <artifactId>maven-checkstyle-plugin</artifactId>
      <configuration>
        <configLocation>checkstyle.xml</configLocation>
      </configuration>
      <dependencies>
        <dependency>
          <groupId>de.timscho.actions</groupId>
          <artifactId>checkstyle-application</artifactId>
          <version>configs-checkstyle-application-v1.0.2</version>
        </dependency>
      </dependencies>
    </plugin>
  </plugins>
</build>
```

##### Library

Vendor `configs/checkstyle/library/` and `configs/checkstyle/_shared/` into your project, then point your build tool's config directory (Gradle `configDirectory`, Maven `config_loc`) at your copy of `configs/checkstyle/library/`. Or depend on it directly via [JitPack](https://jitpack.io), no vendoring or config directory required:

**Gradle (Kotlin DSL)**

```kotlin
val checkstyleConfig: Configuration by configurations.creating

repositories {
    maven { url = uri("https://jitpack.io") }
}

checkstyle {
    toolVersion = "<your checkstyle version>"
    config = resources.text.fromArchiveEntry(checkstyleConfig, "checkstyle.xml")
}

dependencies {
    checkstyleConfig("de.timscho.actions:checkstyle-library:configs-checkstyle-library-v1.0.2")
    checkstyle("de.timscho.actions:checkstyle-library:configs-checkstyle-library-v1.0.2")
    checkstyle("com.puppycrawl.tools:checkstyle:${checkstyle.toolVersion}")
}
```

**Maven**

```xml
<repositories>
  <repository>
    <id>jitpack.io</id>
    <url>https://jitpack.io</url>
  </repository>
</repositories>

<build>
  <plugins>
    <plugin>
      <groupId>org.apache.maven.plugins</groupId>
      <artifactId>maven-checkstyle-plugin</artifactId>
      <configuration>
        <configLocation>checkstyle.xml</configLocation>
      </configuration>
      <dependencies>
        <dependency>
          <groupId>de.timscho.actions</groupId>
          <artifactId>checkstyle-library</artifactId>
          <version>configs-checkstyle-library-v1.0.2</version>
        </dependency>
      </dependencies>
    </plugin>
  </plugins>
</build>
```



## Documentation

`docs/` holds the two writing standards every repository in this account is held to, which other
repositories link from their own `CONTRIBUTING.md` instead of keeping a copy, and how this repository
releases.

| Document | Purpose |
| --- | --- |
| [docs/readme/README.md](docs/readme/README.md) | What a README contains and in what order, how its prose is written, the template it starts from and the CI job that keeps it rendered. |
| [docs/doc-comments/README.md](docs/doc-comments/README.md) | What carries a doc comment and what it says, with an annex each for Rust, Java and TypeScript. |
| [docs/release-pipeline.md](docs/release-pipeline.md) | How a release is built, attested and published on a build commit, the runbook for a failed release, the repository settings it needs and how to roll it back. |
| [docs/adopting-build-on-release.md](docs/adopting-build-on-release.md) | Reference release workflows for another repository: a single action at the root, and a release-please monorepo. |

## Contributing

Issues and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers the commit
convention release-please reads, the interactive generators that scaffold a new action, and the
checks CI runs. This file and SECURITY.md are generated. An edit to either is reverted on the next
pull request.

## Security

Do not open a public issue for a vulnerability. [SECURITY.md](SECURITY.md) has the private reporting
route and the list of supported versions.

## License

Every action and config here is published under the terms in [LICENSE](LICENSE).
