---
name: pui-release-prep
description: Prepare or audit a Proto UI global exact-version release candidate, BOM, rehearsal, and version entities.
---

# Prepare or audit a Proto UI release

1. Read `RELEASE_CHECKLIST.md`, `internal/governance/release-workflow.md`, and the target `spec/versions/V-*.yaml` entity.
2. Keep global exact-version lockstep across root `VERSION`, public `@proto.ui/*` manifests, `launch-package-governance.json`, and the `V-*` entity.
3. Run the release preparation checks before proposing publication:

```sh
corepack pnpm@10.32.1 check:release-version
corepack pnpm@10.32.1 release:assets:check
corepack pnpm@10.32.1 release:registry:check
corepack pnpm@10.32.1 release:rehearse
```

4. Real publication (`release-packages.yml` with `mode=publish-all`, `profile=workspace` on `main`) is a privileged, irreversible step—always pause for explicit human authorization before publishing.
5. After publication, reconcile immutable registry/tag/release facts into the `V-*` entity and `internal/releases/<version>/`.
