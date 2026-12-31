# Proto UI Website

This app contains the Proto UI documentation site, whitepaper, examples, and live prototype previews.

It is built with Astro and Starlight, but the app is not a generic Starlight starter. Its job is to explain Proto UI as an interaction protocol and show how the current prototype libraries can be rendered through React, Vue, and Web Component adapters.

## Project Structure

```txt
apps/www/
├── src/content/docs/        # bilingual docs, specifications, whitepaper, and demos
├── src/components/          # site components and prototype preview infrastructure
├── src/styles/              # generated Proto UI tokens, shadcn theme, and global styles
├── scripts/                 # docs-side generation helpers
└── astro.config.mjs
```

## Commands

Run commands from the repository root:

| Command                        | Action                                   |
| :----------------------------- | :--------------------------------------- |
| `pnpm -w docs:dev`             | Start the docs dev server                |
| `pnpm -w docs:build`           | Build the production docs site           |
| `pnpm -w docs:preview`         | Preview a production build               |
| `pnpm --filter apps-www check` | Run Astro type and content checks        |
| `pnpm --filter apps-www astro` | Run Astro/Starlight maintenance commands |

## Content Notes

- English docs live under `src/content/docs/en/`.
- Chinese docs live under `src/content/docs/zh-cn/`.
- Prototype demos are registered through `src/components/PrototypePreviewer/` and run across all four Web adapters (`wc`, `react`, `vue`, `vue2`).
- Generated CSS token files in `src/styles/` should be regenerated through package scripts instead of edited by hand.
- The homepage gallery renders seventeen interactive examples across `shadcn`, `brutalist`, and `duostrap` in light and dark themes.
- Website surface styling follows each active design family rather than forcing uniform borders across projections.

## Browser previews of compiler targets

The English and Chinese Liquid Glass Button and Toggle pages include a comparison at `#wasm-preview` when the publisher supplies the corresponding local assets. The four Web tabs retain the site's adapter preference. Flutter and GPUI are local choices for each comparison. Switching targets resets the control, and changing transparency keeps the active control mounted.

Use Node.js 24, the repository's pnpm version, [the pinned GPUI tools](scripts/native-preview/gpui/README.md) and a Flutter SDK with Web artifacts (tested with 3.50.4). Set `FLUTTER_ROOT` to the SDK directory. Run these commands from the repository root.

```sh
corepack pnpm@10.32.1 install --frozen-lockfile
"$FLUTTER_ROOT/bin/flutter" precache --web
corepack pnpm@10.32.1 --filter apps-www build:with-native
python3 -m http.server 4321 --bind 127.0.0.1 --directory apps/www/dist
```

The native build prepares compiler dependencies, builds one engine per target and stages it in the ignored `apps/www/public/native-preview/` directory. An engine holds every website demo that its target can draw. `?demo=<id>` chooses one. `PUI_NATIVE_DEMOS` takes a comma-separated list of ids for a smaller build. A separate static build job can restore that directory from the same revision before running the regular website build. Publish the complete `dist` directory including the notices. Use the same origin and serve `.wasm` with `application/wasm`. A clean Web-only build omits the native tabs and requires neither SDK.

### How a demo becomes native

The build reads the same `*.demo.ts` file as the Web previews. It never knows a component by name. The demo stands in the same stage as on the Web: centered, with the padding of the preview surface and the font of its library.

1. `catalog.mjs` runs the demo file and finds the source of each part it names.
2. `compile.mjs` compiles the parts with the Proto UI compiler. Parts that share a Context share a module.
3. `plan.mjs` checks each node, property and token of the demo against the target. The style tokens go through `@proto.ui/compiler/native-style`, which turns them into typed records for one theme. The classes of a demo take the same way: `styles.mjs` reads their rules from Tailwind with the site's own configuration, and gives them names that start with `~`. A `sm:` or `md:` class applies from its width of the page around the frame. The global rules of the demo pages in `DraftProjectionStyle.astro` become tokens too and win over every class.
4. `flutter/print.mjs` and `gpui/print.mjs` print the tree as Dart and Rust.
5. `host.ts` runs in the page of the frame. It paints the picture behind the demo, sends the preferences to the engine and runs the demo's own `setup()` through `bridge.ts`. The bridge serves `api.setProps`, `refs.<box>.textContent` and the language of the document.

