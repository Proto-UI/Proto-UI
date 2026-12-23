# The application layer

`@proto.ui/app` generates components and invokes host build, run and package commands through one manifest. [Scaffolding](new-application.md) · [Decision](../../spec/decisions/D-APP-LAYER-0001.yaml)

## Scope & Limits

- Link the private [app package](../../packages/app/README.md) and compiler into the project's `node_modules`. Generated TypeScript uses `@proto.ui/compiler/support/*`.
- Templates: React and Vue 3 with Vite. No Vite plugin exists.
- Restart `pui dev` after manifest edits. Outside the root it follows only files a unit read; a newly created file there can need a restart.
- All targets emit source directly through the compiler. GPUI emits Rust and Flutter emits Dart; the application's host toolchain builds that source.

## Manifest

A project has `proto.config.ts` at its root. Node loads it directly, so it uses erasable TypeScript only.

```ts
import { defineConfig } from '@proto.ui/app';

export default defineConfig({
  target: 'react',
  components: [
    'src/prototypes/toggle.proto.ts',
    { source: 'src/prototypes/tabs.proto.ts', export: 'AsyncTabPanel', name: 'TabPanel' },
  ],
  bindings: {
    react: { 'app.load-tab': { module: './tabs-loader', export: 'loadTab' } },
  },
  host: { build: 'vite build', run: 'vite preview', dev: 'vite' },
});
```

Targets: `react`, `gpui`, `vue2`, `vue3`, `web-components` and `flutter`.

| Key                | Value                            | Default                        |
| ------------------ | -------------------------------- | ------------------------------ |
| `target`           | Compiler target                  | Required                       |
| `outDir`           | Generated source directory       | `src/generated`                |
| `project`          | A tsconfig path                  | Nearest source `tsconfig.json` |
| `components`       | Source paths or per-unit options | Discover `src/**/*.proto.ts`   |
| `trustedHostTypes` | Trust typed TS host props        | `false`                        |
| `minimumReact`     | Earliest React as `major.minor`  | `18.3` (template: `19.2`)      |
| `bindings`         | Target extern binding tables     | None                           |
| `host`             | Host command map                 | None                           |

Per-unit options are `{ source, export?, name?, target?, trustedHostTypes? }`. Discovery excludes `node_modules`, dot-directories and `outDir`. React `19.2` enables its retained-instance hooks.

Bindings use the `proto-compiler compile --bindings` format; `host` accepts optional `build`, `run`, `package` and `dev` commands.

Units write `<outDir>/<Component>.ts`, `.rs` for GPUI or `.dart` for Flutter. Names use `name`, the export or filename. GPUI and Flutter reject `trustedHostTypes: true`; trusted TS inputs retain domain and presence checks.

Collisions name both sources; disambiguate with `name`. A recorded owner keeps its file. `outDir` must have a manifest path inside the root and can be a symlink.

### Resolving `@proto.ui/core/authoring`

The compiler supplies authoring declarations. A matching tsconfig path, including wildcards, must resolve there or the unit is unavailable. Templates provide this editor mapping:

```json
{ "@proto.ui/core/authoring": ["./node_modules/@proto.ui/compiler/prelude/authoring.d.ts"] }
```

## Commands

```sh
pui build [--root <dir>] [--config <file>]
pui run [--root <dir>] [--config <file>]
pui package [--root <dir>] [--config <file>]
pui check [--root <dir>] [--config <file>] [--audit] [--json]
pui dev   [--root <dir>] [--config <file>]
pui watch [--root <dir>] [--config <file>]
pui create <dir> [--template <name>]
```

Defaults: `--root` is the working directory; `--config` is its `proto.config.ts`. In this repository, use `node packages/app/src/cli-entry.mjs`.

`build` reports source, output, target and time. Without `host.build`, it only generates source.

| Command | Stages |
| --- | --- |
| `build` | Compile all units, then optional `host.build` |
| `run` | Compile all units, optional `host.build`, then required `host.run` |
| `package` | Compile all units, optional `host.build`, then required `host.package` |
| `dev` | Watch source and invoke `host.dev`; ends with host, including non-zero exit, unless interrupted |
| `watch` | Compile and watch source closures; no host command, exits only after SIGINT/interruption |

`run` and `package` require their command before generating files. Compile failure prevents host commands; command failure or interruption prevents later stages. Commands use the project root, terminal, local executables and [`pui dev` process cleanup](new-application.md#the-host-process). Name host tools directly, such as `cargo build --locked` or `vite build`.

`pui check` compares an in-memory compile with disk, without commands, writes, adoption or pruning. Statuses: `fresh` (including identical unrecorded files), `stale` (managed output differs), `missing`, or `unmanaged` (conflicting unrecorded file).

`check --audit` measures UTF-8 source and minified ES2022 ESM bytes with esbuild. Support is bundled; React, React DOM, Vue and host externs stay external. Rows include support imports, `dispatchAction`, `trustedHostTypes` and externs. Rust/Dart have `null` JS metrics. `--json` writes results and failure diagnostics to stdout.

`dev` follows source closures, new directories, removals and freed output paths. The host reloads changes. Watch errors name the directory and reason; unit failures keep watching. SIGINT, SIGTERM or SIGHUP stops it with status 0.

- **0:** Compilation, checks and invoked host commands succeeded; development also returns 0 on interruption.
- **1:** Stale/missing output, compile/audit error, host command failure or interrupted build/run/package.
- **2:** Compilation unavailable for source or target, including an unbound extern.
- **64:** Invalid invocation, configuration or create directory; missing run/package command, output collision or unmanaged file.

With several failures the status is 64 before 1 before 2.

## What a build guarantees

- Writes rename a temporary file in the same directory; equal bytes stay untouched.
- Failures keep the last good output and report `file:line:column`.
- `.pui-outputs.json` limits replacement and deletion to managed files.
- Output paths cannot overwrite a unit's source closure.

On the Web and GPUI, a Context key or anatomy family gets its own file, such as `TABS_FAMILY-1bd9de15.ts` or `TABS_FAMILY_1bd9de15.rs`. Its users import it. It leaves with its last user. The hash covers the declaring source path and target. Results mark it `shared: true`.

Commit `.pui-outputs.json` with generated source. An unrecorded file with identical bytes is adopted; different content is preserved and refused. Move it or give the unit another `name`.

## API

```ts
import { build, check, loadProject, watch } from '@proto.ui/app';

const project = await loadProject(root);
await build(project);
await check(project, { audit: true });
const watcher = await watch(project, { onEvent: (event) => console.log(event.type) });
await watcher.close();
```

`check` returns `ok`, `exitCode` and per-unit paths, status, diagnostics and optional audit metrics. The `build` API generates source with write/removal results; the CLI owns host commands. `watch` resolves after its first build and emits rebuild, failure and removal events. [API types](../../packages/app/src/index.ts)

## Next steps

1. **Delivered:** Manifest, generation, watch, React/Vue Vite templates and `host.dev`. GPUI scaffolding follows.
2. **Host build/run/package:** Exercise Context/owned-async Tabs through each stage and record its execution separately.
3. **Shared feature:** Compile list/detail/edit and save/failure/cancel flows on React and GPUI; add needed collections, keyed rows and page semantics. Externs bind platform I/O.
4. **Consumer adoption:** Keep the decision draft until Shenko and Verdant use the manifest, run generated components and validate feature traces. [Scenarios](../compiler/application-consumers.md)
5. **Further native hosts** follow consumer demand.

Run the checks with `corepack pnpm@10.32.1 test:app`.
