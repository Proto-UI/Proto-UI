# React authored retirement candidate evidence

Product commit: 275afc16299882104ad7aef7753906b6eb1d5b58 (Draft, not ready/merged). Test baseline 990f8cb99512aea8d5bc747df6ca5fdbc904ee66; publication base 6cf9a4e3dc5c75348b5f67c975220bbaa945a4d4 adds only the Base Select source/test changes. Every old product/test/golden blob in this Draft is identical on both bases.

- Direct React StrictMode/SSR/stale publication fixture: positive control 4 warnings, corrected 0; 2 new tests pass within existing 10/10 layer lifecycle suite.
- Existing React native-controls, native-presence, React AST, Tabs teardown with original negative controls, actual Chromium / Activity / SSR / SDK check: 21/21. No lowered assertions. Exact fixtures and preexisting installed SDK dependencies used.
- Matched Duostrap Select React19 default and retain real consumer: 46→0 and 46→0, all behavior assertions, other errors and external requests 0. [Public consumer evidence](https://github.com/Proto-UI/Proto-UI/blob/90934e9af1fdb2ccb59235da61b2dcac9582a707/evidence/duostrap-select-retained-authoring/react-cleanup-results.json).
- Existing Shadcn Card exact budget suite: 1/1, raw, gzip and multipart metrics unchanged. React including support gz 4933 bytes, budget 4934 bytes.
- Actual golden harness: 11 selected IR programs from exact 354-IR inventory, 77 real outputs; 10 React source changes, every other emitted output byte-identical. The included changes.json records old/new blob IDs, not hand-rewritten snapshots.

**Website generation is pending:** website-react-regeneration-candidates.tsv contains 239 exact base blobs whose generated React modules contain teardown markers. All existing 858 React .mjs files were checked against their exact 990f8cb9 Git blobs; this list is an upper-impact inventory, not a claim that all 239 will change. Run the real complete-source website framework generator once on the exact new candidate, compare output, retain legitimate changes only, and complete the normal repository acceptance gates before Ready.
