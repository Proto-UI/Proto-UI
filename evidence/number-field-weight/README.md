# A checked Liquid Glass Number Field edit in Chromium

This is **an isolated experiment, not an online source editor or a release**. Family: Proto-UI #3622 at `22c48439e1bd7867266770ca8a2858c995359ddd`. Browser compiler: #3826 at `b5965e3075570f126d389d78912232d0d57d92e6`. Their clean projected merge tree is `cfeba5f6e4c050eb6efd09c563fdbc2aae6ed0c4`.

Use Node 24, the family checkout's locked pnpm workspace dependencies, and Chromium 145. The test reads the real source files from the named checkouts, recreates all five checked inputs in one frontend program, compiles the five components and their five shared modules twice in Chromium, and verifies byte parity with the independent Node standard emitter. Its editor accepts exactly two enumerated weight tokens; no author TypeScript from the browser executes. After parity checks, the test harness bundles each **fresh Chromium-emitted** graph with the workspace compiler's support modules and mounts it on a private loopback page with minimal weight CSS. Web requests to other origins are refused. Those final bundling steps belong to the **test harness**, not to the website or browser compiler.

```sh
LIQUID_GLASS_REPO=/path/to/family-checkout COMPILER_REPO=/path/to/compiler-checkout \\
  CHROME_PATH=/path/to/chrome-headless-shell EVIDENCE_OUTPUT=/path/to/new-output \\
  node prove-number-field-weight.mjs
```

Only the Label output changed. The CSS computed weights in the two genuine products were 500 and 700. Input 46 and click + produced public value 47 in both. See `chromium.log`, `medium.png` and `bold.png`. The screenshots deliberately show the isolated probe, not the official website. The independent full official-site evidence at `../liquid-glass-number-field.png` is for the original compiled WC demo only.
