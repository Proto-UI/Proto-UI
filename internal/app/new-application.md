# Creating and running an application

`pui create` writes a new application from a template, and `pui dev` builds its Prototypes and runs the host's own development server. An edit to a Prototype source reaches the open page without a reload. The [application layer](README.md) page holds the manifest and build reference, and the [decision notes](../../spec/decisions/D-APP-LAYER-0001.md) hold the reasons.

## Scope & Limits

- One template exists: `react-vite`, a React application served by Vite. Status is the checkout on 2026-12-02.
- `@proto.ui/app` and `@proto.ui/compiler` are not published. A new project links the checkout that created it by absolute path, so it runs on that machine only.
- Linux ran the checks. macOS and Windows did not. Without `/proc` the host's processes are found through `ps`, which ran on Linux only, and on Windows stopping `pui dev` may leave the host command running.
- A process the host detached from itself, such as a daemon, is not found and stays.
- The regenerated component is mounted anew after an edit, so its own state starts over. State the application holds stays.
- `proto.config.ts` stays outside the application's `tsconfig.json`. Both packages ship TypeScript source, and including the manifest would check the compiler with the application's options.

## Start

```sh
node packages/app/src/cli-entry.mjs create ../my-app
cd ../my-app
pnpm install
pnpm dev
```

`pui create <dir> [--template react-vite]` writes into a new or empty directory and refuses any other with exit status 64. A directory it cannot write also gives 64, and what the attempt wrote is removed. It installs nothing and compiles nothing. `pnpm dev` runs `pui dev`, which makes the first build and then starts Vite.

| File | Role |
| --- | --- |
| `proto.config.ts` | Manifest: target `react` and `host.dev: 'vite'` |
| `src/prototypes/toggle.proto.ts` | A Prototype with a controlled and an uncontrolled mode |
| `src/generated/` | Host source that `pui` writes. Commit it with `.pui-outputs.json` |
| `src/App.tsx`, `src/main.tsx`, `src/app.css` | The application. It imports `./generated/Toggle.ts` and styles the class the Prototype names |
| `tsconfig.json` | The application's options, and the path that gives an editor the authoring declarations |
| `package.json` | Scripts `dev`, `build` and `check`, with the exact versions the template was checked with |

The `build` script runs `pui build` and then `vite build`. The `check` script runs `pui build` and then `tsc --noEmit`.

`vite.config.ts` resolves `react` and `react-dom` to the project's own copies. The generated source imports support files from the linked compiler, and without that setting a production bundle would hold the checkout's React next to the project's and fail in the page.

## The host process

`host.dev` in the manifest names the host's own development command. `pui dev` starts it after the first build, so the host finds the generated source.

A first build that fails starts the host too. An application that has generated source from an earlier build runs on it. One that has none shows the host's own error for the missing file until the source compiles, and then recovers without a restart.

| Rule | Behavior |
| --- | --- |
| How the command runs | Through the shell in the project root, with `node_modules/.bin` first on the path, as a package script runs. It shares the terminal and the process group of `pui dev` |
| `pui dev` receives SIGINT, SIGTERM or SIGHUP | It asks the shell, the command and every process they started to end, kills the ones still running after five seconds, then stops watching and exits 0 |
| A second signal while it waits | It kills those processes at once and exits 0 |
| A signal during the first build | The host is not started, and `pui dev` exits 0 after the build |
| The host ends by itself | `pui dev` stops watching and exits 0 when the host's status was 0 or the host was interrupted. Otherwise it prints the status and exits 1 |

An interrupt typed in the terminal reaches the host directly as well as through `pui dev`, so a host can receive SIGINT and then SIGTERM.

## Hot reload

`pui` adds no reload channel. It replaces the generated file in one rename and only when its bytes changed, and Vite's watcher does the rest.

A Chromium check holds this for the template. With `pui dev` running and the page open, a saved edit to `toggle.proto.ts` changes the labels of both Toggles. The page is not loaded again: a value set on `window` before the edit is still there, and the controlled Toggle still shows the state the application holds.

The uncontrolled Toggle starts over. Vite accepts the update at the module that imports the generated file, and React mounts the new component.

## Project settings and the Prototype compile

A Prototype compiles with the nearest `tsconfig.json`, which in an application is the host's. The compiler takes `paths` and other resolution settings from it and fixes everything that would change what a Prototype means: no standard library beyond its prelude, no ambient types, strict checks, and no JSX or helper imports. A host's `"jsx": "react-jsx"` therefore does not reach the compile.

Run the checks with `PUI_CHROMIUM_EXECUTABLE=<chromium> corepack pnpm@10.32.1 test:app`.
