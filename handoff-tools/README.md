# Helpers of the 0.4 migration

Scratch scripts of the session that stopped on 1 January 2027. They are for reading and reuse, not for `main`. Paths such as `/home/user/wt/…` and the scratch directory are from that container; change them first.

- `rule04.mjs FILE…` rewrites 0.3 `def.rule({ when: (w) => …, intent })` and `def.feedback.style.use(…)` into the 0.4 form. It prints what you must declare or do by hand.
- `addsub.py family/part …` adds the Base `…/proto` subpaths to the manifests and path maps. Run it from the repository root.
- `cp.mjs` compiles given parts for all six targets. Copy it to `packages/compiler/test/` and run it from `packages/compiler`, for example with `shadcn/src/toast/root`.
- `quickgen.sh` regenerates presets, tokens, compiled parts, goldens and the GPUI fixture.
- `prepush.sh`, `cov.sh`, `prtests.sh`, `f7.sh` run the repository checks, the coverage of official parts, the compiler tests of a pull request, and all checks of a prototype step.
