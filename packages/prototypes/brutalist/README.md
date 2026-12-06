# @proto.ui/prototypes-brutalist

Proto UI-maintained Neo-Brutalist design-language projection.

## Purpose

Provides a Neo-Brutalist design-language projection: crisp 5px/full-round geometry, structural 2px borders, hard offset shadows, paired flat colors, and light/dark theme variables. Families project Base protocols when sharing interaction semantics, while visual-only prototypes (`badge`, `card`, `skeleton`, `spinner`) are defined directly.

Visual recipes are adapted from [neobrutalism.dev / neobrutalism-components at `3306a802`](https://github.com/ekmas/neobrutalism-components/tree/3306a802724874a85f93079702b2795370a279d4), with MIT attribution preserved in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md). Proto UI maintains its own semantic implementation and documented extensions.

## Theme preset

`BRUTALIST_THEME` defines the Light/Dark semantic-color manifest and `renderBrutalistThemeCss()` emits its CSS variables:

```ts
import { BRUTALIST_THEME, renderBrutalistThemeCss } from '@proto.ui/prototypes-brutalist/theme';
```

Initialize a project with the matching CLI preset:

```sh
proto-ui init --prototypes brutalist
```

### Visual reference and fonts

The visual grammar pairs DM Sans (500 base / 700 heading, SIL OFL 1.1) with `font-sans` / `font-heading` tokens mapped to `--pui-font-sans` and `--pui-font-heading`. Prototypes never perform network font fetches; consumers load DM Sans or rely on the system sans fallback.

## Button public API

| Prop | Values | Default |
| --- | --- | --- |
| `variant` | `solid` \| `surface` \| `destructive` | `solid` |
| `color` | `main` \| `mint` \| `lavender` \| `coral` \| `sky` | `main` (solid only) |
| `size` | `default` \| `xs` \| `sm` \| `lg` \| `icon` \| `icon-xs` \| `icon-sm` \| `icon-lg` | `default` |
| `noShadow` | `boolean` | `false` |
| `wrap` | `boolean` | `false` |
| `disabled` | `boolean` | `false` |

Every fill co-selects its foreground, and structural 2px borders are part of the shared grammar (no separate `outline` variant).

## Family imports

```ts
import { brutalistButton } from '@proto.ui/prototypes-brutalist/button';
import { brutalistBadgeRoot } from '@proto.ui/prototypes-brutalist/badge';
import {
  brutalistCardRoot,
  brutalistCardHeader,
  brutalistCardContent,
  brutalistCardFooter,
} from '@proto.ui/prototypes-brutalist/card';
import { brutalistSeparatorRoot } from '@proto.ui/prototypes-brutalist/separator';
import { brutalistSkeletonRoot } from '@proto.ui/prototypes-brutalist/skeleton';
import { brutalistTextareaRoot } from '@proto.ui/prototypes-brutalist/textarea';
```

Badge (`tone: accent | info | danger`), Card (`Root`/`Header`/`Content`/`Footer`), and Skeleton are passive visual regions; interaction semantics belong to composed Base protocols. Field (`./field`) exports `fieldRoot`, `fieldLabel`, `fieldControl`, `fieldDescription`, `fieldError`, and `fieldValidity`.

## Related packages

- `@proto.ui/core`
- `@proto.ui/hooks`
- `@proto.ui/module-text-control`
- `@proto.ui/prototypes-base`

## License

MIT
