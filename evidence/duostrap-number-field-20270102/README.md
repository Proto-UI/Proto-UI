# WC Number Field: integration fixture (not shipped as a website change in #3858)

The screenshot and browser probe use the existing English Duostrap Number Field documentation page and synthetic numbers only. Use the ordinary project toolchain and existing project-approved browser. No credentials, external HTTP, or remote service required.

1. Check out the Duostrap form candidate `6a9fd52feb8272752faff6639479a12095710b1f` (original #3613). Apply `number-field-admission.patch` from this folder. This four-file fixture borrows the owner-aware WC entry boundary from Glass #3622 `acd7544763d410f0dc5161e86d0286fc8c60bd36`, admits Duostrap only, and includes the shared fix from #3858 `9ae8dc43d9f4c45220035a120639112ff97a3002`.
2. In `apps/www`, run the standard WC output generator (`node --import tsx scripts/generate-compiled-components.mjs`) and generate the site's styles (`node scripts/generate-cli-init-docs.mjs --website-styles && node --import tsx scripts/generate-website-prototype-tokens.mjs`). Start the ordinary Astro development server on a loopback-only port with `ASTRO_TELEMETRY_DISABLED=1`.
3. Run `check-doc.cjs` with `PREVIEW_PORT` set to that port, `CHROME_PATH` pointing at an approved sandbox-capable Chromium, `PLAYWRIGHT_CORE` pointing at the installed Playwright, and optionally `PROOF_OUTPUT` for a screenshot. The test forbids non-local HTTP(S) requests and service workers.

Checks: five distinct, actually requested WC virtual modules with one live host each; true quantity/input values 12→47→48→47→48→47, stable input node, no JS page errors. This is not a production deployment, a source-code editor, or framework/native parity evidence.
