# Proto UI 0.3.0-rc.2

All 47 public `@proto.ui/*` packages are published at exact version `0.3.0-rc.2` under the npm `next` dist-tag (`2026-12-05T14:57:47Z`, Git tag `v0.3.0-rc.2`, commit `5150f6d869ba36884d98e4eaaac60cee7b5bd605`).

## Changes since RC.1

- **CLI workspaces.** `init` writes configuration in the selected workspace and preserves style settings on repeat runs. `add` detects Yarn workspaces from child apps and restores declared but missing packages in supported `node_modules` layouts.
- **Base menus.** Menubar handles keyboard entry into a submenu once per keypress. An outside press dismisses the entire menu even when a submenu is open. Native Chromium tests cover Escape returning focus to the submenu trigger and Dropdown Menu radio selection under controlled state.
- **Web accessibility.** The accessibility module refreshes direct relation targets when their IDs change and preserves newer relation writes during reentrant updates. This keeps references such as `aria-labelledby` in sync with their targets.
- **Release verification.** Staging checks the complete package set before publication. Dist-tag promotion verifies the integrity of every tarball against the release BOM.

## Package scope

The public set includes the CLI, four Web adapters, Base, Shadcn, Brutalist, Lucide and their support packages. The compiler, app layer, Duostrap and Liquid Glass remain private workspace packages. [Package BOM](package-bom.json) · [Lifecycle dispositions](lifecycle-dispositions.json)

## Install

```sh
npx @proto.ui/cli@0.3.0-rc.2 init
npx @proto.ui/cli@0.3.0-rc.2 add react shadcn-button
```
