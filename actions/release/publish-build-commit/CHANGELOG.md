# Changelog

## [2.0.9](https://github.com/TimSchoenle/actions/compare/src-actions-release-publish-build-commit-v2.0.8...src-actions-release-publish-build-commit-v2.0.9) (2026-12-24)


### Dependencies

* **deps:** update dependency @typescript/native to v7.1.2 ([#2505](https://github.com/TimSchoenle/actions/issues/2505)) ([a4ce3d9](https://github.com/TimSchoenle/actions/commit/a4ce3d9289bd4c5061586856884429b5097efdec))

## [2.0.8](https://github.com/TimSchoenle/actions/compare/src-actions-release-publish-build-commit-v2.0.7...src-actions-release-publish-build-commit-v2.0.8) (2026-12-14)


### Dependencies

* **deps:** update dependency @types/node to v26.6.12 ([#2466](https://github.com/TimSchoenle/actions/issues/2466)) ([80b522b](https://github.com/TimSchoenle/actions/commit/80b522bef7c1246431dbb7f7ec52772ea738b6bb))

## [2.0.7](https://github.com/TimSchoenle/actions/compare/src-actions-release-publish-build-commit-v2.0.6...src-actions-release-publish-build-commit-v2.0.7) (2026-12-09)


### Dependencies

* **deps:** update vitest monorepo to v5.1.2 ([#2375](https://github.com/TimSchoenle/actions/issues/2375)) ([71c54af](https://github.com/TimSchoenle/actions/commit/71c54af61f5c1f5e8f755d2a4db929ceee9f7cc6))

## [2.0.6](https://github.com/TimSchoenle/actions/compare/src-actions-release-publish-build-commit-v2.0.5...src-actions-release-publish-build-commit-v2.0.6) (2026-12-09)


### Dependencies

* **deps:** update dependency @types/node to v26.6.11 ([#2373](https://github.com/TimSchoenle/actions/issues/2373)) ([18eb53c](https://github.com/TimSchoenle/actions/commit/18eb53ce8e1e4032369a8ef71f8ef2574763b848))

## [2.0.5](https://github.com/TimSchoenle/actions/compare/src-actions-release-publish-build-commit-v2.0.4...src-actions-release-publish-build-commit-v2.0.5) (2026-12-05)


### Bug Fixes

* support SHA-256 repositories in fetch-head, create-pull-request and publish-build-commit ([#2402](https://github.com/TimSchoenle/actions/issues/2402)) ([0832f20](https://github.com/TimSchoenle/actions/commit/0832f202ac5db9dec7303832339fb735ed169601))

## [2.0.4](https://github.com/TimSchoenle/actions/compare/src-actions-release-publish-build-commit-v2.0.3...src-actions-release-publish-build-commit-v2.0.4) (2026-12-04)


### Bug Fixes

* **action-graph:** discover workspace packages from the root workspaces globs ([#2395](https://github.com/TimSchoenle/actions/issues/2395)) ([39b5369](https://github.com/TimSchoenle/actions/commit/39b5369adb761fc9f512d2cdee7e3605dfaae4ce))

## [2.0.3](https://github.com/TimSchoenle/actions/compare/src-actions-release-publish-build-commit-v2.0.2...src-actions-release-publish-build-commit-v2.0.3) (2026-11-29)


### Dependencies

* **deps:** update dependency @types/node to v26.6.7 ([#2365](https://github.com/TimSchoenle/actions/issues/2365)) ([8d81c66](https://github.com/TimSchoenle/actions/commit/8d81c6693645bbe3c5f30af2db543abac3d7040f))
* **deps:** update vitest monorepo to v5.1.1 ([#2351](https://github.com/TimSchoenle/actions/issues/2351)) ([68ba378](https://github.com/TimSchoenle/actions/commit/68ba3788d49ba495e68f65e1fed5bb3c7ee672b0))

## [2.0.2](https://github.com/TimSchoenle/actions/compare/src-actions-release-publish-build-commit-v2.0.1...src-actions-release-publish-build-commit-v2.0.2) (2026-11-18)


### Bug Fixes

* **deps:** narrow Octokit's bigint ids for the octokit major ([#2333](https://github.com/TimSchoenle/actions/issues/2333)) ([d7e7357](https://github.com/TimSchoenle/actions/commit/d7e73571086d85cbbf640a210e62ca4e52aecaa2))

## [2.0.1](https://github.com/TimSchoenle/actions/compare/src-actions-release-publish-build-commit-v2.0.0...src-actions-release-publish-build-commit-v2.0.1) (2026-11-13)


### Bug Fixes

* stop the auto-rebase listing from timing out, and retry transient GitHub 5xx on reads ([#2310](https://github.com/TimSchoenle/actions/issues/2310)) ([be1dbca](https://github.com/TimSchoenle/actions/commit/be1dbcab18907c8eafd4243402a258ed8383fbe2))

## [2.0.0](https://github.com/TimSchoenle/actions/compare/src-actions-release-publish-build-commit-v1.1.0...src-actions-release-publish-build-commit-v2.0.0) (2026-11-12)


### ⚠ BREAKING CHANGES

* **release-publish-build-commit:** refuse a bundle directly under actions/dist by default ([#2232](https://github.com/TimSchoenle/actions/issues/2232))

### Bug Fixes

* **publish-build-commit:** scale API requests with the release, not the history ([#2237](https://github.com/TimSchoenle/actions/issues/2237)) ([b845ad3](https://github.com/TimSchoenle/actions/commit/b845ad3b0a726a6e4eee5a9cf1ce7fbbe1081e51))
* **release-publish-build-commit:** refuse a bundle directly under actions/dist by default ([#2232](https://github.com/TimSchoenle/actions/issues/2232)) ([4f29b72](https://github.com/TimSchoenle/actions/commit/4f29b729b102f3d5710cfa4fbb20e417738d0937))
* **ts-util:** break the legacy ##[ prefix and escape bidi controls in quoteForLog ([#2260](https://github.com/TimSchoenle/actions/issues/2260)) ([b7f7085](https://github.com/TimSchoenle/actions/commit/b7f708587db2f119233f297139f7a651ed3b5be7))
* **ts-util:** infer a number only when it writes back as the same text ([#2255](https://github.com/TimSchoenle/actions/issues/2255)) ([1c28fcc](https://github.com/TimSchoenle/actions/commit/1c28fcca8a42d0cb4bd11f45b85a5feb78cfa273))
* **ts-util:** read a ] that opens a bracket expression as a literal ([#2252](https://github.com/TimSchoenle/actions/issues/2252)) ([b9cb578](https://github.com/TimSchoenle/actions/commit/b9cb5788344156dcaa6b102f53d576380ed0e1a5))
* **ts-util:** read a pull request's head repository and each commit's date ([#2242](https://github.com/TimSchoenle/actions/issues/2242)) ([81ab139](https://github.com/TimSchoenle/actions/commit/81ab139e33c78c8f27a5b60d522ab491caec768c))
* **ts-util:** refuse a workspace path that reaches a .git directory ([#2253](https://github.com/TimSchoenle/actions/issues/2253)) ([1b368bd](https://github.com/TimSchoenle/actions/commit/1b368bda3a76a8dc1c9a0d997a621607fb0a2850))
* **ts-util:** retry a missing branch head only for a branch just created ([#2259](https://github.com/TimSchoenle/actions/issues/2259)) ([ed83c5b](https://github.com/TimSchoenle/actions/commit/ed83c5bb9e4638bcb6fb224bb63585f8f07b0d7b))
* **ts-util:** stop reporting a permission 403 as a rate limit ([#2257](https://github.com/TimSchoenle/actions/issues/2257)) ([cec33de](https://github.com/TimSchoenle/actions/commit/cec33deca70a406f81806bcaffff5328d45cfc77))
* **ts-util:** verify a spliced YAML edit and fall back when it would change the file's meaning ([#2246](https://github.com/TimSchoenle/actions/issues/2246)) ([5795688](https://github.com/TimSchoenle/actions/commit/5795688af68ab83067c9c9d554cecd509a0ab930))
* **ts-util:** wait at least a minute when GitHub names no rate-limit wait ([#2258](https://github.com/TimSchoenle/actions/issues/2258)) ([48d2aed](https://github.com/TimSchoenle/actions/commit/48d2aed276678f9b512752adcdd62ef7b247d039))


### Code Refactoring

* **action-graph:** count the root tsconfig.json as a build input ([#2262](https://github.com/TimSchoenle/actions/issues/2262)) ([f8936a1](https://github.com/TimSchoenle/actions/commit/f8936a1bea59d13bb4028a33a9cd690e7d1000a8))

## [1.1.0](https://github.com/TimSchoenle/actions/compare/actions-release-publish-build-commit-v1.0.0...actions-release-publish-build-commit-v1.1.0) (2026-11-10)


### Features

* add the plan-release-please and publish-build-commit release actions ([#2065](https://github.com/TimSchoenle/actions/issues/2065)) ([e10ffab](https://github.com/TimSchoenle/actions/commit/e10ffab50c48a69190369a1d41f01f51431e3925))
