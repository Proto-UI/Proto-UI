# Creating and running an application

`pui create` writes a new application from a template, and `pui dev` builds its Prototypes and runs the host's own development server. An edit to a Prototype source reaches the open page without a reload. The [application layer](README.md) page holds the manifest and build reference, and the [decision notes](../../spec/decisions/D-APP-LAYER-0001.md) hold the reasons.

## Scope & Limits

- Two templates exist: `react-vite` and `vue-vite`, a React and a Vue 3 application served by Vite. Status is the checkout on 2026-12-03.
- `@proto.ui/app` and `@proto.ui/compiler` are not published. A new project links the checkout that created it by absolute path, so it runs on that machine only. It installs with pnpm: npm rejects the `link:` protocol.
- `pui` runs its TypeScript source directly and asks for Node 24, as this repository does. The checks here ran on Node 22.23.5.
- Linux ran the checks. macOS and Windows did not. Without `/proc` the host's processes are found through `ps`, which ran on Linux only, and on Windows stopping `pui dev` may leave the host command running.
- A process the host moved to a session of its own stays, such as a daemon or the browser a development server opens. Ending it is the host's part.
- The regenerated component is mounted anew after an edit, so its own state starts over. In React the application's state stays. Vue also creates the component that imports the generated file anew: state that component holds starts over, and state above it or in a store stays.
- `proto.config.ts` stays outside the application's options files. Both packages ship TypeScript source, and including the manifest would check the compiler with the application's options.
- The generated source and the compiler support files it imports are checked with the application's options. They need `strictNullChecks`, `allowImportingTsExtensions`, a library of ES2022 or later with DOM, and a resolution mode that reads package exports.
- The compiler has no accessibility declarations yet. The template's Toggle therefore carries its label and its state in the button's text, and the generated button has no pressed state.

## Start

```sh
node packages/app/src/cli-entry.mjs create ../my-app
cd ../my-app
pnpm install
pnpm dev
```

`pui create <dir> [--template <name>]` writes `react-vite`, or `vue-vite` when named, into a new or empty directory and refuses any other with exit status 64. A directory it cannot write also gives 64, and what the attempt wrote is removed. It installs nothing and compiles nothing. `pnpm dev` runs `pui dev`, which makes the first build and then starts Vite.

| File | Role |
| --- | --- |
| `proto.config.ts` | Manifest: target `react` or `vue3`, `project: 'tsconfig.app.json'` and `host.dev: 'vite'` |
| `src/prototypes/toggle.proto.ts` | A Prototype with a controlled and an uncontrolled mode |
| `src/generated/` | Host source that `pui` writes. Commit it with `.pui-outputs.json` |
| `src/App.tsx` and `src/main.tsx`, or `src/App.vue` and `src/main.ts`, with `src/app.css` | The application. It imports `./generated/Toggle.ts` and styles the class the Prototype names |
| `tsconfig.app.json` | Options for `src`, and the path that gives an editor the authoring declarations |
| `tsconfig.node.json` | Options for `vite.config.ts`, with Node's types |
| `tsconfig.json` | References the two files above, so `tsc -b`, or `vue-tsc -b` for Vue, checks both |
| `package.json` | Scripts `dev`, `build`, `check` and `preview`, with the exact versions the template was checked with |

The `check` script runs `pui build` and then the type check. The `build` script runs both and then `vite build`. The two templates hold the same Prototype source.

The options files follow the ones Vite's own React template generates: `verbatimModuleSyntax`, `moduleDetection`, the unused-code rules and `erasableSyntaxOnly`. `strict` is written out because TypeScript 5.9 does not default to it. The Vue template's `tsconfig.app.json` extends `@vue/tsconfig/tsconfig.dom.json`, as Vite's Vue template does.

React 19.2.6, Vue 3.5.31 and TypeScript 5.9.3 are the versions this repository's own checks run with; newer releases exist.

`vite.config.ts` resolves `react` and `react-dom` to the project's own copies. The generated source imports support files from the linked compiler, and without that setting a production bundle would hold the checkout's React next to the project's and fail in the page. The Vue template needs no such setting: the support files its generated source imports do not import Vue.

## The host process

`host.dev` in the manifest names the host's own development command. `pui dev` starts it after the first build, so the host finds the generated source.

A first build that fails starts the host too. An application that has generated source from an earlier build runs on it. One that has none shows the host's own error for the missing file until the source compiles, and then recovers without a restart.

| Rule | Behavior |
| --- | --- |
| How the command runs | Through the shell in the project root, with `node_modules/.bin` first on the path, as a package script runs. It shares the terminal and the process group of `pui dev` |
| `pui dev` receives SIGINT, SIGTERM or SIGHUP | It asks the shell, the command and every process they started to end, kills the ones still running after five seconds, then stops watching and exits 0 |
| A second signal while it waits | It kills those processes at once and exits 0 |
| A signal during the first build | The host is not started, and `pui dev` exits 0 after the build |
| The host ends by itself | `pui dev` ends what the command left running, stops watching and exits 0 when the host's status was 0 or the host was interrupted. Otherwise it prints the status and exits 1 |
| How the host's processes are found | By descent from the shell, and by a `PUI_HOST` variable that every process the host starts inherits. The variable finds a server whose command ended first, as a wrapper does at an interrupt |

An interrupt typed in the terminal reaches the host directly as well as through `pui dev`, so a host can receive SIGINT and then SIGTERM.

## Hot reload

`pui` adds no reload channel. It replaces the generated file in one rename and only when its bytes changed, and Vite's watcher does the rest.

A Chromium check holds this for the template. With `pui dev` running and the page open, a saved edit to `toggle.proto.ts` changes the labels of both Toggles. The page is not loaded again: a value set on `window` before the edit is still there, and the controlled Toggle still shows the state the application holds.

The uncontrolled Toggle starts over. Vite accepts the update at the module that imports the generated file, and React mounts the new component.

## Project settings and the Prototype compile

A Prototype compiles with the options file the manifest names as `project`, and without one with the nearest `tsconfig.json`. In an application that file is the host's. The template names `tsconfig.app.json`, so a Prototype resolves an import the way the editor does.

| In the options file | What the compiler does |
| --- | --- |
| `paths` and the other resolution settings | Uses them |
| Library, ambient types and strictness | Fixes them: its own prelude, no ambient types, strict checks |
| JSX and helper imports | Removes them. A Prototype has no JSX and emits nothing |
| Lint rules, optional type modes such as `exactOptionalPropertyTypes`, module modes such as `verbatimModuleSyntax` | Removes them. They are the host's rules for its own source |
| `preserveSymlinks`, `moduleSuffixes`, `traceResolution` | Removes them |
| An option the compiler's TypeScript does not know | Ignores it, so a host on a newer TypeScript still compiles |
| The catch-all path key `*` | Leaves the authoring declarations to the compiler. Any other key that matches the specifier owns it |

Run the checks with `PUI_CHROMIUM_EXECUTABLE=<chromium> corepack pnpm@10.32.1 test:app`.
