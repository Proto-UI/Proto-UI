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

### Independent development machines

Each development machine owns its checkout, worktree registrations, package directories, build outputs and caches. Do not assume that another contributor can access a local path or a shared mount.

Use a machine-local clone when the canonical checkout is elsewhere or unavailable. For a large repository, materialize only the paths needed for the task:

```sh
git clone --filter=blob:none --no-checkout <remote-url> <repo>
git -C <repo> fetch origin main
git -C <repo> worktree add --no-checkout <worktree> -b <task-branch> origin/main
git -C <worktree> sparse-checkout init --cone
git -C <worktree> sparse-checkout set packages/<area> apps/www/test/<area>
git -C <worktree> checkout
```

Keep a canonical checkout free of task edits when it is used as an object and ref source. Git worktrees share repository objects automatically. Reflinks and copy-on-write are optional filesystem capabilities, so probe them before relying on them. A shared pnpm store can reduce dependency copies when pnpm supports that layout. Do not share writable source files, `node_modules`, build targets or generated output directories between active tasks.

Before materializing a large worktree, check free space, inode headroom, quota, the current branch and the base SHA. Keep full checkouts and build outputs out of `/tmp`. When another machine owns unfinished work, fetch its branch or apply a checksum-bound patch into a local worktree. Never clean, reset or remove a worktree by guessing a path on that machine.

After publication, verify the remote branch head and move required evidence to its designated repository. Remove a worktree only when no process uses its cwd or file descriptors and no unrelated changes remain. Then run `git worktree prune` from the owning clone.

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

- **Internal PRs (same-repo branches):** Squash onto `main` after focused local validation, lightweight PR CI, and DCO pass.
- **External / fork PRs:** Require independent maintainer review (`APPROVED`), provenance/license verification, and DCO before merge.
- **Releases:** Release preparation (version bump, BOM, notes, rehearsal) is reviewed via PR; npm publication, tagging, and stable lifecycle activation are performed manually from `main` by maintainers.

## Coding agents

Coding agents start from [AGENTS.md](./AGENTS.md) and the focused skills under `.agents/skills/` (`pui-spec`, `pui-module`, `pui-adapter`, `pui-prototype`, `pui-test`, `pui-review`, `pui-release-prep`, `pui-worktree`). Privileged or irreversible actions (publication, releases, access, secrets, rulesets) and genuinely unresolved product choices always require human approval.

## Communication

- [GitHub Issues](https://github.com/Proto-UI/Proto-UI/issues) — bounded bugs and tasks
- [GitHub Discussions](https://github.com/Proto-UI/Proto-UI/discussions) — open questions and design ideas
- [Discord](https://discord.gg/MrWQd7h34R) — quick coordination

### Stacked pull requests

Give each layer one purpose. Open the bottom PR against `main` and each child against its parent branch. Validate each proposed merge independently. Record all remote head SHAs before changing a parent. For generated commits include truthful `Generated-by` and `Requested-by` trailers and keep the author's DCO sign-off. Squash the bottom PR with `gh pr merge NUMBER --squash --match-head-commit OLD_PARENT`, preserving attribution and sign-offs in the squash message. Keep the parent branch until all direct children have been retargeted.

Fetch the landed squash SHA and the current child tip. In a disposable detached checkout of the recorded child tip, run `scripts/ci/replay-stack-layer.sh OLD_PARENT OLD_CHILD NEW_BASE`. The script replays the child-only range, checks the resulting tree and shows the range diff. Inspect it before pushing `git push --force-with-lease=refs/heads/CHILD:OLD_CHILD origin HEAD:refs/heads/CHILD`. Retarget that PR with `gh pr edit NUMBER --base main`, confirm its base and head in GitHub, and rerun CI on the resulting merge ref before squashing. Repeat for each descendant using its recorded old parent boundary. On a lease failure, fetch and review the concurrent work before recording fresh tips. On conflicts, resolve in the disposable checkout, inspect and test the combined change before updating a branch. A rewritten lower layer uses the same old-parent boundary with the updated lower tip as `NEW_BASE`.

`git rebase --update-refs` can move other local branch tips pointing into the replayed range, except branches checked out in other worktrees. It can help with a private linear stack when every affected ref is known. Explicit per-layer replay and leases keep shared and unrelated branches under their owner's control. For rollback, revert landed dependent squashes newest first through PRs and replay pending descendants against the resulting base.
