# Coverage navigation

Portfolio and consumer coverage inventories live here.

## Inventories

- [Prototype comparison and four-family projection matrix](prototype-coverage-matrix.md) (structured data: [prototype-coverage-matrix.json](prototype-coverage-matrix.json)), tracked under [#870](https://github.com/Proto-UI/Proto-UI/issues/870).
- [Composition delivery parity record](composition-delivery-parity.md).
- [Website self-hosting matrix](../website/self-hosting-coverage-matrix.md) (canonical JSON: [self-hosting-coverage-matrix.json](../website/self-hosting-coverage-matrix.json)).
- [Agent Harness dogfood matrix](../agent-harness/dogfood-coverage-matrix.md) (canonical JSON: [dogfood-coverage-matrix.json](../agent-harness/dogfood-coverage-matrix.json)).

## Regenerating consumer views

Edit the canonical JSON sources and regenerate the Markdown views with:

```sh
corepack pnpm@10.32.1 coverage:matrices:render
corepack pnpm@10.32.1 coverage:matrices:check
```

## Release scope

Current release scope follows the [0.3 delivery plan](../governance/release-0.3-plan.md). Committed 0.3 libraries are Base, Shadcn, Brutalist, and Lucide; Bootstrap 2.3.2 and Liquid Glass remain experimental for 0.4.
