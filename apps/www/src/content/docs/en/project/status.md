---
title: 'Status'
description: 'The current scope, expectations, and stage of Proto UI'
---

# Current Status

Proto UI remains in its **v0** stage, while the **0.3** release candidate is available. [Proto UI 0.3.0-rc.1](https://github.com/Proto-UI/Proto-UI/releases/tag/v0.3.0-rc.1) is the current ecosystem release candidate under npm `next`; when following this path, all public `@proto.ui/*` dependencies in one application must stay aligned at exactly `0.3.0-rc.1`. Use the [Quick Start](/en/start-here/quick-start/) for the stable release or the [0.3.0-rc.1 trial](/en/start-here/try-release-candidate/) for the prerelease.

Stable npm availability and project maturity describe different boundaries. The `0.3.0-rc.1` package release is published on npm, while Proto UI is still a v0 protocol project: active, draft, deprecated, and removed spec entities remain the authority for individual semantic guarantees. Publishing a package in 0.3.0-rc.1 did not automatically promote every draft prototype or capability.

The reviewed release facts are preserved in the [0.2.0 release notes](https://github.com/Proto-UI/Proto-UI/blob/main/internal/releases/0.2.0/release-notes.md), the [tagged package BOM](https://github.com/Proto-UI/Proto-UI/blob/v0.2.0/internal/releases/0.2.0/package-bom.json), and the immutable assets attached to the GitHub Release.

Current development follows the [0.3 delivery plan](https://github.com/Proto-UI/Proto-UI/blob/main/internal/governance/release-0.3-plan.md), which owns the committed scope, target dates and acceptance stages. Planned delivery and completed release acceptance remain separate.

The development workspace is identified by [`VERSION`](https://github.com/Proto-UI/Proto-UI/blob/main/VERSION) and its corresponding [version entity](https://github.com/Proto-UI/Proto-UI/tree/main/spec/versions); a draft train does not establish publication. The old private compiler is retired. Its 0.4 replacement compiles the versioned readonly Badge into TypeScript for React and native Rust for GPUI. A Chromium consumer verified its DOM and a native GPUI consumer verified its paint. Both read its public label and tone as inputs changed.

The versioned controlled Toggle also ran on both targets. Chromium and native GPUI observed repeated presses issue typed `activeChange` requests while the controlled value waited for host acceptance. An uncontrolled instance retained its own state. The async Tabs example, full semantic analysis, Vue 2, Vue 3 and Web Components remain 0.4 work. See the [Compiler Guide](/en/build/compiler-guide/).

Existing compiler consumers should read the [retirement and migration guidance](/en/build/compiler-guide/#existing-compiler-consumers) before updating their pin. [`67fd94f58372cf35fa929f24ef731416b5817e31`](https://github.com/Proto-UI/Proto-UI/tree/67fd94f58372cf35fa929f24ef731416b5817e31) is this change's pre-retirement baseline. Keep an already-validated earlier pin, or explicitly migrate affected components to Runtime/Adapters; old compiler exports are unavailable after the reset.

## What is currently being built?

Proto UI is currently focused on the following areas:

- Stabilizing the foundational way component prototypes are expressed
- Establishing clear translation relationships between prototypes, adapters, and hosts
- Verifying semantic consistency across different implementations through contract tests
- Expanding the foundational prototype library, adapter reference implementations, and documentation system

## What stage is it at now?

Proto UI already has a forming prototype authoring model, and its translation and implementation paths are being continuously validated across multiple Web runtimes.

At this stage, Proto UI is better understood as:

- a component interaction protocol that is still being stabilized
- an early-stage open-source project centered around prototypes and adapters
- a foundational system that emphasizes semantic consistency and verifiability

## What should it not be understood as yet?

At the v0 stage, Proto UI should not yet be understood as:

- a fully complete production-grade UI framework
- a ready-made solution with a mature ecosystem and a rich component library.
- a general platform that is already well prepared for all hosts

If your goal is to adopt a mature, stable, and ready-to-use complete solution immediately, Proto UI is most likely not yet suitable for that role.

## What is still changing?

At the current stage, many parts of Proto UI are still subject to change, including but not limited to:

- the naming, organization, and detailed shape of some APIs
- the coverage and best practices of the adapter ecosystem
- the size of the prototype library and the completeness of its examples
- the documentation structure for both users and contributors

This does not mean Proto UI lacks direction. It means the project is still in the stage of consolidating its foundational capabilities.

## Who is Proto UI suitable for at this stage?

At its current stage, Proto UI is more suitable for readers and contributors who are:

- interested in component abstraction, interaction protocols, or adapter-layer design
- willing to help build early prototype libraries, adapters, or documentation
- comfortable participating while semantics, constraints, and implementation boundaries are still being refined
