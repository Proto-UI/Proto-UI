# GPUI browser preview

The Proto UI compiler emits the parts of the website's demos into one GPUI WebAssembly bundle. [How a demo becomes native](../../../README.md#how-a-demo-becomes-native) describes the steps. The engine mounts the demo that `?demo=` names. The compiled parts handle input, selection and accessibility semantics. GPUI Web owns the canvas and draws through WebGPU or WebGL2.

## Build and serve

From the repository root, use Node.js 24 and the Rust version in `rust-toolchain.toml`. The `wasm-bindgen` CLI must match the crate version in this preview's manifest.

```sh
corepack pnpm@10.32.1 install --frozen-lockfile
rustup toolchain install 1.100.1 --profile minimal --target wasm32-unknown-unknown
cargo +1.100.1 install --locked --version 0.2.128 wasm-bindgen-cli
node --import tsx apps/www/scripts/native-preview/gpui/build.mjs
python3 -m http.server 4173 --bind 127.0.0.1 --directory apps/www/public
```

Open the standalone [Button](http://127.0.0.1:4173/native-preview/gpui/index.html?demo=demo-liquid-glass-button-targets) or [Toggle](http://127.0.0.1:4173/native-preview/gpui/index.html?demo=demo-liquid-glass-toggle-targets) preview. The build uses a private Cargo workspace seeded from `native/gpui/Cargo.lock`. Set `CARGO_TARGET_DIR` to reuse a build cache or `CARGO_BUILD_JOBS` to limit parallelism. Use the default release build for measurements. The optional `--debug` build includes verbose graphics logging and a much larger module.

For deployment, run the native build before Astro in a trusted build job. The combined `corepack pnpm@10.32.1 --filter apps-www build:with-native` command also requires Flutter. Keep the generated `apps/www/public/native-preview/gpui/` directory out of Git. Publish the whole directory on the website's origin. Serve the Wasm file as `application/wasm`. The single-threaded backend runs without shared-memory workers.

## Verify the host

- Open the preview with `?glass=full`. Inspect `document.documentElement.dataset.material` for the result of the component's GPUI paint report. A successful optical pass reads `glass`. The source is the scene image inside the iframe. The lens cannot sample the parent document.
- Click **Share** on Button or **Bold** on Toggle. Try Space and Enter while focused. Each activation emits one `signal` message with the name and the detail of the signal.
- `ready` follows the first nonempty paint, and `material` each change of a preference or of the frame's size.
- Send `{ type: 'proto-ui:native-settings', glass: 'off' }` from the same-origin parent. The material should report `preference: reduced-transparency` and selection should persist. Restore `full` and check the painted background again. GPUI Web controls device scale, so `light` uses the same resolution as `full`. Reduced transparency, increased contrast and forced colors retain the opaque fallback.
- For a 2× Chromium check, set both the launch argument `--force-device-scale-factor=2` and the Playwright context option `deviceScaleFactor: 2`. Confirm a 480 × 220 CSS pixel iframe has a 960 × 440 backing surface. Emulating only the JavaScript scale can disagree with the physical size Chromium reports through `ResizeObserver`.
- The compiler warns that the held-button size animation is unavailable on GPUI. The material is rendered at rest. GPUI redraws on demand, so browser animation-frame intervals measure scheduling responsiveness and do not count GPUI paints.

## Attribution

The module embeds the fonts of the libraries, all under SIL OFL 1.1: [Geist](../../../src/styles/assets/font/geist/README.md), [Geist Mono](../../../src/styles/assets/font/geist-mono/README.md), [Space Mono](../../../src/styles/assets/font/space-mono/README.md), [DM Sans](../../../src/styles/assets/font/dm-sans/README.md) and [Inter](../../../src/styles/assets/font/inter/README.md). The generated `licenses.txt` includes the font license, Proto UI's MIT license, the Cargo package inventory and license files supplied by registry crates, including the GPUI Apache 2.0 text. The inventory also covers build dependencies. GPUI draws a variable font in its default weight only, so `weights.py` derives from each variable font one file for each weight in `fonts/`, with fontTools 4.69.1. They hold the Latin letters of the website, and an optical size of 14 px where the font has one.
