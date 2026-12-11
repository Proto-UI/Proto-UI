# @proto.ui/module-base

Base package for building Proto UI modules.

## Purpose

Provides the base template, shared capabilities, and development utilities for building Proto UI modules.

## Package Role

Module foundation package used to implement adapter-facing modules in a consistent way.

## Install

```bash
npm install @proto.ui/module-base@0.3.0
```

## Internal Structure

- `src/caps-vault/`
- `src/create-module.ts`
- `src/index.ts`
- `src/module-base.ts`
- `src/system-caps.ts`
- `src/web/actions.ts`
- `src/web/tasks.ts`

## Native Web execution support

The `web/actions` entry supplies input lifetime checks, ordered action reentry and post-commit delivery. Generated components publish their own statically selected state fields; this module does not interpret component declarations or transaction write sets.

`ActionDispatch<T>` distinguishes immediate outcomes from queued calls with a typed completion promise. Successful non-unit actions carry their captured return value. Post-commit delivery failures retain that value and the delivery errors; business failure and owner disposal do not fabricate a result. Unit actions reuse the shared committed outcome.

The `web/tasks` entry owns task policy, cancellation and resumption. The host supplies each fresh segment's publication callback.

## Related Internal Packages

- `@proto.ui/core`

## License

MIT
