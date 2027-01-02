# Duostrap Resizable: bounded browser editing proof

The actual Root, Panel and Handle are jointly compiled. Editing only the Root font from sans to monospace changes its visible computed font and its nested panel’s inherited font. The separator remains keyboard-operable. A rejected token leaves the focused separator, value (26), visible frame and last successful publication untouched. Reset restores the original font and the same original separator, including the earlier keyboard adjustment.

**Not a production editor.** This isolated WC fixture permits exactly two style tokens and displays only two reviewed static snapshots. No visitor-provided JavaScript or generated text is evaluated by the preview. The watcher verifies a current immutable publication lease and exact output digest before showing either registered snapshot. Keeping the two mounted frames is a choice made by this test host, not a guarantee of the current public website or of the shared editor alone. No deploy, arbitrary TypeScript editing, React, Vue, Flutter or GPUI claim.

## Source pins

- Family source: main `18c13a4aa1da719d132a0a7e2e431abcaddee458` (after #3811). Official authored files: `packages/prototypes/duostrap/src/resizable/root.proto.ts` @ `ce9b465c0b2e7812ca0789930f48a36cb9f541f7`; `packages/prototypes/duostrap/src/resizable/panel.proto.ts` @ `93571f3078f97d29d47cab80f7791ddeea74d3d5`; `packages/prototypes/duostrap/src/resizable/handle.proto.ts` @ `541fd1734cab0d889b93c827abb93b605e0d6258`.
- Shared editor and browser compiler: [#3848](https://github.com/Proto-UI/Proto-UI/pull/3848) `8101239b5b081393a528d5d845f1e027b2e35ccd` stacked on [#3846](https://github.com/Proto-UI/Proto-UI/pull/3846). Verified controlling blobs: `apps/www/src/components/PrototypePreviewer/checked-style-editor.ts` @ `4342858bda36f7b045f3a6bc1ce70be5b3923347`; `packages/compiler/src/browser.ts` @ `8288c0cd6efa0af135cb31bb5697d4ef8e52f8aa`. These were candidate APIs when measured, not an already-shipped editor.
- Inputs: one rule (`rule_style:180`), three official components, two shared declarations per part, two emitted shared modules. The shared modules and other two component outputs must remain byte-identical. The semantic compiler checks the exact difference in the Root output, unchanged original IR, rejected non-allowlisted choice, invalidated lease, preserved successful publication, and exact restoration.
- Test context: Node 24, workspace-pinned dependencies, installed Playwright Chromium headless shell; Chromium sandbox enabled, service workers blocked, all requests served from an in-memory loopback allowlist (unrecognized requests aborted). Only the WC backend chunk was fetched after the first explicit compile; none of the five other targets were loaded.

## Replay

Use authorized, dependency-installed working copies for the two source pins above. Put these three scripts together, then set absolute paths:

```sh
export PUI_FAMILY_TREE=/path/to/proto-ui-family
export PUI_EDITOR_TREE=/path/to/proto-ui-editor
export PUI_PROOF_DIR="$(mktemp -d)"
export CHROME_PATH=/path/to/chrome-headless-shell
export PROOF_SCRIPTS=/absolute/path/to/this/evidence/directory
cd "$PUI_FAMILY_TREE"
node --import tsx "$PROOF_SCRIPTS/01-produce-ir.mjs"
node "$PROOF_SCRIPTS/02-compile-choices.mjs"
node "$PROOF_SCRIPTS/03-mount-reviewed-views.mjs"
```

The first command should use `node --import tsx`: the tsx CLI attempted to open an unnecessary IPC socket in the restricted test environment. Scripts only write to the designated scratch directory. The transient checked IR may carry absolute paths: do not publish it. Stage 2 emits two bounded outputs; stage 3 resolves reviewed package support modules, prepares the two static pages, and serves only those pages while separately validating a fresh browser compilation. `live-session.json` records observed identities/styles/values. The two screenshots illustrate the font choices; unlike the live assertions, images alone do not establish focus or identity.

![Original font](./reviewed-original.png)

![Edited font preserved after an invalid selection](./reviewed-rejected.png)
