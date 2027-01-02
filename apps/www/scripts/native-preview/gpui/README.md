# GPUI browser preview

The Proto UI compiler emits the official Liquid Glass Button and Toggle into one GPUI WebAssembly bundle. The iframe loads the Wasm module alongside the JavaScript bindings when the reader selects GPUI. It mounts only the requested component. The generated Rust handles input, selection and accessibility semantics. The host supplies the slot text, a 96 × 48 CSS pixel layout, theme tokens, a scene image and browser preferences. GPUI Web owns the canvas and draws through WebGPU or WebGL2.

## Build and serve

From the repository root, use Node.js 24 and the Rust version in `rust-toolchain.toml`. The `wasm-bindgen` CLI must match the crate version in this preview's manifest.

```sh
corepack pnpm@10.32.1 install --frozen-lockfile
rustup toolchain install 1.100.1 --profile minimal --target wasm32-unknown-unknown
cargo +1.100.1 install --locked --version 0.2.128 wasm-bindgen-cli
node apps/www/scripts/native-preview/gpui/build.mjs
python3 -m http.server 4173 --bind 127.0.0.1 --directory apps/www/public
```

Open the standalone [Button](http://127.0.0.1:4173/native-preview/gpui/index.html?component=button) or [Toggle](http://127.0.0.1:4173/native-preview/gpui/index.html) preview. The build uses a private Cargo workspace seeded from `native/gpui/Cargo.lock`. Set `CARGO_TARGET_DIR` to reuse a build cache or `CARGO_BUILD_JOBS` to limit parallelism. Use the default release build for measurements. The optional `--debug` build includes verbose graphics logging and a much larger module.

For deployment, run the native build before Astro in a trusted build job. The combined `corepack pnpm@10.32.1 --filter apps-www build:with-native` command also requires Flutter. Keep the generated `apps/www/public/native-preview/gpui/` directory out of Git. Publish `index.html`, `preview.js`, `preview_bg.wasm`, `components.json` and `licenses.txt` together on the website's origin. Serve the Wasm file as `application/wasm`. The single-threaded backend runs without shared-memory workers.

## Verify the host

- Open the preview with `?glass=full`. Inspect `document.documentElement.dataset.material` for the result of the component's GPUI paint report. A successful optical pass reads `glass`. The source is the scene image inside the iframe. The lens cannot sample the parent document.
- Click **Share** on Button or **Bold** on Toggle. Try Space and Enter while focused. Each Button activation emits one `activate` message. Each Toggle activation emits one `change` message containing the new `pressed` value.
- The same-origin parent receives `proto-ui:native-preview` messages for `ready` after the first nonempty paint, `material` after a selection or preference change, and `error` on startup failures. Every message identifies the requested `component` as `button` or `toggle`.
- Try `?component=button&quality=balanced&adaptive=on` or send `{ type: 'proto-ui:native-settings', glass: 'full', quality: 'balanced', adaptive: 'on' }` from the same-origin parent. Quality sets the optical sampling density (`full`, `balanced`, `economy`) and caps automatic adjustments. The label and hit area keep their original size. Omitting these fields resets to fixed `full` (`adaptive=off`).
- Send `{ type: 'proto-ui:native-settings', glass: 'off' }` from the same-origin parent. The material should report `preference: reduced-transparency` and selection should persist. Restore `full` and check the painted background again. GPUI Web controls device scale, so `light` and `full` use the same device scale. Reduced transparency, increased contrast and forced colors retain the opaque fallback.
- For a 2× Chromium check, set both the launch argument `--force-device-scale-factor=2` and the Playwright context option `deviceScaleFactor: 2`. Confirm a 480 × 220 CSS pixel iframe has a 960 × 440 backing surface. Emulating only the JavaScript scale can disagree with the physical size Chromium reports through `ResizeObserver`.
- The compiler warns that the held-button size animation is unavailable on GPUI. The material is rendered at rest. GPUI redraws on demand, so browser animation-frame intervals measure scheduling responsiveness and do not count GPUI paints.

## Attribution

The module embeds the [unmodified Geist variable font](../../../src/styles/assets/font/geist/README.md) under SIL OFL 1.1. The generated `licenses.txt` includes the font license, Proto UI's MIT license, the Cargo package inventory and license files supplied by registry crates, including the GPUI Apache 2.0 text. The inventory also covers build dependencies.
