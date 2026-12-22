# @proto.ui/module-feedback

Proto UI module providing feedback style, material, presence, and resident style motion capabilities.

## Purpose

Provides declarative feedback style recording, rule-driven style contributions, presence presentation, and optional resident style motion / optical material channels for Proto UI adapters.

## Install

<!-- proto-ui-release-status:start -->

> **Unpublished release preparation:** `0.4.0-alpha.0` has not been published. The command below is an example for use after publication; it is not currently an installable version.

<!-- proto-ui-release-status:end -->

```bash
npm install @proto.ui/module-feedback@0.4.0-alpha.0
```

## Draft resident style motion

`def.feedback.style.transition({ properties: ['translate'], durationMs: 150, easing: [0.4, 0, 0.2, 1] })` declares persistent-view interpolation over `translate` (affine px/rem/reference-box targets) and `background-color` (semantic palette roles backed by a revisioned `residentMotion.palette` source on Web adapters). Unsupported units or missing palette roles fall back to target styles with diagnostics.

## Internal Structure

- `src/caps.ts`
- `src/create.ts`
- `src/index.ts`
- `src/material/`
- `src/presence/`
- `src/style/`
- `src/types.ts`

## Related Internal Packages

- `@proto.ui/core`
- `@proto.ui/module-anatomy`
- `@proto.ui/module-base`
- `@proto.ui/module-state`

## License

MIT
