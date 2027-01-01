# @proto.ui/prototypes-shadcn

shadcn-style Proto UI prototype library layered over Base interaction protocols.

## Source Attribution

- Component APIs and visual recipes are derived from [shadcn/ui](https://github.com/shadcn-ui/ui) (MIT, see [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md)).
- This package is maintained independently by Proto UI and is not an official shadcn/ui package.
- Shadcn prototypes inherit Base protocols by default and intentionally omit Radix-style `asChild` (trigger routes merge via `asTrigger`).

## Install

<!-- proto-ui-release-status:start -->

> **Unpublished release preparation:** `0.4.0-alpha.0` has not been published. The command below is an example for use after publication; it is not currently an installable version.

<!-- proto-ui-release-status:end -->

```bash
npm install @proto.ui/prototypes-shadcn@0.4.0-alpha.0
```

## Family Imports

Prefer anatomy-family subpaths so only the selected Shadcn family and its Base protocol enter your bundle:

```ts
import { shadcnButton } from '@proto.ui/prototypes-shadcn/button';
import { shadcnSelectRoot, shadcnSelectTrigger } from '@proto.ui/prototypes-shadcn/select';
import {
  shadcnScrollAreaRoot,
  shadcnScrollAreaViewport,
  shadcnScrollAreaScrollbar,
  shadcnScrollAreaThumb,
} from '@proto.ui/prototypes-shadcn/scroll-area';
import {
  shadcnTooltipGroup,
  shadcnTooltipRoot,
  shadcnTooltipTrigger,
  shadcnTooltipContent,
} from '@proto.ui/prototypes-shadcn/tooltip';
import {
  shadcnRadioGroupRoot,
  shadcnRadioGroupItem,
  shadcnRadioGroupIndicator,
} from '@proto.ui/prototypes-shadcn/radio-group';
```

### Style profiles and extensions

- **Style scope (`./style-scope`)**: Supports `new-york-v4` (`new-york`) and the eight v4 modern profiles (`vega`, `nova`, `maia`, `lyra`, `mira`, `luma`, `sera`, `rhea`) via `styleProfile` / `styleScope`.
- **Typography (`./text`)**: Exports `SHADCN_TYPOGRAPHY` for `--pui-font-sans` / `--pui-font-heading` theme binding.
- **Wrapping action labels**: `ShadcnButtonProps.wrap` allows multi-line button labels within bounded containers (such as `DialogFooter`).
- **Field (`./field`)**: Exports `fieldRoot`, `fieldLabel`, `fieldControl`, `fieldDescription`, `fieldError`, `fieldValidity`, `fieldTextarea`, `fieldSelectTrigger`, and `fieldSwitch`.
- **Card (`./card`) & Input Shell (`./input-shell`)**: Styled passive Card parts and reusable single-control input shell (`inputShellControl`, `bindInputShellControl`).
- **Authored source entries (`proto` export condition)**: Declared on `button`, `card`, `checkbox`, `dialog`, `input`, `select`, `separator`, `switch`, `tabs`, `textarea`, `toggle`, `scroll-area`, `label`, `collapsible`, `drawer`, `toggle-group`, `number-field`, `message-scroller`, and `data-table`.

## Related Internal Packages

- `@proto.ui/core`
- `@proto.ui/hooks`
- `@proto.ui/prototypes-base`

## License

The Proto UI integration code is MIT-licensed. Upstream shadcn/ui attribution and MIT license are distributed in [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md).
