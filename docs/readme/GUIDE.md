# The README contract

What a README contains, in what order, and how CI keeps it true. Prose style is
[PROSE.md](./PROSE.md); this is structure and machinery.

## Contents

- [The rule underneath](#the-rule-underneath)
- [The payload](#the-payload)
- [Section order](#section-order)
- [Rules that are not negotiable](#rules-that-are-not-negotiable)
- [Archetypes](#archetypes)
- [The workflow](#the-workflow)
- [Traps](#traps)
- [Before you open the pull request](#before-you-open-the-pull-request)

## The rule underneath

**Any string that also lives in a manifest comes from the payload.**

No typed version, tag, image name, MSRV, licence identifier or chart version. That is the rule the
whole system exists to enforce, and every other rule here supports it. A README that quotes a version
is a README that is wrong one release later; a README that interpolates one is corrected by the commit
that bumps it.

The check that makes it real is a job rendering the template with `check: 'true'` and failing when the
committed file differs. Make it a required check. Without that the template is documentation about
documentation.

## The payload

[readme-variables](../../actions/common/readme-variables) reads the repository's manifest, walks
`docs-dir` (default `docs`), and emits one strict-JSON object. Its README documents every field. The
shape, with `?` marking a key that is omitted when the manifest has no value for it:

```text
repo       owner, name, slug, branch, url, ecosystem, manifest,
           package?, description?, license?, homepage?
release    version, tag
toolchain  depends on the manifest, see below; every key is optional
docs[]     path, title, summary
```

It reads `Cargo.toml`, `package.json`, `Chart.yaml` or `gradle.properties`, detected in that order or
named through the `manifest` input:

| Manifest            | `repo.ecosystem` | `release.version`                                     | `toolchain`                                                                             |
| ------------------- | ---------------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `Cargo.toml`        | `cargo`          | `[package] version`, or `[workspace.package] version` | `msrv` from `rust-version`, `edition`                                                   |
| `package.json`      | `npm`            | `version`                                             | `node` from `engines.node`                                                              |
| `Chart.yaml`        | `chart`          | `version`, the chart's own                            | `appVersion`, `kubeVersion`                                                             |
| `gradle.properties` | `gradle`         | `version`                                             | `jdk` from `javaVersion`, `java.version` or `jdkVersion`; `gradle` from `gradleVersion` |

A Cargo workspace root with no `[package]` is read from `[workspace.package]`, and a root `[package]` that inherits
a field with `field.workspace = true` or `field = { workspace = true }` resolves it from the same file. A virtual workspace has no package name, so
`repo.package` is omitted.

`release.tag` is `release.version` with the `tag-prefix` input joined in front. The default is `v`.
A repository whose tags are not `v1.2.3` sets the prefix, or sets it to `''` for a bare version.

`docs` lists every file under `docs-dir`, sorted, with `path` relative to the repository root. A
Markdown file contributes its first heading as `title`, or its path when it has none, and its first
paragraph as `summary`, truncated at a word boundary when it runs past 200 characters. Releases up
to and including `actions-common-readme-variables-v2.0.0` read only the paragraph's first line, so
under those a hard-wrapped opening paragraph gives a summary that stops mid-sentence. Front matter,
fenced blocks and HTML comments are skipped on the way. Any other file is listed by path,
with `summary` set to `''`. A missing `docs-dir` yields `[]` and is not an error.

Nothing reaches the payload from the network, the clock or the environment. That is what lets
`check: 'true'` be a merge gate rather than a suggestion.

**Absent facts are omitted, not emitted empty.** `repo.package`, `repo.description`, `repo.license`,
`repo.homepage` and every `toolchain` key are left out when the manifest has none, so a bare
`{{ repo.description }}` fails the render in strict mode. That is the signal you want: a blank where a
project's one-liner belongs is worse than a red step. Either add the field to the manifest, which is
the right answer, or guard the reference with `{{#if repo.description}}`.

Anything the action cannot derive, such as configuration tables, publish targets or a rendered
example file, comes from the repository's own generator through the `extra` input and is deep-merged
over the derived payload. [The first trap](#extra-merges-and-a-same-named-key-replaces) is what that
merge does to a key both sides define.

## Section order

Sections that do not apply are omitted. None is reordered, and nothing is inserted between them.

| #   | Section                               | Source                            |
| --- | ------------------------------------- | --------------------------------- |
| 00  | Provenance banner, as an HTML comment | authored                          |
| 01  | `H1` title                            | `{{ repo.name }}`                 |
| 02  | One-line description                  | `{{ repo.description }}`          |
| 03  | Badge row                             | payload                           |
| 04  | What this is                          | authored                          |
| 05  | Quick start                           | payload                           |
| 06  | Table of contents                     | only above 100 rendered lines     |
| 07  | Features                              | authored                          |
| 08  | Installation                          | payload                           |
| 09  | Usage                                 | authored                          |
| 10  | Configuration                         | generated tables                  |
| 11  | Operations                            | services only                     |
| 12  | Compatibility                         | `{{ toolchain.* }}`               |
| 13  | Documentation                         | `{{#each docs}}`                  |
| 14  | Contributing                          | authored, short                   |
| 15  | Security                              | authored, short                   |
| 16  | License                               | `{{ repo.license }}`, always last |

**The banner** names the template path, the payload command and the check that gates drift. It
survives into the rendered file on purpose: that is where whoever is about to edit the wrong file
will be looking.

**What this is** is two to four sentences on the problem it solves and who it is for. Not a feature
list restated as prose.

**Quick start** is one copy-pasteable block that reaches a working result in under a minute.

**Configuration** carries the full table only when it fits in roughly forty rows. Past that: the five
most-used keys, and a link to a generated `docs/CONFIGURATION.md`.

## Rules that are not negotiable

- Exactly one `H1`. No skipped heading levels. **No emoji in headings.**
- Under **400 rendered lines**. Past that, content moves to `docs/` and the generated documentation
  table links it.
- **At most five badges**, every one a link, in five slots and this order: what is published
  (release, registry or image), CI, coverage or the archetype's own badge (API docs, live site),
  licence, toolchain (MSRV or JDK). [Archetypes](#archetypes) lists which apply. Drop one that does
  not apply rather than substituting a decorative one. No visitor counters, no "made with love".
- **A project with a Helm chart keeps its chart badge**, directly after the release or image badge
  in the first slot. It is the one badge allowed to take the row to six: the chart is a second
  published artefact with its own version, and a reader deploying to Kubernetes looks for it first.
- **The coverage badge is Codecov's**, directly after CI:
  `[![Coverage](https://codecov.io/gh/{{ repo.slug }}/graph/badge.svg)](https://codecov.io/gh/{{ repo.slug }})`.
  It carries no `?token=`, which a public repository's badge does not need, and no `/branch/`
  segment, because without one Codecov shows the default branch.
- Every fenced block is language-tagged.
- In-repo links are relative; cross-repo links are absolute.
- Never put a fenced config dump where its comments will be parsed as headings. It wrecks the
  outline, and the outline is how GitHub builds its "Outline" panel.

## Archetypes

The order never changes. What changes is which sections apply and which badges resolve.

| Archetype        | Install sections                   | Dropped                           | Badges                                                     |
| ---------------- | ---------------------------------- | --------------------------------- | ---------------------------------------------------------- |
| Library          | package manager, or git dependency | Operations                        | registry, CI, docs, licence, MSRV                          |
| Service          | Docker, Helm, source               | —                                 | image, chart, CI, coverage, licence, MSRV                  |
| Application      | Docker, source                     | —                                 | release, chart if one exists, CI, live site, licence, MSRV |
| Chart collection | Helm                               | Configuration, which is per chart | CI, licence                                                |
| JVM artefact     | Gradle, Maven                      | Operations                        | Maven Central, CI, licence, JDK                            |
| CI monorepo      | —                                  | Configuration, Operations         | CI, licence                                                |

A library that is not published to a registry documents the tagged git dependency and says so. Do not
write a `cargo add` line for a crate with `publish = false`.

## The workflow

Three jobs. Copy every third-party pin from a neighbouring workflow in the same repository rather
than inventing one.

```yaml
name: docs

on:
  pull_request:
  push:
    branches: [main]

concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true

permissions: {}

jobs:
  # Runs the pull request's own code, so it holds no secret and only a read-only GITHUB_TOKEN.
  # It renders README.md in place and uploads the difference against the head commit as a patch.
  render:
    name: render
    if: github.event_name == 'pull_request'
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - name: Harden Runner
        uses: step-security/harden-runner@<sha> # v2.22.2
        with:
          egress-policy: audit

      # The head, not the merge commit: the patch is committed to the branch, so it has to be
      # computed against the commit the branch points at.
      - name: Checkout
        uses: actions/checkout@<sha> # v7.0.1
        with:
          persist-credentials: false
          ref: ${{ github.event.pull_request.head.sha }}

      # Only where the repository has its own generator. See "Traps" before writing this.
      - name: Generate the configuration payload
        id: config
        run: |
          set -euo pipefail
          json="$(<the repository's generator>)"
          echo "json=${json}" >> "$GITHUB_OUTPUT"

      - name: Collect the README payload
        id: variables
        uses: TimSchoenle/actions/actions/common/readme-variables@814f27d3be2af8d76f8e9cb64ff5353471592c5b # tag=actions-common-readme-variables-v2.1.10
        with:
          branch: ${{ github.event.repository.default_branch }}
          extra: ${{ steps.config.outputs.json }}

      - name: Render README.md
        uses: TimSchoenle/actions/actions/common/render-template@814f27d3be2af8d76f8e9cb64ff5353471592c5b # tag=actions-common-render-template-v3.0.10
        with:
          template: .github/templates/README.md.hbs
          output: README.md
          variables: ${{ steps.variables.outputs.variables }}

      - name: Create Patch
        uses: TimSchoenle/actions/actions/common/create-patch@814f27d3be2af8d76f8e9cb64ff5353471592c5b # tag=actions-common-create-patch-v2.1.4
        with:
          artifact_name: readme
          paths: README.md

  # Commits the patch. Nothing from the checkout is executed here; it exists for git's objects, and
  # commit-patch refuses any path outside allowed_paths. A pull request from a fork receives no
  # secrets, so the job is skipped for it and the verify job reports the stale file instead.
  commit:
    name: commit
    needs: render
    if: github.event.pull_request.head.repo.full_name == github.repository
    runs-on: ubuntu-latest
    permissions:
      contents: read # the commit is made through the App token below
    steps:
      - name: Harden Runner
        uses: step-security/harden-runner@<sha> # v2.22.2
        with:
          egress-policy: block
          allowed-endpoints: >
            github.com:443
            api.github.com:443
            objects.githubusercontent.com:443
            release-assets.githubusercontent.com:443
            *.actions.githubusercontent.com:443

      - name: Checkout
        uses: actions/checkout@<sha> # v7.0.1
        with:
          persist-credentials: false
          ref: ${{ github.event.pull_request.head.sha }}

      - name: Generate Bot Token
        id: generate_token
        uses: actions/create-github-app-token@<sha> # v3.3.0
        with:
          app-id: ${{ secrets.ACTIONS_MAINTENANCE_APP_ID }}
          private-key: ${{ secrets.ACTIONS_MAINTENANCE_PRIVATE_KEY }}
          # Scope it. An unscoped App token inherits every permission the installation holds,
          # which zizmor's `github-app` rule reports as an error.
          permission-contents: write

      - name: Commit README.md
        uses: TimSchoenle/actions/actions/common/commit-patch@814f27d3be2af8d76f8e9cb64ff5353471592c5b # tag=actions-common-commit-patch-v3.2.1
        with:
          token: ${{ steps.generate_token.outputs.token }}
          artifact_name: readme
          allowed_paths: README.md
          commit_message: 'docs: render README from its template'

  # The drift gate. Make this a required check.
  verify:
    name: readme
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - name: Harden Runner
        uses: step-security/harden-runner@<sha> # v2.22.2
        with:
          egress-policy: audit

      - name: Checkout
        uses: actions/checkout@<sha> # v7.0.1
        with:
          persist-credentials: false

      - name: Generate the configuration payload
        id: config
        run: |
          set -euo pipefail
          json="$(<the repository's generator>)"
          echo "json=${json}" >> "$GITHUB_OUTPUT"

      - name: Collect the README payload
        id: variables
        uses: TimSchoenle/actions/actions/common/readme-variables@814f27d3be2af8d76f8e9cb64ff5353471592c5b # tag=actions-common-readme-variables-v2.1.10
        with:
          branch: ${{ github.event.repository.default_branch }}
          extra: ${{ steps.config.outputs.json }}

      - name: Verify README.md is current
        uses: TimSchoenle/actions/actions/common/render-template@814f27d3be2af8d76f8e9cb64ff5353471592c5b # tag=actions-common-render-template-v3.0.10
        with:
          template: .github/templates/README.md.hbs
          output: README.md
          variables: ${{ steps.variables.outputs.variables }}
          check: 'true'
```

The render and the commit are separate jobs because the generator is the pull request's code. Code
running in a job can read every credential that job holds, so a generator sharing a job with the
App token could push anything the token allows. The split leaves the generator a read-only
`GITHUB_TOKEN` and no secret, and gives the job that holds the App token nothing to execute. This repository's own `update-files.yml` has the
same shape for the same reason.

[render-template-and-commit](../../actions/common/render-template-and-commit) does both in one job.
It is safe only when no step before it executes repository code, which in practice means the
repository has no generator. Once one is added, move to the split above.

The commit is made with an App token, not `GITHUB_TOKEN`, because a push made with `GITHUB_TOKEN`
starts no workflow run. With it, the rendered commit would never reach the verify job, and branch
protection would wait on a check that never reports.

The `# tag=` comment is not decoration. Renovate matches it to keep the pin current, and a pin
without one goes stale silently. A `customManager` in this repository's `renovate.json` reads the
`TimSchoenle/actions` pins on this page as well, so they move with each release. The `<sha>`
placeholders are third-party pins, left for you to copy from a workflow Renovate already maintains.

Adapting an existing docs workflow is preferred over replacing it. The repository's own payload
generator is never deleted, because it is where the configuration tables come from.

## Traps

Four things that have each cost real debugging time.

### `extra` merges, and a same-named key replaces

A generator emitting `"repo": "owner/name"` as a **string** flattens the action's `repo` **object**,
taking `repo.slug`, `repo.url`, `repo.description` and `repo.license` with it. Audit any generator for
`repo`, `branch`, `release`, `toolchain` and `docs` before wiring it in, and strip those from the
generator rather than working around them in the template.

Arrays replace rather than concatenate. A caller supplying `publish.crates` means _these are the
crates_; appending to a derived list would make the result depend on what the reader happened to find.

`null` replaces too, which is how a generator removes a derived value while keeping the name defined
for strict mode. Keys named `__proto__`, `constructor` or `prototype` anywhere in `extra` fail the step.

### Set `branch` explicitly

```yaml
branch: ${{ github.event.repository.default_branch }}
```

The action defaults `branch` to `github.ref_name`, which on a `pull_request` event is `<number>/merge`.
Left alone it writes `?branch=42/merge` into badge and permalink URLs, and the drift gate then fails on
every merge for a reason invisible in the diff.

### Assign the payload before echoing it

```bash
# Wrong. Exit status belongs to `echo`, so a failed generator leaves the step green.
echo "json=$(generator)" >> "$GITHUB_OUTPUT"

# Right. `set -e` does abort on a failed assignment.
json="$(generator)"
echo "json=${json}" >> "$GITHUB_OUTPUT"
```

With the first form, a generator that fails produces an empty `extra`, readme-variables reads empty
`extra` as `{}` by design, and the failure surfaces as a strict-mode error about an undefined template
variable several steps later. That is exactly how it presented the one time it happened: a Gradle
build that could not configure reported `"id" not defined in undefined`.

Prefer reading values out of files over invoking a build tool at all. A build that cannot configure is
one more thing between the facts and the render.

### Strict mode checks root names, not what is inside them

render-template's strict mode goes further than Handlebars' own. Before rendering, it checks the root
name of every path the template reads, including block, helper and sub-expression arguments.
`{{ missing }}`, `{{#each missing}}` and `{{#if missing}}` all fail the step when `missing` is not in
the payload. Two things still pass silently:

- **A deeper segment of an argument.** Only the first segment is checked, so `{{#if toolchain.msrv}}`
  is allowed when `toolchain` exists without `msrv`. That is what makes guarding an optional field
  work, and it is also why a typo such as `{{#each toolchain.nodes}}` renders an empty block instead
  of failing. A bare `{{ toolchain.nodes }}` does fail.
- **Names inside a block body.** Inside `{{#each docs}}`, `{{ summary }}` resolves against one
  element, whose shape the payload does not declare, so it is not checked.

Give a field that may be empty a fallback, and keep a table row on one line, since every newline in
the template is a newline in the rendered table:

```text
{{#each docs}}| [{{ title }}]({{ path }}) | {{ default (mdCell summary) "—" }} |
{{/each}}
```

## Before you open the pull request

1. `README.md` renders from the template, banner included.
2. A `verify` job renders with `check: 'true'` and fails on any difference, and it is a required
   check.
3. No job that holds a secret or a write-capable token runs the repository's generator or any
   other repository code.
4. Section order holds; only inapplicable sections are missing.
5. No manifest-derived string is typed into the template.
6. One `H1`, no skipped levels, no emoji in headings, under 400 lines.
7. Both [PROSE.md](./PROSE.md) checks are within budget.
8. Every fence is language-tagged; every in-repo link resolves.
9. The quick start has been run from a clean checkout.
10. The GitHub repository description matches `repo.description`. The payload reads it from the
    manifest, never from the API, so the web UI is the copy that has to follow.
