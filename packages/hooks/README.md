# @proto.ui/hooks

Proto UI built-in author-facing hooks.

## Purpose

Provides the built-in `as-*` hook DSL used by prototypes, keeping runtime bridge mechanics out of `@proto.ui/core`.

## Package Role

Author-facing hook package for accessibility semantics, focus, overlay, trigger, collection, boundary, hit-participation, scroll-surface, and text-control helpers.

## Install

<!-- proto-ui-release-status:start -->

> **Unpublished release preparation:** `0.4.0-alpha.0` has not been published. The command below is an example for use after publication; it is not currently an installable version.

<!-- proto-ui-release-status:end -->

```bash
npm install @proto.ui/hooks@0.4.0-alpha.0
```

## Accessibility semantics (0.3)

`asAccessible()` returns the current instance's `AccessibleHandle` (exported by `@proto.ui/core`). Declaration methods are setup-only and runtime values bind to State handles:

```ts
import { asAccessible } from '@proto.ui/hooks';

// Inside prototype setup:
const accessible = asAccessible();
accessible.role('button');
accessible.nameFromContent();
```

In 0.3, `asAccessible()` replaces the older `def.a11y` surface directly. A setup cannot register both an authored hook and a built-in privileged hook under the same name.

## Authoring Constraints

- Public author-facing hooks should prefer `def` / `run` public handles rather than internal module ports unless the hook is privileged infrastructure.
- Hook behavior must not depend on microtask scheduling or DOM event bubbling/capturing order.
- Consume normalized event data rather than host-specific event target internals.

## Internal Structure

- `src/index.ts`
- `src/as-*.ts` (public hook entrypoints)
- `src/collection/`
- `src/privileged.ts` (privileged runtime bridges)

## Related Internal Packages

- `@proto.ui/core`
- `@proto.ui/module-collection`
- `@proto.ui/module-table-structure`
- `@proto.ui/types`

## License

MIT
