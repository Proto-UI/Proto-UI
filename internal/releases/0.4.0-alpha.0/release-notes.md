# Proto UI 0.4.0-alpha.0

> Prepared, not published. This page describes the source prepared for `0.4.0-alpha.0` on the npm `next` channel.

This version opens the 0.4 line. Alpha means that APIs can still change between versions. `latest` stays on 0.3.0.

## Changes since 0.3.0

- **Authoring API.** `@proto.ui/core/authoring` is the API that new Prototypes use. One source runs in the Web adapters and is readable by the compiler. The 0.3 API remains.
- **Official libraries.** Base, Shadcn and Brutalist have started to move to the authoring API, beginning with Button, Toggle, Text, Label, Tabs, Switch and Collapsible. Most components still use the 0.3 API.
- **Overlays, menus and forms in Base.** Fixes cover controlled `open` and `value` updates, work that outlives an unmounted component, and arrow keys in submenus.
- **Web adapters.** Vue 2 and Vue 3 accept `dir` as an adapter prop. All adapters forward native controls, materials and user preferences.
- **CLI.** Flags accept `--flag=true` and `--flag=false`. `add` checks the installed Vue version before it writes Vue 2 components.

## Package scope

The public set is the same 47 packages as 0.3.0. The compiler, its GPUI and Flutter targets, the app layer, Duostrap and Liquid Glass are private workspace packages, so this version does not install them. [Package BOM](package-bom.json) · [Lifecycle dispositions](lifecycle-dispositions.json)

## Install after publication

```sh
npx @proto.ui/cli@0.4.0-alpha.0 init
npx @proto.ui/cli@0.4.0-alpha.0 add react shadcn-button
```
