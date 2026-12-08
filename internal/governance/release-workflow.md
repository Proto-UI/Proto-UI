# Proto UI Release Workflow

> Internal governance document. This policy defines globally exact release preparation, verification, publication, and evidence capture starting with `0.2.0-rc.0`.

## 1. Authoritative State

`main` is the only source for release tags and real publication. Ordinary work uses short-lived topic branches and pull requests; release identity no longer depends on a long-lived `feat/v0-release-prep` branch.

One release is jointly identified by:

- one `V-*` version entity
- root `VERSION`
- the exact version of every public `@proto.ui/*` package
- a `v<version>` Git tag
- npm dist-tag and published package set
- the corresponding spec snapshot and digest

A release is incomplete whenever any of these facts disagree.

For the November 2026 0.3 train, [release scope, dates and development/acceptance stages](release-0.3-plan.md) define the admitted portfolio, feature freeze and repair-only regression rules. That plan does not waive this workflow's publication or immutable-evidence requirements.

## 2. V Entity Lifecycle

### 2.1 Draft

When maintainers open a release train, they first create or update a `draft` V entity. It fixes:

- exact semver, including any prerelease suffix
- Git tag such as `v0.2.0-rc.0`
- npm dist-tag: `next` for prereleases and `latest` for stable releases
- `packageVersionPolicy: exact`
- the public package scope

`VERSION` and every public package manifest must project that version in the same PR. Entity revisions may reference a draft V version, but the workspace must visibly treat it as draft rather than published.

### 2.2 Active

A V entity becomes `active` only after npm packages, the Git tag, and the spec snapshot are published. Active entities must record:

- publication time
- the 40-character release commit SHA
- the `sha256` spec snapshot digest

### 2.3 Prerelease Stages

Prerelease suffixes communicate stabilization stage rather than generic internal build order:

- `alpha` admits reviewed architecture changes, top-level API changes, and new features. It is not an API or feature freeze.
- `beta` begins after core scope and major APIs converge, shifting the train toward integration, compatibility, and defect correction. A new breaking direction requires an explicit decision about returning to alpha.
- `rc` is reserved for a build maintainers believe can be promoted directly to the corresponding stable release after final verification or blocker fixes. Do not use rc while architectural rewrites, top-level breaking API changes, or new core features remain planned.

Every published stage still requires an exact V entity, complete globally aligned package set, tag, dist-tag, and immutable snapshot evidence.

## 3. Preparation

1. Create a topic branch from current `main`.
2. Create the draft V entity and update `VERSION`.
3. Use `stamp-version` to align every public package exactly.
4. Update release notes, package BOM, spec snapshot, and governance maps; generate the ordinary-entity lifecycle report and record the reviewed slice dispositions.
5. Run version governance, spec, types, tests, release scan, and tarball consumer smoke.
6. Merge through pull request review.

The main Quick Start always follows npm `latest` and must not silently switch ordinary users to a prerelease. A separate prerelease trial page must pin the exact V-entity version for reproducible verification; `@next` may remain a convenience channel but is not the recorded test identity. When the CLI installs Adapter and Prototype packages, it must pin each package spec to the CLI's own exact version and save an exact dependency in the consumer manifest. An unversioned `latest` resolution or an automatically widening semver range must not mix another release train into the project.

Package-local fixes do not use `publish-single`; they enter the next global release train.

Each release train owns `internal/releases/<version>/release-notes.md`, its Chinese projection, and a deterministic `package-bom.json`. `pnpm release:bom` regenerates the BOM from the public workspace package graph and launch-governance roles; `pnpm release:assets:check` fails when the reviewed BOM drifts or either release note is absent. The English note becomes the GitHub Release body, while the BOM, Chinese note, spec snapshot, and checksum are attached as release evidence.

npm Trusted Publisher configuration is package-scoped and therefore cannot be attached before a package identity exists. Every newly named public package must be created before the release train with a clearly non-release bootstrap version and configured for the reviewed release workflow. Bootstrap must not receive a release-channel dist-tag and its `bootstrap` tag must be removed after identity setup. npm may refuse to remove `latest` when it points at the package's sole bootstrap version; that deprecated `latest` may remain only when it is the sole version or `next` resolves to an existing non-bootstrap prerelease version. No release-train or stable version may be published merely to cover the bootstrap tag. `pnpm release:registry:check` verifies these public identity, dist-tag, and deprecation conditions; it does not claim to inspect the private Trusted Publisher configuration.

