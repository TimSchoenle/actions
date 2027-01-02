# Changelog

## [2.0.16](https://github.com/TimSchoenle/actions/compare/src-actions-security-zizmor-v2.0.15...src-actions-security-zizmor-v2.0.16) (2027-01-02)


### Dependencies

* **deps:** update ghcr.io/zizmorcore/zizmor docker tag to v1.34.0 ([#2536](https://github.com/TimSchoenle/actions/issues/2536)) ([65887cd](https://github.com/TimSchoenle/actions/commit/65887cd626a15ee378945f253d35ab1e9e20cc59))

## [2.0.15](https://github.com/TimSchoenle/actions/compare/src-actions-security-zizmor-v2.0.14...src-actions-security-zizmor-v2.0.15) (2026-12-24)


### Dependencies

* **deps:** update dependency @typescript/native to v7.1.2 ([#2505](https://github.com/TimSchoenle/actions/issues/2505)) ([a4ce3d9](https://github.com/TimSchoenle/actions/commit/a4ce3d9289bd4c5061586856884429b5097efdec))

## [2.0.14](https://github.com/TimSchoenle/actions/compare/src-actions-security-zizmor-v2.0.13...src-actions-security-zizmor-v2.0.14) (2026-12-19)


### Dependencies

* **deps:** update github/codeql-action action to v4.39.7 ([#2474](https://github.com/TimSchoenle/actions/issues/2474)) ([808c979](https://github.com/TimSchoenle/actions/commit/808c97923592770a98cf3a3dbafa083651cd4657))

## [2.0.13](https://github.com/TimSchoenle/actions/compare/src-actions-security-zizmor-v2.0.12...src-actions-security-zizmor-v2.0.13) (2026-12-14)


### Dependencies

* **deps:** update all non-major action updates ([#2465](https://github.com/TimSchoenle/actions/issues/2465)) ([bde68bb](https://github.com/TimSchoenle/actions/commit/bde68bb61f80740529d2b0c236582623692dd99b))
* **deps:** update dependency @types/node to v26.6.12 ([#2466](https://github.com/TimSchoenle/actions/issues/2466)) ([80b522b](https://github.com/TimSchoenle/actions/commit/80b522bef7c1246431dbb7f7ec52772ea738b6bb))

## [2.0.12](https://github.com/TimSchoenle/actions/compare/src-actions-security-zizmor-v2.0.11...src-actions-security-zizmor-v2.0.12) (2026-12-09)


### Dependencies

* **deps:** update vitest monorepo to v5.1.2 ([#2375](https://github.com/TimSchoenle/actions/issues/2375)) ([71c54af](https://github.com/TimSchoenle/actions/commit/71c54af61f5c1f5e8f755d2a4db929ceee9f7cc6))

## [2.0.11](https://github.com/TimSchoenle/actions/compare/src-actions-security-zizmor-v2.0.10...src-actions-security-zizmor-v2.0.11) (2026-12-09)


### Dependencies

* **deps:** update dependency @types/node to v26.6.11 ([#2373](https://github.com/TimSchoenle/actions/issues/2373)) ([18eb53c](https://github.com/TimSchoenle/actions/commit/18eb53ce8e1e4032369a8ef71f8ef2574763b848))

## [2.0.10](https://github.com/TimSchoenle/actions/compare/src-actions-security-zizmor-v2.0.9...src-actions-security-zizmor-v2.0.10) (2026-11-29)


### Dependencies

* **deps:** update all non-major action updates ([#2361](https://github.com/TimSchoenle/actions/issues/2361)) ([9be2921](https://github.com/TimSchoenle/actions/commit/9be29219004405f38f8ee1574d114f29d308b635))
* **deps:** update dependency @types/node to v26.6.7 ([#2365](https://github.com/TimSchoenle/actions/issues/2365)) ([8d81c66](https://github.com/TimSchoenle/actions/commit/8d81c6693645bbe3c5f30af2db543abac3d7040f))
* **deps:** update github/codeql-action action to v4.39.5 ([#2369](https://github.com/TimSchoenle/actions/issues/2369)) ([b3fe39f](https://github.com/TimSchoenle/actions/commit/b3fe39f36a66a0032efd1599f7a70f76afe16a1c))
* **deps:** update vitest monorepo to v5.1.1 ([#2351](https://github.com/TimSchoenle/actions/issues/2351)) ([68ba378](https://github.com/TimSchoenle/actions/commit/68ba3788d49ba495e68f65e1fed5bb3c7ee672b0))

## [2.0.9](https://github.com/TimSchoenle/actions/compare/src-actions-security-zizmor-v2.0.8...src-actions-security-zizmor-v2.0.9) (2026-11-23)


### Dependencies

* **deps:** update ghcr.io/zizmorcore/zizmor docker tag to v1.33.1 ([#2356](https://github.com/TimSchoenle/actions/issues/2356)) ([928b136](https://github.com/TimSchoenle/actions/commit/928b136ed20ef10add5d56270d8b9d839b245c69))

## [2.0.8](https://github.com/TimSchoenle/actions/compare/src-actions-security-zizmor-v2.0.7...src-actions-security-zizmor-v2.0.8) (2026-11-18)


### Bug Fixes

* **deps:** narrow Octokit's bigint ids for the octokit major ([#2333](https://github.com/TimSchoenle/actions/issues/2333)) ([d7e7357](https://github.com/TimSchoenle/actions/commit/d7e73571086d85cbbf640a210e62ca4e52aecaa2))

## [2.0.7](https://github.com/TimSchoenle/actions/compare/src-actions-security-zizmor-v2.0.6...src-actions-security-zizmor-v2.0.7) (2026-11-13)


### Bug Fixes

* stop the auto-rebase listing from timing out, and retry transient GitHub 5xx on reads ([#2310](https://github.com/TimSchoenle/actions/issues/2310)) ([be1dbca](https://github.com/TimSchoenle/actions/commit/be1dbcab18907c8eafd4243402a258ed8383fbe2))

## [2.0.6](https://github.com/TimSchoenle/actions/compare/src-actions-security-zizmor-v2.0.5...src-actions-security-zizmor-v2.0.6) (2026-11-12)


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

## [2.0.5](https://github.com/TimSchoenle/actions/compare/actions-security-zizmor-v2.0.4...actions-security-zizmor-v2.0.5) (2026-11-10)


### Code Refactoring

* **common:** move the common actions off the toolkit's HTTP stack ([#2058](https://github.com/TimSchoenle/actions/issues/2058)) ([812d078](https://github.com/TimSchoenle/actions/commit/812d07807a9c34351af3e31e39248b85b8eeb282))
* move the remaining actions off the toolkit's HTTP stack ([#2059](https://github.com/TimSchoenle/actions/issues/2059)) ([55e9a9a](https://github.com/TimSchoenle/actions/commit/55e9a9a8ef8a7ee13fb4080c2c3b584d1bb94fea))
* **ts-util:** add a dependency-free actions runtime and a proxy-aware HTTP client ([#2057](https://github.com/TimSchoenle/actions/issues/2057)) ([23115ff](https://github.com/TimSchoenle/actions/commit/23115ff1123f61b51591663a15a3bae3ac79d4cb))

## [2.0.4](https://github.com/TimSchoenle/actions/compare/actions-security-zizmor-v2.0.3...actions-security-zizmor-v2.0.4) (2026-11-09)


### Dependencies

* **deps:** update typescript-eslint monorepo to v8.72.1 ([#2021](https://github.com/TimSchoenle/actions/issues/2021)) ([ad426da](https://github.com/TimSchoenle/actions/commit/ad426da610d733784d0b1b40a4f616ccc804cf08))

## [2.0.3](https://github.com/TimSchoenle/actions/compare/actions-security-zizmor-v2.0.2...actions-security-zizmor-v2.0.3) (2026-11-09)


### Dependencies

* **deps:** update vitest monorepo to v5.1.0 ([#2022](https://github.com/TimSchoenle/actions/issues/2022)) ([398bfe5](https://github.com/TimSchoenle/actions/commit/398bfe5214f00683881663c77507141906b14cd2))

## [2.0.2](https://github.com/TimSchoenle/actions/compare/actions-security-zizmor-v2.0.1...actions-security-zizmor-v2.0.2) (2026-11-09)


### Dependencies

* **deps:** update all non-major action updates ([#1998](https://github.com/TimSchoenle/actions/issues/1998)) ([8002d47](https://github.com/TimSchoenle/actions/commit/8002d47b3051123182f5f290eb14ae4acf7cb876))
* **deps:** update ghcr.io/zizmorcore/zizmor docker tag to v1.32.0 ([#2005](https://github.com/TimSchoenle/actions/issues/2005)) ([c879754](https://github.com/TimSchoenle/actions/commit/c879754a274623aeb784c7c62e5eeebb42bfa5e0))

## [2.0.1](https://github.com/TimSchoenle/actions/compare/actions-security-zizmor-v2.0.0...actions-security-zizmor-v2.0.1) (2026-11-01)


### Dependencies

* **deps:** update dependency @types/node to v26.6.6 ([#1965](https://github.com/TimSchoenle/actions/issues/1965)) ([91142e4](https://github.com/TimSchoenle/actions/commit/91142e46ab7ae90184a53f659a536462361d21d3))

## [2.0.0](https://github.com/TimSchoenle/actions/compare/actions-security-zizmor-v1.1.3...actions-security-zizmor-v2.0.0) (2026-10-26)


### ⚠ BREAKING CHANGES

* **Actions/Auto-Approve-PR:** verify committer and signer, bind approval to the verified head ([#1935](https://github.com/TimSchoenle/actions/issues/1935))

### Bug Fixes

* **Actions/Auto-Approve-PR:** verify committer and signer, bind approval to the verified head ([#1935](https://github.com/TimSchoenle/actions/issues/1935)) ([124355a](https://github.com/TimSchoenle/actions/commit/124355a793ac1403e3a0aced050cab95d1278516))


### Dependencies

* **deps:** update all non-major action updates ([#1932](https://github.com/TimSchoenle/actions/issues/1932)) ([fa348bd](https://github.com/TimSchoenle/actions/commit/fa348bd12be1b57792078a445f050cfc721c69c1))

## [1.1.3](https://github.com/TimSchoenle/actions/compare/actions-security-zizmor-v1.1.2...actions-security-zizmor-v1.1.3) (2026-10-19)


### Dependencies

* **deps:** update github/codeql-action action to v4.39.0 ([#1896](https://github.com/TimSchoenle/actions/issues/1896)) ([bb97ac4](https://github.com/TimSchoenle/actions/commit/bb97ac4a238d26229383fa05b399527007c80c03))
* **deps:** update vitest monorepo to v5.0.5 ([#1893](https://github.com/TimSchoenle/actions/issues/1893)) ([4203cad](https://github.com/TimSchoenle/actions/commit/4203cadcad81743fffb9b5577b792d4f7cc6755f))

## [1.1.2](https://github.com/TimSchoenle/actions/compare/actions-security-zizmor-v1.1.1...actions-security-zizmor-v1.1.2) (2026-10-17)


### Dependencies

* **deps:** update ghcr.io/zizmorcore/zizmor docker tag to v1.31.1 ([#1869](https://github.com/TimSchoenle/actions/issues/1869)) ([648ea57](https://github.com/TimSchoenle/actions/commit/648ea57110a0e9ed596ca77fa5503180653cc9e9))
* **deps:** update vitest monorepo to v5.0.4 ([#1875](https://github.com/TimSchoenle/actions/issues/1875)) ([f1fd087](https://github.com/TimSchoenle/actions/commit/f1fd087ba71526256ab6d2f29e92d61c751675c8))

## [1.1.1](https://github.com/TimSchoenle/actions/compare/actions-security-zizmor-v1.1.0...actions-security-zizmor-v1.1.1) (2026-10-15)


### Dependencies

* **deps:** update dependency @types/node to v26.6.5 ([#1853](https://github.com/TimSchoenle/actions/issues/1853)) ([57df86d](https://github.com/TimSchoenle/actions/commit/57df86d54887c72d94867f77d17f45cdb2a6f016))
* **deps:** update dependency bun to v1.4.3 ([#1858](https://github.com/TimSchoenle/actions/issues/1858)) ([be4a7c7](https://github.com/TimSchoenle/actions/commit/be4a7c7cf344bc87659a6dd7dfdbd17b0768d2e5))
* **deps:** update ghcr.io/zizmorcore/zizmor docker tag to v1.31.0 ([#1859](https://github.com/TimSchoenle/actions/issues/1859)) ([978c61a](https://github.com/TimSchoenle/actions/commit/978c61aa574b0c8751cfec8847e44f605e5f526c))

## [1.1.0](https://github.com/TimSchoenle/actions/compare/actions-security-zizmor-v1.0.0...actions-security-zizmor-v1.1.0) (2026-10-12)


### Features

* **Actions/Security-Zizmor:** add zizmor action with strict collection and a findings gate ([#1848](https://github.com/TimSchoenle/actions/issues/1848)) ([98b8902](https://github.com/TimSchoenle/actions/commit/98b8902f9e8fd850f8aa1e9c34fcb43d7ef38d45))
