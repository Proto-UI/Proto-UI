# Proto UI 0.3.0-rc.2 (draft)

This candidate targets npm `next` at exact version `0.3.0-rc.2` for the same 47 public `@proto.ui/*` packages as RC.1. Publication is pending for npm, the `v0.3.0-rc.2` tag and the GitHub prerelease. The published prerelease for installation is `0.3.0-rc.1`.

## Changes since RC.1

- **CLI workspaces.** `init` writes configuration in the selected workspace and preserves style settings on repeat runs. `add` detects Yarn workspaces from child apps and restores declared but missing packages in supported `node_modules` layouts.
- **Base menus.** Menubar handles keyboard entry into a submenu once per keypress. An outside press dismisses the entire menu even when a submenu is open. Native Chromium tests cover Escape returning focus to the submenu trigger and Dropdown Menu radio selection under controlled state.
- **Web accessibility.** The accessibility module refreshes direct relation targets when their IDs change and preserves newer relation writes during reentrant updates. This keeps references such as `aria-labelledby` in sync with their targets.
- **Release verification.** Staging checks the complete package set before publication. Dist-tag promotion verifies the integrity of every tarball against the release BOM.

## Package scope

The public set includes the CLI, four Web adapters, Base, Shadcn, Brutalist, Lucide and their support packages. The compiler, app layer, Duostrap and Liquid Glass remain private workspace packages. [Package BOM](package-bom.json) · [Lifecycle dispositions](lifecycle-dispositions.json)