### 3.1 Ordinary-entity Lifecycle Review

When a governed surface first enters a release train, and during each preparation review, run `pnpm release:lifecycle`. The report conservatively includes all ordinary entities available at the selected version in the current catalog. It exposes unreviewed drafts, recorded test evidence, blockers and legacy metadata gaps; it does not infer stable applicability from package publication or a dependency edge. Apply the admission policy in [`spec/README.md`](../../spec/README.md).

Record reviewed semantic slices in `internal/releases/<version>/lifecycle-dispositions.json`. Each slice names its entity IDs, evidence and rationale, with one disposition: `promote` as an admission proposal, `remain-draft` with a named blocker, or `not-applicable` with an explicit reason. The record describes the current review and must not be presented as a retroactive change to an immutable release snapshot. Resolve release-related slices incrementally and keep the report's uncovered remainder visible; do not fill it with unsupported blanket dispositions.

Use `pnpm release:lifecycle -- --check --entities <entity-ids>` to require a disposition for every draft in a reviewed scope. Without `--entities`, `--check` validates all drafts in the full report inventory and fails if any draft disposition is missing. Non-draft metadata and activation-provenance gaps remain visible for audit without making their dispositions mandatory. The preparation PR must state which scope passed and what remains unreviewed. `release:rehearse` generates the full report as the review trigger; generation alone is not a full-catalog readiness check. No report or disposition changes entity status, backfills activation history, or replaces the separate V-entity publication-evidence workflow.

Draft requirements are evaluated at the selected report version: current drafts and available entities whose recorded `activeSince` is later than that version require a disposition. Missing activation provenance is not inferred.

## 4. Publication

Real publication is manually triggered from `main` and protected by the GitHub `npm` environment approval.

Both `stage` and `publish-all` run the public registry preflight before any package is staged or published. A missing identity or non-compliant bootstrap state aborts the run, preventing an avoidable partial publication.

Prerequisite builds require a normal zero exit; startup failures and signal termination abort before staging. A publication subprocess must exit normally before either the already-published dry-run exception or rate-limit retry policy can apply. Signal termination leaves the external publication outcome unverified; it is not success and does not trigger an automatic retry. Reconcile that outcome through the explicit recovery procedure before another real publication attempt.

The workflow:

1. verifies the installed npm CLI supports OIDC publish and `npm dist-tag` management (`npm >= 11.21.0` on v11 or `>= 12.2.0` on v12) and rejects static `NODE_AUTH_TOKEN` / `NPM_TOKEN` credentials
2. reads `VERSION` from the repository and accepts no temporary version override
3. runs `check-version-governance`, `check-release-assets`, `check-registry-readiness`, and the launch governance scan
4. stages and packs every public package into tarballs, rewriting workspace dependencies to the same exact version and writing `pack-manifest.json`
5. uploads the frozen tarballs strictly under the non-consumer staging tag `proto-stage-<version>` and verifies full-BOM SHA-512 readback before any consumer dist-tag is touched
6. probes per-package `npm dist-tag` write authorization via `proto-promote-<version>` (and cleans up the probe tag) so missing per-package Trusted Publisher dist-tag permissions fail before advancing `next` or `latest`
7. persists an immutable pre-write tag promotion plan and promotes every package's consumer dist-tag (`next` for prereleases, `latest` for stable releases), writing durable progress and `release-receipt.json`
8. creates `v<version>` and the GitHub prerelease/release with spec snapshot assets only after `release-receipt.json` records `phase: "complete"` for the exact version and `HEAD` SHA
9. uses a follow-up evidence PR to record publication time, tagged commit, and snapshot digest, then activates the V entity

The publish workflow does not rewrite the V entity on `main`. The tag therefore points to the reviewed draft release identity, while `active` arrives as a separately reviewable post-publication fact. The V entity's snapshot digest refers to the immutable draft snapshot attached to the tag, avoiding a digest that recursively includes itself.

