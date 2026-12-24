# Changelog

## [2.1.7](https://github.com/TimSchoenle/actions/compare/src-actions-common-create-patch-v2.1.6...src-actions-common-create-patch-v2.1.7) (2026-12-24)


### Dependencies

* **deps:** update dependency @typescript/native to v7.1.2 ([#2505](https://github.com/TimSchoenle/actions/issues/2505)) ([a4ce3d9](https://github.com/TimSchoenle/actions/commit/a4ce3d9289bd4c5061586856884429b5097efdec))

## [2.1.6](https://github.com/TimSchoenle/actions/compare/src-actions-common-create-patch-v2.1.5...src-actions-common-create-patch-v2.1.6) (2026-12-14)


### Dependencies

* **deps:** update dependency @types/node to v26.6.12 ([#2466](https://github.com/TimSchoenle/actions/issues/2466)) ([80b522b](https://github.com/TimSchoenle/actions/commit/80b522bef7c1246431dbb7f7ec52772ea738b6bb))

## [2.1.5](https://github.com/TimSchoenle/actions/compare/src-actions-common-create-patch-v2.1.4...src-actions-common-create-patch-v2.1.5) (2026-12-09)


### Dependencies

* **deps:** update vitest monorepo to v5.1.2 ([#2375](https://github.com/TimSchoenle/actions/issues/2375)) ([71c54af](https://github.com/TimSchoenle/actions/commit/71c54af61f5c1f5e8f755d2a4db929ceee9f7cc6))

## [2.1.4](https://github.com/TimSchoenle/actions/compare/src-actions-common-create-patch-v2.1.3...src-actions-common-create-patch-v2.1.4) (2026-12-09)


### Dependencies

* **deps:** update dependency @types/node to v26.6.11 ([#2373](https://github.com/TimSchoenle/actions/issues/2373)) ([18eb53c](https://github.com/TimSchoenle/actions/commit/18eb53ce8e1e4032369a8ef71f8ef2574763b848))

## [2.1.3](https://github.com/TimSchoenle/actions/compare/src-actions-common-create-patch-v2.1.2...src-actions-common-create-patch-v2.1.3) (2026-11-29)


### Dependencies

* **deps:** update dependency @types/node to v26.6.7 ([#2365](https://github.com/TimSchoenle/actions/issues/2365)) ([8d81c66](https://github.com/TimSchoenle/actions/commit/8d81c6693645bbe3c5f30af2db543abac3d7040f))
* **deps:** update vitest monorepo to v5.1.1 ([#2351](https://github.com/TimSchoenle/actions/issues/2351)) ([68ba378](https://github.com/TimSchoenle/actions/commit/68ba3788d49ba495e68f65e1fed5bb3c7ee672b0))

## [2.1.2](https://github.com/TimSchoenle/actions/compare/src-actions-common-create-patch-v2.1.1...src-actions-common-create-patch-v2.1.2) (2026-11-18)


### Bug Fixes

* **deps:** narrow Octokit's bigint ids for the octokit major ([#2333](https://github.com/TimSchoenle/actions/issues/2333)) ([d7e7357](https://github.com/TimSchoenle/actions/commit/d7e73571086d85cbbf640a210e62ca4e52aecaa2))

## [2.1.1](https://github.com/TimSchoenle/actions/compare/src-actions-common-create-patch-v2.1.0...src-actions-common-create-patch-v2.1.1) (2026-11-13)


### Bug Fixes

* stop the auto-rebase listing from timing out, and retry transient GitHub 5xx on reads ([#2310](https://github.com/TimSchoenle/actions/issues/2310)) ([be1dbca](https://github.com/TimSchoenle/actions/commit/be1dbcab18907c8eafd4243402a258ed8383fbe2))

## [2.1.0](https://github.com/TimSchoenle/actions/compare/src-actions-common-create-patch-v2.0.3...src-actions-common-create-patch-v2.1.0) (2026-11-12)


### Features

* **create-patch:** upload an empty patch for a commit without a checkout ([#2281](https://github.com/TimSchoenle/actions/issues/2281)) ([a5c4ecf](https://github.com/TimSchoenle/actions/commit/a5c4ecfafedcc12c2320bc2d93f1bbf96d0da6ba))

## [2.0.3](https://github.com/TimSchoenle/actions/compare/src-actions-common-create-patch-v2.0.2...src-actions-common-create-patch-v2.0.3) (2026-11-12)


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

## [2.0.2](https://github.com/TimSchoenle/actions/compare/src-actions-common-create-patch-v2.0.1...src-actions-common-create-patch-v2.0.2) (2026-11-11)


### Bug Fixes

* **create-patch:** ignore .gitattributes when writing the patch ([#2099](https://github.com/TimSchoenle/actions/issues/2099)) ([45f1572](https://github.com/TimSchoenle/actions/commit/45f1572fb25addae9043cc97b9d9fa86b64c2a0c))

## [2.0.1](https://github.com/TimSchoenle/actions/compare/actions-common-create-patch-v2.0.0...actions-common-create-patch-v2.0.1) (2026-11-10)


### Code Refactoring

* **common:** move the common actions off the toolkit's HTTP stack ([#2058](https://github.com/TimSchoenle/actions/issues/2058)) ([812d078](https://github.com/TimSchoenle/actions/commit/812d07807a9c34351af3e31e39248b85b8eeb282))
* move the remaining actions off the toolkit's HTTP stack ([#2059](https://github.com/TimSchoenle/actions/issues/2059)) ([55e9a9a](https://github.com/TimSchoenle/actions/commit/55e9a9a8ef8a7ee13fb4080c2c3b584d1bb94fea))
* **ts-util:** add a dependency-free actions runtime and a proxy-aware HTTP client ([#2057](https://github.com/TimSchoenle/actions/issues/2057)) ([23115ff](https://github.com/TimSchoenle/actions/commit/23115ff1123f61b51591663a15a3bae3ac79d4cb))

## [2.0.0](https://github.com/TimSchoenle/actions/compare/actions-common-create-patch-v1.1.2...actions-common-create-patch-v2.0.0) (2026-11-09)


### ⚠ BREAKING CHANGES

* **trigger-coderabbit-review:** trigger from workflow_run and skip duplicate requests ([#2054](https://github.com/TimSchoenle/actions/issues/2054))

### Features

* **trigger-coderabbit-review:** trigger from workflow_run and skip duplicate requests ([#2054](https://github.com/TimSchoenle/actions/issues/2054)) ([e665b38](https://github.com/TimSchoenle/actions/commit/e665b387ceeeac72c08b9cbba172cd20598fefc2))


### Dependencies

* **deps:** update typescript-eslint monorepo to v8.72.1 ([#2021](https://github.com/TimSchoenle/actions/issues/2021)) ([ad426da](https://github.com/TimSchoenle/actions/commit/ad426da610d733784d0b1b40a4f616ccc804cf08))

## [1.1.2](https://github.com/TimSchoenle/actions/compare/actions-common-create-patch-v1.1.1...actions-common-create-patch-v1.1.2) (2026-11-09)


### Dependencies

* **deps:** update vitest monorepo to v5.1.0 ([#2022](https://github.com/TimSchoenle/actions/issues/2022)) ([398bfe5](https://github.com/TimSchoenle/actions/commit/398bfe5214f00683881663c77507141906b14cd2))

## [1.1.1](https://github.com/TimSchoenle/actions/compare/actions-common-create-patch-v1.1.0...actions-common-create-patch-v1.1.1) (2026-11-01)


### Dependencies

* **deps:** update dependency @types/node to v26.6.6 ([#1965](https://github.com/TimSchoenle/actions/issues/1965)) ([91142e4](https://github.com/TimSchoenle/actions/commit/91142e46ab7ae90184a53f659a536462361d21d3))

## [1.1.0](https://github.com/TimSchoenle/actions/compare/actions-common-create-patch-v1.0.0...actions-common-create-patch-v1.1.0) (2026-10-26)


### Features

* **common-commit-patch:** add create-patch and commit-patch so no job runs repository code beside a write token ([#1941](https://github.com/TimSchoenle/actions/issues/1941)) ([9ddd3ee](https://github.com/TimSchoenle/actions/commit/9ddd3eee018f08a3e7b10541708e3cb64c0b7efe))
