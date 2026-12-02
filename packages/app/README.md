# Proto UI application layer

`@proto.ui/app` gives an application one manifest, `proto.config.ts`, and one command, `pui`, for every compiler target. It compiles each Prototype source to ordinary host source in the application's tree. The package is private while the compiler is.

```sh
node packages/app/src/cli-entry.mjs build --root <project>
node packages/app/src/cli-entry.mjs dev --root <project>
corepack pnpm@10.32.1 -w test:app
```

The [living document](../../internal/app/README.md) holds the manifest reference, the exit statuses, the guarantees of a build and the current limits. [D-APP-LAYER-0001](../../spec/decisions/D-APP-LAYER-0001.yaml) records the direction and its boundary with the Component-level protocol.