Direct `npm publish` and `npm dist-tag` permissions are configured separately in npm Trusted Publisher bindings for GitHub Actions. Every public `@proto.ui/*` package binding must authorize both publish and dist-tag operations for the `npm` environment.

Staging failure recovery leaves `next` and `latest` unchanged across the workspace. Rerun the complete workspace set from the same commit with `resume_published=true`; existing registry tarballs are skipped only on exact SHA-512 match and any mismatch aborts.

Promotion failure recovery uploads `promotion-state-<sha>`, records per-package observed tag state, and refuses to tag or create a GitHub Release. Rerun from the same commit with `resume_promotion_run_id` set to the failed run ID so the original immutable plan resumes without re-initializing baselines, and record the observed registry state.

## 5. First Unified Version

The first version governed by this workflow is:

- version: `0.2.0-rc.0`
- Git tag: `v0.2.0-rc.0`
- npm dist-tag: `next`

Historical `0.1.x` package versions are fragmented releases from before global lockstep. The highest local version, `@proto.ui/cli@0.1.4`, does not establish a global `v0.1.4` and must not be retroactively tagged as one.

## 6. Required Checks

- `pnpm check:release-version`
- `pnpm release:assets:check`
- `pnpm release:scan:launch`
- `pnpm release:stage`
- zero spec workspace issues
- repository types and tests
- current-source tarball consumer smoke
- Quick Start commands matching the verified install path

`pnpm release:rehearse` is the non-publishing, one-command preparation gate. It runs the identity and asset checks, ordinary-entity lifecycle reporting, catalog and test suites, type checks, a temporary spec snapshot, launch scan, the shared public-package build, package publish dry-run, React and multi-host CLI tarball consumer smokes, and the documentation build. Release staging copies the same verified local `dist` artifacts used by development and CI instead of compiling a separate output. The command may access the npm registry for dry-run or temporary consumer dependency installation, but it never invokes the real publish path.

Every rehearsal retains `rehearsal.json`, individual step logs, the lifecycle report, spec snapshot and dry-run staging artifacts, including after success. Its React and CLI smokes use `--keep --work-dir` to retain their actual tarballs, installed consumer files, generated facades, locks and native receipt under `react-consumer/` and `cli-consumer/`; a successful child no longer deletes that evidence. Both standalone smoke commands accept these flags. An explicit consumer directory must be new and outside the checkout, including through existing symlink ancestors, so an earlier consumer is never erased. Standalone runs without `--keep` still clean up after success.

Use `pnpm release:rehearse -- --out-dir /absolute/empty/evidence-directory` to select the evidence destination outside the checkout. The destination and its existing ancestors are resolved through symlinks. An existing nonempty destination is rejected so an older run cannot be overwritten. The JSON binds the Git head, index, actual source bytes (including uncommitted inputs), lockfile, BOM, toolchain and each command's exit, signal and log digest. Source is checked before and after every required step; any observed drift invalidates that step and stops the run, even if a later command would restore the initial bytes. A failure stops subsequent steps; their explicit `not-run` rows remain in the receipt. Log creation or read errors also produce failed terminal rows without claiming an older file as the new log. `--step-timeout-ms` sets an optional positive per-step limit; a timeout is a failure, not a skipped pass. A frozen candidate requires unchanged source and a clean checkout at both ends; a successful dirty-worktree diagnostic does not qualify. Preserve and publish the actual receipt with the preparation PR; it does not replace browser/device acceptance or immutable publication readback.

Docs-only or private-app changes do not need to publish immediately. Creating a new numeric version or changing `VERSION`, however, must enter this release-train workflow.

## 7. End-to-End Maintainer Checklist

This checklist turns the policy above into the required sequence for each release train. Preparation, publication, and evidence capture are separate reviewable phases; completing one phase does not imply that the next phase has happened.

### 7.1 Prepare The Release Train In A Pull Request

