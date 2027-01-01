# @proto.ui/module-positioning

Proto UI module providing host-mediated anchored positioning, available-space observation, and context-menu input origins for overlays.

## Purpose

Provides collision-aware placement policy and host leases so prototypes can position floating content relative to an anchor without owning browser geometry APIs.

## Contract and lifecycle

Defined by `C-ANCHORED-POSITIONING-0001`, `M-POSITIONING-0001`, and `HC-ANCHORED-POSITION-0001`. The module retains a connection and categorical snapshot while Overlay owns active-view lifetime. The Web host uses Floating UI for geometry and preserves `transform` for downstream styling.

Only the current computation of a live lease publishes coordinates, size variables, or resolved placement; replacement and disposal invalidate pending work. The available-space lease refreshes on updates (including document adoption) and releases resources on detach/disposal.

### ContextMenu input origin

`asContextMenuInput()` binds to the instance's anatomy role and emits `pointer`, `keyboard`, or `long-press` intents with a point of the viewport, `x` and `y`: the press, or the lower left corner of the part for the keyboard. A prototype keeps it in State and gives it to `def.view.positioning`; `atPoint` chooses between that point and the anchor part. Web adapters recognize right-click, Menu/Shift+F10, and 600ms primary touch/pen hold. No DOM event reaches the prototype.

## Install

<!-- proto-ui-release-status:start -->

> **Unpublished release preparation:** `0.4.0-alpha.0` has not been published. The command below is an example for use after publication; it is not currently an installable version.

<!-- proto-ui-release-status:end -->

```bash
npm install @proto.ui/module-positioning@0.4.0-alpha.0
```

## Internal Structure

- `src/caps.ts`
- `src/create.ts`
- `src/geometry/`
- `src/impl.ts`
- `src/index.ts`
- `src/types.ts`
- `src/web/`

## Related Internal Packages

- `@proto.ui/core`
- `@proto.ui/module-anatomy`
- `@proto.ui/module-base`
- `@proto.ui/module-state`

## Runtime Dependency

- `@floating-ui/dom`

## License

MIT
