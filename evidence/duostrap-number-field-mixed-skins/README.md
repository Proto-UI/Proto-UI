# Duostrap × Liquid Glass Number Field

A skin change by itself is not an engine incompatibility. With the two candidate registrations combined, either skin can own a physical input, label and buttons authored by the other skin. If an actually unregistered part appears, *that whole owner* falls back to the Adapter. We did not add a blanket skin-name restriction.

## Results

- A narrow real Chromium probe compiled ten authored parts with the website’s per-component, relative source identity and single-user declaration sharing. Four arrangements (D→D, G→G, D→G, G→D) passed label association, physical typing, both step buttons, ArrowUp, Enter, the maximum, isolation between fields and input node identity. Four shared declarations are byte-identical across the families. An early draft waited on the disabled increment *after* reaching maximum; the real bound test uses ArrowUp at the maximum instead of forcing an impossible click.
- The existing English Astro route `/en/ui-libraries/duostrap/number-field/` was also run with a test-only mixed hero. Group one, D root + G parts: 10→11→10. Group two, G root + D parts: 11→12→11. Group three has one not-yet-admitted Base label: the entire D root and all its G children **actually mounted on the Adapter**, 12→13→12. The groups coexisted; no value leaked or physical editor was replaced. Actual requests loaded all ten eligible virtuals; browser page errors and blocked external requests: zero. `website.json` records the actual DOM tag names, not just the declared routing plan.
- No production routing change, no public deploy, no promise that unrelated cross-skin protocols interoperate. The extra admissions and mixed demo exist only in the controlled fixture. The test overlay restored all eleven paths afterward.

## Reproduce only in disposable, isolated local worktrees

1. Prepare the Duostrap product at `6a9fd52feb8272752faff6639479a12095710b1f` plus the [previous minimal Number Field admission patch](https://github.com/Proto-UI/Proto-UI/blob/0b76af10ed733b07fdf35be687c453067e08b070/evidence/duostrap-number-field-20270102/number-field-admission.patch), build the website CSS and generate the three admitted WC registry/type files, using that fixture's instructions. Prepare Liquid Glass at [#3622](https://github.com/Proto-UI/Proto-UI/pull/3622) `acd7544763d410f0dc5161e86d0286fc8c60bd36`. Use their normal workspace-pinned dependencies / Node 24, with an approved Chromium headless shell.
2. Copy this directory's three dot-prefixed scripts into the **disposable Duostrap checkout root**. Set `GLASS_TREE` (absolute path to the second checkout), `PUI_PROOF_DIR` (an existing scratch dir), `CHROME_PATH`, and `PREVIEW_PORT` (an available loopback port). These are integration proof inputs, not production environment variables.
3. From that root run `node --import tsx .duostrap-cross-skin-number.mjs` and then `python3 .duostrap-cross-page-runner.py`. The first creates a small compiler-test scratch directory. The second exercises this exact existing page/renderer, using only a test-time union of the previously produced registries and the seven Glass source paths needed by those parts. It starts one local Astro and restores overlays on exit. Do not run it on a developer's working checkout or a deployed server.

![Two mixed compiled owners and one whole-owner fallback on the same existing docs hero](./mixed-hero.png)