A demo that needs anything else is left out with the reason. This includes an absolute box whose parent is not positioned: CSS places it in a box farther out, and a native container places only its own children. A Flutter block keeps the margins of its first and last child inside, so a demo whose margin would leave the block is left out too. GPUI draws an inline box only when it is the one text of a block, and it has no transform: a box moves by its insets, so one that also has a place of its own is left out. Each engine has a `demos.json` with one entry for each demo that it was asked to hold: `true`, or the reason, which is the compiler's own diagnostic where there is one. `nativeTargetsFor(demoId)` in `built-targets.ts` returns this state for both targets, also when the engine or the entry is missing.

The page that holds the frame receives `proto-ui:native-preview` messages with `target`, `demo` and `event`: `ready` after the first frame, `error` with a `message`, `material` with the outcome of the glass, and `signal` with `part`, `name` and `detail` for each signal of each part.

### How the website gets the engines

The website host has neither Flutter nor Rust. `scripts/native-preview/engines.json` names one archive with its SHA-256, and `apps-www build` gets it through `engines.mjs fetch`. An archive with another hash stops the build. While `url` is `null`, or when `public/native-preview` already exists, nothing is downloaded. Without engines the previews list no native target.

To publish engines:

1. Run the workflow **Native previews build** on the revision. It publishes nothing. It keeps `native-previews.tar.gz` for 14 days as an artifact and prints the SHA-256 in its summary.
2. An owner attaches that file to a release. It is a public download.
3. Put the address and the SHA-256 in `engines.json` through a pull request.

`node apps/www/scripts/native-preview/engines.mjs pack <file>` makes the same archive from local engines.

With the server running, use Playwright's Chromium or set `PUI_CHROMIUM_EXECUTABLE` to your Chromium executable.

```sh
node apps/www/scripts/native-preview/verify.mjs http://127.0.0.1:4321
```

The smoke test opens the four-column homepage, checks its painted bounds and follows the native preview link. It checks zero native downloads on Web mount, engine-specific Wasm bytes, the first rendered frame, material changes, pointer and keyboard input, a narrow viewport and disposal. It then opens Button in Chinese in the same browser context and checks repeat engine startup, the activations, the count that the demo shows and material switching. The preloads live inside the engine documents, so Web previews never request the binaries. Set `PUI_SWIFTSHADER=1` for software rendering. A server with compression enabled is required to measure transfer savings. The picture in the frame supplies the image sampled by the glass material. Neither engine reads pixels from the surrounding document. It covers the frame at one scale. Flutter uses its fragment shader with Skwasm and requires WasmGC. GPUI Web uses WebGPU or WebGL2 and currently lacks held-button size animation. Test sustained frame rates on a physical high-refresh display with hardware acceleration.

## Check Shadcn preview profiles

Serve either website build over HTTP and run `node apps/www/scripts/verify-preview-profiles.mjs http://127.0.0.1:4321`. The check changes the preset from both the toolbar and the Tabs example in each Web framework. It selects Password, tabs into its panel and sends two consecutive shortcuts through the browser. The panel must retain focus, and the selection, example status, visible source and copy text must agree.

## Vercel builds

Automatic Git deployments are limited to `main` and branches under `preview/`. Push the revision you want to share to a dedicated branch such as `preview/tabs`. Ordinary working branches still run pull request checks. Use `corepack pnpm@10.32.1 --filter apps-www build` for a local production build.

Before installation, `scripts/build/ignore-vercel-build.mjs` compares the proposed tree with the branch's last successful deployment. Changes confined to listed test, governance and CI paths skip the build. Missing history, errors, new paths and changes to any website or compiler source keep the build enabled. The filtered, frozen install includes the root tools, website workspace and CLI needed for real init extraction.
