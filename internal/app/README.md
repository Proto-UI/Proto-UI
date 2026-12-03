# The application layer

`@proto.ui/app` gives an application one manifest and one command, `pui`, for every compiler target. `pui build` and `pui dev` compile Prototype sources into ordinary host source in the application's tree. [`pui create`](new-application.md) writes a new application, and its `pui dev` also runs the host. [D-APP-LAYER-0001](../../spec/decisions/D-APP-LAYER-0001.yaml) owns the direction and the boundary, and its [notes](../../spec/decisions/D-APP-LAYER-0001.md) hold the reasons.

## Scope & Limits

- Today the layer is the private package [`packages/app`](../../packages/app/README.md): the manifest `proto.config.ts`, the commands `pui build`, `pui dev` and `pui create`, and their API. Status is the checkout on 2026-12-02.
- The compiler is private and unpublished. Generated TypeScript imports `@proto.ui/compiler/support/*`, so a project needs this monorepo: link `@proto.ui/app` and `@proto.ui/compiler` into its `node_modules`.
- The 0.4 language covers what the [library coverage](../compiler/library-coverage.md) lists. A source beyond it fails with the compiler's diagnostic.
- One template exists, React with Vite. A Vite plugin does not exist.
- `pui dev` reads the manifest once: restart it after editing `proto.config.ts`. Outside the root it follows only files a unit read, so a file that first appears there can need a restart.
- The gpui target runs the compiler's Rust generator through Cargo, or the built generator that `PROTO_UI_GPUI_GENERATOR` names.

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
});
```

| Key | Value | Default |
| --- | --- | --- |
| `target` | `react`, `gpui`, `vue2`, `vue3` or `web-components` | Required |
| `outDir` | Directory inside the project root that receives generated source | `src/generated` |
| `project` | A tsconfig path | The nearest `tsconfig.json` of each source, as the compiler finds it |
| `components` | Source paths, or `{ source, export?, name?, target? }` | Every `*.proto.ts` under `src`, outside `node_modules`, dot-directories and `outDir` |
| `bindings` | Extern binding tables per target, in the shape `proto-compiler compile --bindings` reads | None |
| `host` | `{ dev }`: the host's development command, which [`pui dev` runs](new-application.md#the-host-process) | None |

A unit is one export of one source for one target. It compiles to one file, `<outDir>/<Component>.ts`, or `.rs` for gpui. The component name is `name`, else a named export's own name, else the compiler's name for the file: `status-badge.proto.ts` gives `StatusBadge`.

`pui` rejects an unknown key or a wrong type and names the key. It also rejects two units that would write one file, and names both sources: give one of them a `name`. When the record already lists the file for one of the two, that unit keeps building and only the other is refused.

`outDir` is checked as it is written in the manifest. A symbolic link at that path is followed, so a project can link its generated directory to another place.

### Resolving `@proto.ui/core/authoring`

The compiler supplies its own declarations for `@proto.ui/core/authoring` when no tsconfig path mapping matches that specifier. A project writes no mapping for `pui build` or `pui dev`.

An editor that checks `.proto.ts` files with the project's tsconfig needs one entry, which the template has:

```json
{
  "compilerOptions": {
    "paths": {
      "@proto.ui/core/authoring": ["./node_modules/@proto.ui/compiler/prelude/authoring.d.ts"]
    }
  }
}
```

A tsconfig in scope that already maps the specifier, exactly or through a wildcard such as `@proto.ui/*`, owns its resolution. The mapping then has to lead to that same file, or the compiler reports the unit as unavailable.

## Commands

```sh
pui build [--root <dir>] [--config <file>]
pui dev   [--root <dir>] [--config <file>]
pui create <dir> [--template <name>]
```

`--root` defaults to the working directory and `--config` to `proto.config.ts` in the root. In this repository the command is `node packages/app/src/cli-entry.mjs`.

`pui build` compiles every unit once and prints one line per unit:

```text
built  src/prototypes/toggle.proto.ts -> src/generated/Toggle.ts (react, 182 ms)
```

`pui dev` builds, then recompiles the units whose source closure contains a changed file. A host's own watcher sees the regenerated file and reloads. In discovery mode a new `*.proto.ts` becomes a unit and a deleted one loses its output. `pui dev` stays up when a unit fails and stops on SIGINT, SIGTERM or SIGHUP.

`pui dev` also waits while the project has nothing to watch, and it picks up a directory that appears later. A unit that was refused its output file is built as soon as the other unit or the other file is gone, with no edit to its source. When the system refuses a watch, `pui dev` prints `error  Cannot watch <directory>` with the reason and keeps running.

| Exit status | Meaning |
| --- | --- |
| 0 | Every unit compiled |
| 1 | A unit failed to compile, or the host command failed |
| 2 | Compilation is unavailable: the compiler or a target does not cover the source yet, or an extern has no binding |
| 64 | Invalid invocation, manifest or `create` directory, including two units that claim one file and an output path that holds a file the tool did not write |

With several failures the status is 64 before 1 before 2.

## What a build guarantees

| Guarantee | How |
| --- | --- |
| A host watcher fires only for a real change | A write is one rename of a temporary file in the same directory, and equal bytes are left alone |
| A failure is loud and leaves the application running | The unit keeps its last output; the diagnostic carries `file:line:column` |
| The tool replaces and deletes only its own files | `<outDir>/.pui-outputs.json` records what it wrote. A stale output is deleted only when the record lists it, and a unit is refused when its output path holds a file the record does not list |
| A source is never overwritten | Every file is written directly in `outDir`, and a path that is a file of a unit's source closure is refused |

Commit `.pui-outputs.json` with the generated source. Without the record the tool adopts a file that already holds the bytes its unit would write. A file with any other content stays as it is and the unit is refused: move or delete the file, or give the unit a `name`.

## API

```ts
import { build, loadProject, watch } from '@proto.ui/app';

const project = await loadProject(root);
const { ok, units } = await build(project);
const watcher = await watch(project, { onEvent: (event) => console.log(event.type) });
await watcher.close();
```

`build` returns `ok` and one result per unit with its status, output, diagnostics and time. `watch` resolves after the first build and reports each recompile, failure and removal as a plain event object, so a caller awaits events and never polls. The command line is a thin shell over this API, and the exported types in [`src/index.ts`](../../packages/app/src/index.ts) are the reference.

A watch recompile costs one compiler Program for the unit, after the 40 ms quiet time that ends a burst of file events. The gpui target also starts the Rust generator for each compile.

## Next steps

1. **Manifest, build and watch.** Done.
2. **`pui create` templates.** Done for React with Vite. Vue 3 and GPUI follow.
3. **The host's own development process under `pui dev`.** Done through `host.dev`.
4. **The motivating applications move their units onto the manifest** as the 0.4 language reaches what they use. The [application scenarios](../compiler/application-consumers.md) name them.
5. **Application structure in the language**: screens, navigation and lists.
6. **Further native hosts.**

Run the checks with `corepack pnpm@10.32.1 test:app`.
