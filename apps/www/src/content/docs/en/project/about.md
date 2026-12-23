---
title: 'About'
description: 'The role, nature, and current stage of Proto UI as an open-source project'
---

# Proto UI

## What is Proto UI?

Proto UI is a cross-host interaction protocol for UI components.  
It describes component behavior in a neutral form so it can be translated into different runtimes.

## Project Information

- Repository: https://github.com/Proto-UI/Proto-UI
- License: MIT
- Maintainers: Proto UI Team

## Scope

Proto UI focuses on the definition, expression, and cross-host translation of UI component interaction semantics.  
This includes both prototypes themselves and the adapter-layer designs that map prototypes to different runtimes and host capabilities.

Proto UI does not require a single rendering model, but it does provide the constraints, references, and guidance needed for an adapter ecosystem.

## Current Stage

v0 project stage; current development train is `0.4.0-alpha.0`

Active development is on `0.4.0-alpha.0` ([`V-PROTO-UI-0016`](https://github.com/Proto-UI/Proto-UI/blob/main/spec/versions/V-PROTO-UI-0016.yaml)), covering the 0.4 authoring API and static compiler targets (Web Components, React, Vue 3, Vue 2.6, GPUI, and Flutter); the preceding stable snapshot is [Proto UI 0.3.0](https://github.com/Proto-UI/Proto-UI/releases/tag/v0.3.0). Proto UI is still stabilizing its core semantics and target coverage, so some APIs and implementation details may change in later iterations. Package availability does not override the active or draft lifecycle of individual spec entities.