1. Fetch the current default branch and create a short-lived release topic branch from `origin/main`.
2. Update root `VERSION`, create the new `draft` V entity, and align the launch-governance release line.
3. Run `node scripts/release/stamp-version.mjs` so all public package manifests use the exact version, then refresh the lockfile with the repository-declared pnpm version.
4. Update both release notes and run `pnpm release:bom`. Update package-local documentation that ships in the tarball when it refers to its own version.
5. Generate the Git-ignored local Agent projection with `pnpm spec:docs:agent` and review the entity graph affected by the new V entity; do not add the disposable projection to the commit. Review `pnpm release:lifecycle`, record slice dispositions, and state the checked scope and unreviewed remainder in the PR.
6. Run `pnpm release:rehearse`, `pnpm check:agent-doc`, and `git diff --check` before committing.
7. Open a Draft PR that states the release scope, checks, package count, and the fact that no publication has occurred.

The published prerelease trial page, repository status, and release link must continue to name the last verified release during this phase. They move to the new version only in the post-publication evidence PR. This avoids presenting a reviewed draft as installable. A package README included in the new tarball may already name its own exact version because it becomes visible only when that tarball is published.

### 7.2 Run The Protected Publication

After the preparation PR merges, manually dispatch `.github/workflows/release-packages.yml` from `main` with:

- `mode=publish-all`
- `profile=workspace`
- `resume_published=false` for a normal release
- `include_approved_candidates=false` unless launch governance explicitly approved candidates

Approve the protected `npm` environment only after confirming that the workflow head SHA is the reviewed merge commit and that `VERSION` still names the intended release. Do not publish from the topic branch and do not use the `launch` profile for a real publication. The workflow must publish the complete public package set before creating the tag, GitHub Release, or snapshot assets.

If a run stops during staging upload, keep the same version and commit, verify consumer channels remain unchanged, and rerun the complete workspace set with `resume_published=true`.

If a run fails during consumer-tag promotion, keep the same version and commit, audit the uploaded `promotion-state-<sha>` artifact and registry dist-tags, and rerun with `resume_promotion_run_id=<failed-run-id>` (plus `resume_published=true`) to resume the original immutable tag plan. Never create a replacement tag, re-initialize a fresh plan over partial writes, or silently advance the release train.

### 7.3 Audit Immutable Release Evidence

Before activating the V entity, verify and record all of the following:

- the successful workflow URL, its `headSha`, start time, and completion time
- every package named by `package-bom.json` has the exact version in npm; checking only the CLI is insufficient
- every package's intended dist-tag resolves to that exact version
- `v<version>` resolves to the same 40-character workflow head SHA
- the GitHub Release has the correct prerelease/stable state and contains the reviewed BOM, localized notes, spec snapshot, and checksum
- the digest of the uploaded spec snapshot matches its checksum and the digest recorded by the V entity

`release.publishedAt` uses the GitHub Release publication time, after the complete package set, tag, and release assets exist. npm first/last publication times and workflow timing may be recorded as supporting evidence but do not replace this canonical timestamp.

The V entity must use the digest of the immutable draft snapshot attached to the tag. Do not regenerate a snapshot after changing the V entity to `active` and substitute that digest: the lifecycle change alters snapshot bytes and would make the evidence self-referential.

### 7.4 Merge The Evidence Pull Request

Create a new topic branch from the latest `origin/main`; do not reuse the preparation branch. The evidence change must:

1. change the V entity from `draft` to `active`
2. add `publishedAt`, the tagged 40-character commit, and `specSnapshotDigest`
3. add an `updated` revision describing the verified publication
4. change release notes from draft wording to published wording
5. update the bilingual repository status, exact prerelease trial commands, release links, and current-release CI/CD prose
6. add a dated record containing the workflow, npm, tag, GitHub Release, and snapshot facts
7. generate and review the Git-ignored local Agent projection, then run `check:release-version`, `release:assets:check`, `check:agent-doc`, type checks, and the documentation build
8. after the evidence PR merges, replace the GitHub Release body with the merged English `internal/releases/<version>/release-notes.md` and verify that the public page no longer carries pre-publication draft wording; do not publish this mutable prose update before review, and do not replace or regenerate the immutable snapshot assets

The evidence PR does not bump `VERSION` or package manifests and does not republish packages. Its purpose is to make repository truth match already immutable external facts. Only after it merges may the release be described in the catalog as `active` and in public documentation as the current reproducible prerelease.
