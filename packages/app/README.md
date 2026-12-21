# Proto UI application layer

`@proto.ui/app` gives an application one manifest, `proto.config.ts`, and one command, `pui`, for every compiler target. It compiles each Prototype source to ordinary host source in the application's tree. The package is private while the compiler is.

```sh
node packages/app/src/cli-entry.mjs create <directory>
node packages/app/src/cli-entry.mjs build --root <project>
node packages/app/src/cli-entry.mjs run --root <project>
node packages/app/src/cli-entry.mjs package --root <project>
node packages/app/src/cli-entry.mjs check --root <project> --audit --json
node packages/app/src/cli-entry.mjs dev --root <project>
node packages/app/src/cli-entry.mjs watch --root <project>
corepack pnpm@10.32.1 -w test:app
```

`build` generates source, then runs optional `host.build`. `run` and `package` also require and execute `host.run` or `host.package`. `watch` builds first, then continuously watches source-closure changes and recompiles affected units. It starts no host command and closes its watcher only after SIGINT or another interruption. `dev` builds first, starts `host.dev`, watches source-closure changes, and ends when `host.dev` ends, including a non-zero exit, unless interrupted. Missing commands refuse before generation; a failed or interrupted stage prevents later commands.

The [living document](../../internal/app/README.md) holds the manifest reference, the exit statuses, the guarantees of a build and the current limits. [Creating and running an application](../../internal/app/new-application.md) covers `pui create`, the templates in [`templates/`](templates/) and the host process under `pui dev`. [D-APP-LAYER-0001](../../spec/decisions/D-APP-LAYER-0001.yaml) records the direction and its boundary with the Component-level protocol.
