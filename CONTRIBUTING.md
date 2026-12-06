# Contributing to Proto UI

Proto UI welcomes contributions to protocols, modules, adapters, prototypes, tooling, tests, and documentation.

Product semantics are governed by entities under [`spec/**`](spec/README.md). Coding agents should start from [AGENTS.md](./AGENTS.md).

## Source of truth

Before editing:

1. Check applicable entities under `spec/**` (status `active` records a current stable guarantee; `draft` records cataloged work in progress).
2. Use `internal/contracts/**` only as background or when no `spec/**` entity covers the subject yet.
3. Treat `internal/records/**` as non-normative engineering history.
4. Keep READMEs, demos, and `apps/www/**` aligned with governed semantics and release state.

Follow [the documentation policy](internal/governance/documentation-policy.md) for where new docs belong, and [RELEASE_CHECKLIST.md](RELEASE_CHECKLIST.md) for release preparation.

## Local setup

Use Node.js 24 and the pnpm version declared in `package.json`:

```sh
corepack enable
corepack pnpm@10.32.1 install --frozen-lockfile
```

Create a short-lived branch from `main`. Never edit generated files by hand; update their source and run the generator instead.

Common local commands:

```sh
corepack pnpm@10.32.1 docs:dev
corepack pnpm@10.32.1 check:types:packages
corepack pnpm@10.32.1 check:prototype-catalog
corepack pnpm@10.32.1 check:repository-docs
corepack pnpm@10.32.1 check:public-docs
corepack pnpm@10.32.1 check:internal-docs
corepack pnpm@10.32.1 test:public-docs
corepack pnpm@10.32.1 check:types
corepack pnpm@10.32.1 test
corepack pnpm@10.32.1 docs:build
```

For a generated local overview of the spec catalog, run `corepack pnpm@10.32.1 spec:docs:agent` (output is Git-ignored).

## Making changes

- **Keep PRs focused:** Implement the smallest coherent change and keep affected spec entities, tests, exports, CLI surfaces, and docs together.
- **New dependencies:** Discuss new runtime dependencies in an Issue before opening a PR.
- **Prototypes:** Base prototypes own portable interaction semantics; design-language projections inherit Base semantics and own visual presentation.
- **Modules & Host Capabilities:** Keep portable semantics in modules and keep host-specific responsibilities bounded behind explicit Host Capabilities.
- **Spec authoring:** New entities and lifecycle transitions must include `lifecycleRationale` and pass `pnpm check:spec-authoring -- --base <base-sha>`.

Run focused checks for the area you changed first, then expand proportionally:

| Change | Recommended checks |
| --- | --- |
| Docs only | `check:repository-docs`, `check:public-docs`, `test:public-docs`, `docs:build` |
| Spec catalog | `check:prototype-catalog`, `check:spec-authoring`, affected tests |
| Runtime / Module / Adapter / Prototype | Focused `vitest run` tests, `check:types:packages`, affected conformance tests |
| Packages / CLI | `build:packages`, `check:package-manifests`, `check:package-budgets` |
| Release prep | `check:release-version`, `release:assets:check`, `release:rehearse` |

## License, provenance, and DCO

Proto UI is licensed under the [MIT License](./LICENSE). Contributors retain copyright in their work and submit it under the repository license. Third-party material must retain its original license and attribution.

Every commit must comply with the [Developer Certificate of Origin 1.1](./DCO.md) and include a valid `Signed-off-by` trailer:

```sh
git commit -s -m "feat: describe the change"
```

```text
Signed-off-by: Contributor Name <email@example.com>
```

Before opening a PR, read the [contribution provenance policy](./internal/governance/contribution-provenance.md) and disclose:

- any third-party source, version/commit, and license;
- material AI assistance and how it was reviewed;
- exact validation commands run.

## Pull requests and release workflow

- **Internal PRs (same-repo branches):** Merge linearly onto `main` after focused local validation, lightweight PR CI, and DCO pass.
- **External / fork PRs:** Require independent maintainer review (`APPROVED`), provenance/license verification, and DCO before merge.
- **Releases:** Release preparation (version bump, BOM, notes, rehearsal) is reviewed via PR; npm publication, tagging, and stable lifecycle activation are performed manually from `main` by maintainers.

## Coding agents

Coding agents start from [AGENTS.md](./AGENTS.md) and the focused skills under `.agents/skills/` (`pui-spec`, `pui-module`, `pui-adapter`, `pui-prototype`, `pui-test`, `pui-review`, `pui-release-prep`). Privileged or irreversible actions (publication, releases, access, secrets, rulesets) and genuinely unresolved product choices always require human approval.

## Communication

- [GitHub Issues](https://github.com/Proto-UI/Proto-UI/issues) — bounded bugs and tasks
- [GitHub Discussions](https://github.com/Proto-UI/Proto-UI/discussions) — open questions and design ideas
- [Discord](https://discord.gg/MrWQd7h34R) — quick coordination
