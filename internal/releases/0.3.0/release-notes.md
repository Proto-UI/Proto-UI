# Proto UI 0.3.0

> Draft release notes. This version has not been published. The candidate aligns all 47 public `@proto.ui/*` packages at `0.3.0` for the npm `latest` channel. The published prerelease is `0.3.0-rc.2` on `next`.

## What changes in 0.3

- **Search.** RC.1 added grouped Autocomplete results and multiline completion targets, multi-value Combobox chips, and a controlled `activeValue` for Command.
- **Menus.** RC.1 added checkbox items, radio groups and nested submenus to Dropdown Menu, Menubar and Context Menu. RC.2 fixed duplicate keyboard entry into a Menubar submenu and made an outside press dismiss the entire open menu.
- **Web accessibility.** RC.2 keeps references such as `aria-labelledby` in sync when a target ID changes and preserves the newest relation during reentrant updates. The stable candidate also exports `bindControlLabel` and the `ControlLabelBinding` type from `@proto.ui/module-control-label`.
- **CLI workspaces.** `init` writes configuration in the selected workspace and preserves style settings on repeat runs. `add` detects Yarn workspaces from child apps and restores declared dependencies missing from supported `node_modules` layouts.
- **Release verification.** Staging checks the full package set, and dist-tag promotion checks each tarball’s integrity against the release BOM. Since RC.2, offline tarball inspection uses a bounded npm subprocess that can exit reliably.

## Package and catalog scope

The candidate includes Base, Shadcn, Brutalist and Lucide, the CLI, the React, Vue 3, Vue 2.6 and Web Component adapters, and their support packages. The documentation site covers installation and previews for these families. The compiler, app layer, Duostrap and Liquid Glass remain private workspace packages. [Package BOM](package-bom.json)

The catalog keeps each entity’s reviewed lifecycle. All 1,273 drafts have a disposition at `0.3.0`. The release plan tracks the remaining native interaction and assistive-technology evidence. [Lifecycle dispositions](lifecycle-dispositions.json) · [0.3 release plan](../../governance/release-0.3-plan.md)

## Publication status

All 47 package identities pass the public npm readiness check. Stable publication requires separate verification of their private Trusted Publisher settings, a passing rehearsal of the reviewed candidate and protected publication from `main`.

The version entity stays `draft` until the npm packages and `latest` tags, Git tag, GitHub Release and immutable snapshot are verified. [Stable version entity](../../../spec/versions/V-PROTO-UI-0012.yaml) · [Published RC.2](../0.3.0-rc.2/release-notes.md)
