# Proto UI 0.3.0

All 47 public `@proto.ui/*` packages are published at exact version `0.3.0` under the npm `latest` dist-tag (`2026-12-05T20:25:09Z`, Git tag `v0.3.0`, commit `1e3ecdd47db0b89d537ed794c5e6ea24ba7cf976`). The canonical spec snapshot digest is recorded in [V-PROTO-UI-0012](../../../spec/versions/V-PROTO-UI-0012.yaml).

## What changes in 0.3

- **Search.** RC.1 added grouped Autocomplete results and multiline completion targets, multi-value Combobox chips, and a controlled `activeValue` for Command.
- **Menus.** RC.1 added checkbox items, radio groups and nested submenus to Dropdown Menu, Menubar and Context Menu. RC.2 fixed duplicate keyboard entry into a Menubar submenu and made an outside press dismiss the entire open menu.
- **Web accessibility.** RC.2 keeps references such as `aria-labelledby` in sync when a target ID changes and preserves the newest relation during reentrant updates. This release also exports `bindControlLabel` and the `ControlLabelBinding` type from `@proto.ui/module-control-label`.
- **CLI workspaces.** `init` writes configuration in the selected workspace and preserves style settings on repeat runs. `add` detects Yarn workspaces from child apps and restores declared dependencies missing from supported `node_modules` layouts.
- **Release verification.** Staging checks the full package set, and dist-tag promotion checks each tarball’s integrity against the release BOM. Since RC.2, offline tarball inspection uses a bounded npm subprocess that can exit reliably.

## Package and catalog scope

The public set includes Base, Shadcn, Brutalist and Lucide, the CLI, the React, Vue 3, Vue 2.6 and Web Component adapters, and their support packages. The documentation site covers installation and previews for these families. The compiler, app layer, Duostrap and Liquid Glass remain private workspace packages. [Package BOM](package-bom.json)

The catalog keeps each entity’s reviewed lifecycle. All 1,273 drafts have a disposition at `0.3.0`. The release plan tracks the remaining native interaction and assistive-technology evidence. [Lifecycle dispositions](lifecycle-dispositions.json) · [0.3 release plan](../../governance/release-0.3-plan.md)

## Install

```sh
npx @proto.ui/cli@0.3.0 init
npx @proto.ui/cli@0.3.0 add react shadcn-button
```

Published evidence is recorded in [V-PROTO-UI-0012](../../../spec/versions/V-PROTO-UI-0012.yaml), [the protected publication workflow](https://github.com/Proto-UI/Proto-UI/actions/runs/47564487220), and [GitHub Release v0.3.0](https://github.com/Proto-UI/Proto-UI/releases/tag/v0.3.0). Prior prerelease: [0.3.0-rc.2](../0.3.0-rc.2/release-notes.md).
