# Changelog

## [1.4.2](https://github.com/TimSchoenle/actions/compare/src-actions-release-install-built-actions-v1.4.1...src-actions-release-install-built-actions-v1.4.2) (2026-12-24)


### Dependencies

* **deps:** update dependency @typescript/native to v7.1.2 ([#2505](https://github.com/TimSchoenle/actions/issues/2505)) ([a4ce3d9](https://github.com/TimSchoenle/actions/commit/a4ce3d9289bd4c5061586856884429b5097efdec))

## [1.4.1](https://github.com/TimSchoenle/actions/compare/src-actions-release-install-built-actions-v1.4.0...src-actions-release-install-built-actions-v1.4.1) (2026-12-14)


### Dependencies

* **deps:** update dependency @types/node to v26.6.12 ([#2466](https://github.com/TimSchoenle/actions/issues/2466)) ([80b522b](https://github.com/TimSchoenle/actions/commit/80b522bef7c1246431dbb7f7ec52772ea738b6bb))

## [1.4.0](https://github.com/TimSchoenle/actions/compare/src-actions-release-install-built-actions-v1.3.1...src-actions-release-install-built-actions-v1.4.0) (2026-12-11)


### Features

* **terrace/release-contract:** verify, attach, sign and publish a release config contract ([#2450](https://github.com/TimSchoenle/actions/issues/2450)) ([81b05c2](https://github.com/TimSchoenle/actions/commit/81b05c2cde171446e6f67b78d02367f8e69dca3a))

## [1.3.1](https://github.com/TimSchoenle/actions/compare/src-actions-release-install-built-actions-v1.3.0...src-actions-release-install-built-actions-v1.3.1) (2026-12-09)


### Dependencies

* **deps:** update vitest monorepo to v5.1.2 ([#2375](https://github.com/TimSchoenle/actions/issues/2375)) ([71c54af](https://github.com/TimSchoenle/actions/commit/71c54af61f5c1f5e8f755d2a4db929ceee9f7cc6))

## [1.3.0](https://github.com/TimSchoenle/actions/compare/src-actions-release-install-built-actions-v1.2.2...src-actions-release-install-built-actions-v1.3.0) (2026-12-09)


### Features

* **common-rotate-app-token:** pick the token from whichever App has the most budget ([#2423](https://github.com/TimSchoenle/actions/issues/2423)) ([971fdb2](https://github.com/TimSchoenle/actions/commit/971fdb2b6cd93b0ec95db49dd46a420bca3630d1))

## [1.2.2](https://github.com/TimSchoenle/actions/compare/src-actions-release-install-built-actions-v1.2.1...src-actions-release-install-built-actions-v1.2.2) (2026-12-09)


### Dependencies

* **deps:** update dependency @types/node to v26.6.11 ([#2373](https://github.com/TimSchoenle/actions/issues/2373)) ([18eb53c](https://github.com/TimSchoenle/actions/commit/18eb53ce8e1e4032369a8ef71f8ef2574763b848))

## [1.2.1](https://github.com/TimSchoenle/actions/compare/src-actions-release-install-built-actions-v1.2.0...src-actions-release-install-built-actions-v1.2.1) (2026-12-05)


### Bug Fixes

* support SHA-256 repositories in fetch-head, create-pull-request and publish-build-commit ([#2402](https://github.com/TimSchoenle/actions/issues/2402)) ([0832f20](https://github.com/TimSchoenle/actions/commit/0832f202ac5db9dec7303832339fb735ed169601))

## [1.2.0](https://github.com/TimSchoenle/actions/compare/src-actions-release-install-built-actions-v1.1.4...src-actions-release-install-built-actions-v1.2.0) (2026-12-04)


### Features

* split the generated files commit so callers can check files before committing ([#2394](https://github.com/TimSchoenle/actions/issues/2394)) ([c9f14dc](https://github.com/TimSchoenle/actions/commit/c9f14dcd306a9e64c3aeca30d7cbefa43673fd33))


### Bug Fixes

* **action-graph:** discover workspace packages from the root workspaces globs ([#2395](https://github.com/TimSchoenle/actions/issues/2395)) ([39b5369](https://github.com/TimSchoenle/actions/commit/39b5369adb761fc9f512d2cdee7e3605dfaae4ce))

## [1.1.4](https://github.com/TimSchoenle/actions/compare/src-actions-release-install-built-actions-v1.1.3...src-actions-release-install-built-actions-v1.1.4) (2026-11-29)


### Dependencies

* **deps:** update dependency @types/node to v26.6.7 ([#2365](https://github.com/TimSchoenle/actions/issues/2365)) ([8d81c66](https://github.com/TimSchoenle/actions/commit/8d81c6693645bbe3c5f30af2db543abac3d7040f))
* **deps:** update vitest monorepo to v5.1.1 ([#2351](https://github.com/TimSchoenle/actions/issues/2351)) ([68ba378](https://github.com/TimSchoenle/actions/commit/68ba3788d49ba495e68f65e1fed5bb3c7ee672b0))

## [1.1.3](https://github.com/TimSchoenle/actions/compare/src-actions-release-install-built-actions-v1.1.2...src-actions-release-install-built-actions-v1.1.3) (2026-11-18)


### Bug Fixes

* **deps:** narrow Octokit's bigint ids for the octokit major ([#2333](https://github.com/TimSchoenle/actions/issues/2333)) ([d7e7357](https://github.com/TimSchoenle/actions/commit/d7e73571086d85cbbf640a210e62ca4e52aecaa2))

## [1.1.2](https://github.com/TimSchoenle/actions/compare/src-actions-release-install-built-actions-v1.1.1...src-actions-release-install-built-actions-v1.1.2) (2026-11-13)


### Bug Fixes

* stop the auto-rebase listing from timing out, and retry transient GitHub 5xx on reads ([#2310](https://github.com/TimSchoenle/actions/issues/2310)) ([be1dbca](https://github.com/TimSchoenle/actions/commit/be1dbcab18907c8eafd4243402a258ed8383fbe2))
* **verify:** let Renovate move internal pins in the Verify sources ([#2293](https://github.com/TimSchoenle/actions/issues/2293)) ([f5456dc](https://github.com/TimSchoenle/actions/commit/f5456dcde1d750d41f64eb3642c2a77518eac70e))

## [1.1.1](https://github.com/TimSchoenle/actions/compare/src-actions-release-install-built-actions-v1.1.0...src-actions-release-install-built-actions-v1.1.1) (2026-11-12)


### Bug Fixes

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

## [1.1.0](https://github.com/TimSchoenle/actions/compare/actions-release-install-built-actions-v1.0.0...actions-release-install-built-actions-v1.1.0) (2026-11-10)


### Features

* add the resolve-actions, build-actions and install-built-actions release actions ([#2064](https://github.com/TimSchoenle/actions/issues/2064)) ([a8df20c](https://github.com/TimSchoenle/actions/commit/a8df20c42ba849a4d8ea263c2143c80540d1689a))
