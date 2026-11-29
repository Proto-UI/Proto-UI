# Documentation diagram design

Use diagrams to clarify relationships faster than prose—never to fill a visual quota. Both hand-drawn and geometric styles are valid when legible and true to the technical subject.

## Scope & Limits

- Applies to documentation illustrations and whitepaper figures under `apps/www/`.
- Static illustrations remain document surfaces; interactive preview dialogs follow their own component and accessibility specs.
- Local SVG rasterization checks layout only; verify final rendering in real browsers across locales and light/dark themes.

## Establish meaning before style

1. **Locate the source:** Identify the editable drawing or generator, live references, locale variants, and theme behavior before editing.
2. **List the semantic facts:** Write down the reader's question, governing `spec/**` entities, nodes, owners, edge directions, and ordering constraints.
3. **Match topology to the question:** Use a relation map for channels, a sequence for order, a comparison for aligned conditions, and enclosure for ownership.

## Keep structure clear

- Give each node a short identity or action label; keep prose explanations in captions or surrounding text.
- Separate owners with whitespace and avoid crossing edges or ambiguous joins.
- Reinforce distinctions with geometry and text—never rely on color alone.
- Prefer editable SVG or code generators for technical figures. Preserve font and asset licenses and verify localized glyphs.

## Inspect and capture whitepaper figures

Inspect candidates at article width and full-size preview in light and dark themes across locales. Verify labels, arrow directions, clipping, contrast, and accessible descriptions.

To run local captures across the five whitepaper profiles (`switch-activation`, `evolution-feedback`, `conditional-consistency`, `component-anatomy`, `information-flow-model`), set `CANDIDATE_SHA=$(git rev-parse HEAD)`, `CHROME_PATH`, and `DIAGRAM_EVIDENCE_DIR` outside the worktree:

```sh
node --test scripts/docs/test/generated-whitepaper-diagrams.test.mjs scripts/docs/test/whitepaper-diagram-evidence-profiles.test.mjs scripts/docs/test/whitepaper-diagram-evidence-receipts.test.mjs scripts/docs/test/whitepaper-diagram-build.test.mjs
node apps/www/scripts/whitepaper-diagram-build.mjs begin-build
corepack pnpm@10.32.1 --filter apps-www build
node apps/www/scripts/whitepaper-diagram-build.mjs finish-build
DIAGRAM_EVIDENCE_FIGURE=switch-activation node apps/www/scripts/capture-whitepaper-diagram-evidence.mjs
DIAGRAM_EVIDENCE_FIGURE=evolution-feedback node apps/www/scripts/capture-whitepaper-diagram-evidence.mjs
DIAGRAM_EVIDENCE_FIGURE=conditional-consistency node apps/www/scripts/capture-whitepaper-diagram-evidence.mjs
DIAGRAM_EVIDENCE_FIGURE=component-anatomy node apps/www/scripts/capture-whitepaper-diagram-evidence.mjs
DIAGRAM_EVIDENCE_FIGURE=information-flow-model node apps/www/scripts/capture-whitepaper-diagram-evidence.mjs
node apps/www/scripts/check-whitepaper-diagram-evidence.mjs
```

## Asset safety

Static SVGs can carry scripts, event attributes, or external references if opened as active documents. Keep static figures embedded as images and follow existing asset policies.
