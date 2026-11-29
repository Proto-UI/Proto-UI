# Proto UI 0.3.0-rc.1

Proto UI `0.3.0-rc.1` is the first release candidate on the 0.3 release line. All 47 public `@proto.ui/*` packages are published together at exact version `0.3.0-rc.1` under the npm `next` dist-tag.

## Highlights

- **47 Globally Aligned Packages:** Includes the 4 new 0.3 semantic modules (`@proto.ui/module-axis-input`, `@proto.ui/module-control-label`, `@proto.ui/module-native-link`, `@proto.ui/module-table-structure`) and the official Vue 2.6 Adapter (`@proto.ui/adapter-vue2`) alongside React, Vue 3, and Web Components.
- **Expanded Base Search & Menu Capabilities:**
  - Autocomplete grouping (`Group` / `Label` / `Separator`), multiline `Textarea`, and completion target protocols (`#2030`).
  - Combobox multi-value selection, `Chips` / `Chip` / `ChipRemove`, and accessible grouping (`#2031`).
  - Command grouping and controlled `activeValue` (`#2031`).
  - Dropdown Menu, Menubar, and Context Menu `CheckboxItem`, `RadioGroup` / `RadioItem`, nested `Sub` / `SubTrigger` / `SubContent`, and Menubar/ContextMenu grouping (`#2036`).
- **Four-Family Visual Projections & CLI Registry:** Added matching Shadcn, Brutalist, Duostrap (rebranded from `bootstrap-2-3-2`), and Liquid Glass projections and updated the CLI component registry (`#2037`).
- **Docs & Onboarding Alignment:** Updated Quick Start, UI Library guides, and READMEs to `0.3.0-rc.1` (`#2038`).

## Scope & Limits

- Public npm packages cover the 0.3 committed libraries (Base, Shadcn, Brutalist, Lucide), core/runtime/modules, four Web adapters (WC, React, Vue 3, Vue 2), and CLI.
- Duostrap (`@proto.ui/prototypes-duostrap`), Liquid Glass (`@proto.ui/prototypes-liquid-glass`), and the 0.4 compiler rebuild remain private workspace packages and are excluded from the public npm BOM.
- Individual spec entity lifecycle statuses (`active` vs `draft`) remain independent from package publication; native browser and assistive-technology evidence for newly added search/menu extensions remain tracked on `#1095`, `#1100`, and `#1161`.

## Install

```sh
npx @proto.ui/cli@0.3.0-rc.1 init
npx @proto.ui/cli@0.3.0-rc.1 add react shadcn-button
```
