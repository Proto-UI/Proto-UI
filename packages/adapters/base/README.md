# @proto.ui/adapter-base

Shared Web and host infrastructure for building Proto UI adapters.

## Purpose

Provides lifecycle/view-epoch ownership (`createAdapterHost`, `createViewEpochOwner`), host capability wiring, Web event routing, focus/portal helpers, motion/presence sinks, and the optional Web material/shader pipeline shared by `@proto.ui/adapter-react`, `@proto.ui/adapter-vue`, `@proto.ui/adapter-vue2`, and `@proto.ui/adapter-web-component`.

## Install

<!-- proto-ui-release-status:start -->

> **Unpublished release preparation:** `0.4.0-alpha.0` has not been published. The command below is an example for use after publication; it is not currently an installable version.

<!-- proto-ui-release-status:end -->

```bash
npm install @proto.ui/adapter-base@0.4.0-alpha.0
```

## Key capabilities

- **View epochs & reveal guard**: Keeps pending views hidden until initial styles commit and suppresses incidental transitions on first reveal while keeping authored Presence keyframes active.
- **Document theme & preference sources**: `createDefaultWebColorSchemeSource`, `createDefaultWebPreferenceSource` (`reducedMotion`, `reducedTransparency`, `contrast`, `forcedColors`), and `createDefaultWebStyleSupportSource` provide shared, mount-scoped reactive invalidation for `rule-meta`.
- **Portal direction**: `retainWebPortalDirection(target, getOrigin)` preserves inherited `dir` across document portals and cleans up observers on detach.
- **Web material & shader host (draft)**: `@proto.ui/adapter-base/web-material` exports `createCanvasBackdropLease`, `contactPaintOutset`, and `createWebShaderHost` for opt-in application-owned canvas scenes.

## Internal Structure

- `src/events/` — Web event router and default-action mediation
- `src/gate/` — commit/unmount event gating
- `src/gestures/` — move-gesture and axis-input hosts
- `src/host/` — adapter host, view-epoch owner, scoped exposes, surface projection
- `src/lifecycle/` — deferred owner disposal
- `src/material/` — WebGL2 shader host and backdrop leases
- `src/motion/` — resident motion and presence presentation sinks
- `src/platform/` — instance tree, focus entry/order, portal destinations, meta sources
- `src/wiring/` — capability wiring builders

## Related Internal Packages

- `@proto.ui/core`
- `@proto.ui/module-expose-state`
- `@proto.ui/module-feedback`
- `@proto.ui/module-positioning`
- `@proto.ui/runtime`
- `@proto.ui/types`
- `@proto.ui/module-axis-input`
- `@proto.ui/module-base`
- `@proto.ui/module-focus`

## License

MIT
