# @proto.ui/adapter-web-component

Translates Proto UI prototypes into Custom Element classes for use in HTML, Astro, and any Web framework.

## Purpose

Translates Proto UI prototypes into standard `HTMLElement` subclasses via `AdaptToWebComponent`, supporting Light DOM, direct Shadow DOM, and an opt-in split Shadow DOM profile.

## Install

<!-- proto-ui-release-status:start -->

> **Unpublished release preparation:** `0.4.0-alpha.0` has not been published. The command below is an example for use after publication; it is not currently an installable version.

<!-- proto-ui-release-status:end -->

```bash
npm install @proto.ui/adapter-web-component@0.4.0-alpha.0
```

## Usage

```ts
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { shadcnButton } from '@proto.ui/prototypes-shadcn/button';

const ButtonElement = AdaptToWebComponent(shadcnButton, {
  registerAs: 'proto-ui-shadcn-button',
});

const button = new ButtonElement();
setElementProps(button, { variant: 'default' });
document.body.append(button);
```

### Standalone authored fixed windows

A 0.4 prototype that declares a fixed single-axis `def.view.scroll` plus `def.view.window` on an empty, unstyled `div` root can be materialized by this Light DOM adapter. Set the optional **host property**, not a prototype prop:

```ts
const Rows = AdaptToWebComponent(rowsPrototype, { shadow: false });
const rows = new Rows();
rows.renderItem = (key) => {
  const row = document.createElement('div');
  row.textContent = key;
  return row;
};
// Set the host's viewport size; ordinary typed prototype inputs are unchanged.
rows.style.display = 'block';
rows.style.height = '200px';
document.body.append(rows);
```

The renderer uses the same key-to-HTMLElement contract as compiled Web Components. Changing it retires existing rows; unsetting it reports an unavailable window without rows. Ordinary authored input updates retain the owned track and overlapping row identities. This is limited to a standalone, fixed-extent Light DOM scroll surface with no other view capability or slot. It does not supply a materializer for variable-height Base VirtualList Root, composed anatomy, Shadow DOM, end-follow/anchor preservation, or other Adapter targets.

### Document theme and preferences

The default `colorScheme` reader follows same-document light DOM root `class` / `data-theme` markers and system preference, updating mounted consumers reactively. Default `preference.*` and `styleSupport.*` sources follow `ownerDocument` across DOM adoption and release subscriptions on terminal disposal.

### Styling composed hosts

`AdaptToWebComponent` registers the custom-element tag passed via `registerAs`. Composed facades may expose a wrapper tag separate from the raw root prototype (for example `<proto-ui-shadcn-switch>` vs `<proto-ui-shadcn-switch-root>`); place host track geometry on the tag used in your markup.

## Experimental Shadow split profile

| `shadow` option | Presentation |
| --- | --- |
| Omitted / `false` | Light DOM; no ShadowRoot wrapper |
| `true` | Direct open ShadowRoot with native `<slot>` |
| `{ mode: 'open', presentation: 'split', styleArtifact, colorSchemeSource? }` | Inner `part="surface"` visual element with CLI-generated Shadow-local styles; host remains the logical boundary |

Generate the matching companion artifact with `@proto.ui/cli`:

```sh
proto-ui shadcn --styles-dir ./src/styles \
  --shadow-out ./src/styles/proto-ui-shadow-style.generated.js
```

```ts
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { checkboxRoot, checkboxIndicator } from '@proto.ui/prototypes-shadcn/checkbox';
import { protoShadowStyleArtifact } from './styles/proto-ui-shadow-style.generated.js';

const shadow = {
  mode: 'open',
  presentation: 'split',
  styleArtifact: protoShadowStyleArtifact,
} as const;
const Root = AdaptToWebComponent(checkboxRoot, { shadow });
const Indicator = AdaptToWebComponent(checkboxIndicator, { shadow });
```

Regenerate document CSS and the shadow companion together whenever tokens change. Theme custom properties remain document/host-owned and inherit into Shadow roots. When using a document CSS reset (such as Tailwind preflight), exempt registered split tags if you want generated host sizing contributions to apply.

## Source Layout

- `src/adapt.ts` — `AdaptToWebComponent` class factory and lifecycle integration
- `src/commit.ts` & `src/slot-projector.ts` — template commit and Light DOM slot projection
- `src/props.ts` — attribute and direct-push (`setElementProps`) ingress
- `src/runtime/` — capability module wiring, session, and effects ports
- `src/shadow-*.ts` — split Shadow DOM profile, stylesheet ownership, and color-scheme environment
- `src/platform/` — document tree, portal, and focus-scope helpers

## Related Internal Packages

- `@proto.ui/adapter-base`
- `@proto.ui/core`
- `@proto.ui/module-a11y`
- `@proto.ui/module-anatomy`
- `@proto.ui/module-as-trigger`
- `@proto.ui/module-axis-input`
- `@proto.ui/module-boundary`
- `@proto.ui/module-context`
- `@proto.ui/module-control-label`
- `@proto.ui/module-event`
- `@proto.ui/module-expose-event`
- `@proto.ui/module-expose-state`
- `@proto.ui/module-expose-state-web`
- `@proto.ui/module-feedback`
- `@proto.ui/module-focus`
- `@proto.ui/module-hit-participation`
- `@proto.ui/module-image-view`
- `@proto.ui/module-native-link`
- `@proto.ui/module-overlay`
- `@proto.ui/module-positioning`
- `@proto.ui/module-props`
- `@proto.ui/module-rule-expose-state-web`
- `@proto.ui/module-rule-meta`
- `@proto.ui/module-scroll`
- `@proto.ui/module-test-sys`
- `@proto.ui/module-text-control`
- `@proto.ui/runtime`
- `@proto.ui/types`

## License

MIT
