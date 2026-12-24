# Changelog

## [1.2.5](https://github.com/TimSchoenle/actions/compare/src-actions-common-find-patch-v1.2.4...src-actions-common-find-patch-v1.2.5) (2026-12-24)


### Dependencies

* **deps:** update dependency @typescript/native to v7.1.2 ([#2505](https://github.com/TimSchoenle/actions/issues/2505)) ([a4ce3d9](https://github.com/TimSchoenle/actions/commit/a4ce3d9289bd4c5061586856884429b5097efdec))

## [1.2.4](https://github.com/TimSchoenle/actions/compare/src-actions-common-find-patch-v1.2.3...src-actions-common-find-patch-v1.2.4) (2026-12-14)


### Dependencies

* **deps:** update dependency @types/node to v26.6.12 ([#2466](https://github.com/TimSchoenle/actions/issues/2466)) ([80b522b](https://github.com/TimSchoenle/actions/commit/80b522bef7c1246431dbb7f7ec52772ea738b6bb))

## [1.2.3](https://github.com/TimSchoenle/actions/compare/src-actions-common-find-patch-v1.2.2...src-actions-common-find-patch-v1.2.3) (2026-12-09)


### Bug Fixes

* **commit-patch:** retry artifact downloads the service does not list yet ([#2438](https://github.com/TimSchoenle/actions/issues/2438)) ([63e5f60](https://github.com/TimSchoenle/actions/commit/63e5f60bdbd88176bf835891eb9299ed1c49f64f))

## [1.2.2](https://github.com/TimSchoenle/actions/compare/src-actions-common-find-patch-v1.2.1...src-actions-common-find-patch-v1.2.2) (2026-12-09)


### Dependencies

* **deps:** update vitest monorepo to v5.1.2 ([#2375](https://github.com/TimSchoenle/actions/issues/2375)) ([71c54af](https://github.com/TimSchoenle/actions/commit/71c54af61f5c1f5e8f755d2a4db929ceee9f7cc6))

## [1.2.1](https://github.com/TimSchoenle/actions/compare/src-actions-common-find-patch-v1.2.0...src-actions-common-find-patch-v1.2.1) (2026-12-09)


### Dependencies

* **deps:** update dependency @types/node to v26.6.11 ([#2373](https://github.com/TimSchoenle/actions/issues/2373)) ([18eb53c](https://github.com/TimSchoenle/actions/commit/18eb53ce8e1e4032369a8ef71f8ef2574763b848))

## [1.2.0](https://github.com/TimSchoenle/actions/compare/src-actions-common-find-patch-v1.1.7...src-actions-common-find-patch-v1.2.0) (2026-12-04)


### Features

* split the generated files commit so callers can check files before committing ([#2394](https://github.com/TimSchoenle/actions/issues/2394)) ([c9f14dc](https://github.com/TimSchoenle/actions/commit/c9f14dcd306a9e64c3aeca30d7cbefa43673fd33))

## [1.1.7](https://github.com/TimSchoenle/actions/compare/src-actions-common-find-patch-v1.1.6...src-actions-common-find-patch-v1.1.7) (2026-11-29)


### Dependencies

* **deps:** update dependency @types/node to v26.6.7 ([#2365](https://github.com/TimSchoenle/actions/issues/2365)) ([8d81c66](https://github.com/TimSchoenle/actions/commit/8d81c6693645bbe3c5f30af2db543abac3d7040f))
* **deps:** update vitest monorepo to v5.1.1 ([#2351](https://github.com/TimSchoenle/actions/issues/2351)) ([68ba378](https://github.com/TimSchoenle/actions/commit/68ba3788d49ba495e68f65e1fed5bb3c7ee672b0))

## [1.1.6](https://github.com/TimSchoenle/actions/compare/src-actions-common-find-patch-v1.1.5...src-actions-common-find-patch-v1.1.6) (2026-11-18)


### Bug Fixes

* **deps:** narrow Octokit's bigint ids for the octokit major ([#2333](https://github.com/TimSchoenle/actions/issues/2333)) ([d7e7357](https://github.com/TimSchoenle/actions/commit/d7e73571086d85cbbf640a210e62ca4e52aecaa2))

## [1.1.5](https://github.com/TimSchoenle/actions/compare/src-actions-common-find-patch-v1.1.4...src-actions-common-find-patch-v1.1.5) (2026-11-13)


### Bug Fixes

* stop the auto-rebase listing from timing out, and retry transient GitHub 5xx on reads ([#2310](https://github.com/TimSchoenle/actions/issues/2310)) ([be1dbca](https://github.com/TimSchoenle/actions/commit/be1dbcab18907c8eafd4243402a258ed8383fbe2))

## [1.1.4](https://github.com/TimSchoenle/actions/compare/src-actions-common-find-patch-v1.1.3...src-actions-common-find-patch-v1.1.4) (2026-11-12)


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

## [1.1.3](https://github.com/TimSchoenle/actions/compare/actions-common-find-patch-v1.1.2...actions-common-find-patch-v1.1.3) (2026-11-10)


### Bug Fixes

* **find-patch:** wait for this run's just-uploaded artifact to be listed ([#2061](https://github.com/TimSchoenle/actions/issues/2061)) ([88afd5a](https://github.com/TimSchoenle/actions/commit/88afd5a8fdd5a12c81a6679ef52d648c0317c2b5))


### Code Refactoring

* **common:** move the common actions off the toolkit's HTTP stack ([#2058](https://github.com/TimSchoenle/actions/issues/2058)) ([812d078](https://github.com/TimSchoenle/actions/commit/812d07807a9c34351af3e31e39248b85b8eeb282))
* move the remaining actions off the toolkit's HTTP stack ([#2059](https://github.com/TimSchoenle/actions/issues/2059)) ([55e9a9a](https://github.com/TimSchoenle/actions/commit/55e9a9a8ef8a7ee13fb4080c2c3b584d1bb94fea))
* **ts-util:** add a dependency-free actions runtime and a proxy-aware HTTP client ([#2057](https://github.com/TimSchoenle/actions/issues/2057)) ([23115ff](https://github.com/TimSchoenle/actions/commit/23115ff1123f61b51591663a15a3bae3ac79d4cb))

## [1.1.2](https://github.com/TimSchoenle/actions/compare/actions-common-find-patch-v1.1.1...actions-common-find-patch-v1.1.2) (2026-11-09)


### Dependencies

* **deps:** update typescript-eslint monorepo to v8.72.1 ([#2021](https://github.com/TimSchoenle/actions/issues/2021)) ([ad426da](https://github.com/TimSchoenle/actions/commit/ad426da610d733784d0b1b40a4f616ccc804cf08))

## [1.1.1](https://github.com/TimSchoenle/actions/compare/actions-common-find-patch-v1.1.0...actions-common-find-patch-v1.1.1) (2026-11-09)


### Dependencies

* **deps:** update vitest monorepo to v5.1.0 ([#2022](https://github.com/TimSchoenle/actions/issues/2022)) ([398bfe5](https://github.com/TimSchoenle/actions/commit/398bfe5214f00683881663c77507141906b14cd2))

## [1.1.0](https://github.com/TimSchoenle/actions/compare/actions-common-find-patch-v1.0.0...actions-common-find-patch-v1.1.0) (2026-11-08)


### Features

* **common-find-patch:** add an action that finds a run's create-patch artifact without secrets ([#1990](https://github.com/TimSchoenle/actions/issues/1990)) ([e798e87](https://github.com/TimSchoenle/actions/commit/e798e87578c4f3481d3af1bc3ee9199e5072cc31))
