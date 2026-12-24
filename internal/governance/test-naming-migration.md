# Test naming migration

One-time mapping from retired campaign or bucket test filenames to behavior-based names. Machine-readable authority: [`scripts/test/test-classification.json`](../../scripts/test/test-classification.json), checked by `corepack pnpm@10.32.1 -s check:test-classification` and `scripts/test/test-classification.test.mjs`.

Migrated test files: 90. Split gate: any test with more than three strong domain harness signals is rejected by `multi-domain-test-split-required`.

| Old path | New path | Category |
| --- | --- | --- |
| `apps/workspace/test/graph-panel-regressions.test.ts` | `apps/workspace/test/graph-panel-edge-hover.test.ts` | behavior |
| `apps/www/src/components/site-search-commands.recovery.test.ts` | `apps/www/src/components/site-search-dialog-mount.test.ts` | behavior |
| `apps/www/test/docs/demo-shadow-split-s1.browser.test.ts` | `apps/www/test/docs/shadow-style-paint-lifecycle.browser.test.ts` | browser |
| `apps/www/test/docs/demo-shadow-split-s2.browser.test.ts` | `apps/www/test/docs/shadow-motion-input-geometry.browser.test.ts` | browser |
| `apps/www/test/docs/demo-shadow-split-s3.browser.test.ts` | `apps/www/test/docs/shadow-tabs-visibility-focus.browser.test.ts` | browser |
| `apps/www/test/docs/demo-shadow-split-s4-paint.browser.test.ts` | `apps/www/test/docs/shadow-paint-cleanup.browser.test.ts` | browser |
| `apps/www/test/docs/demo-shadow-split-s4.browser.test.ts` | `apps/www/test/docs/shadow-dialog-focus-portal.browser.test.ts` | browser |
| `apps/www/test/docs/demo-shadow-split-s5.browser.test.ts` | `apps/www/test/docs/shadow-text-input-composition.browser.test.ts` | browser |
| `apps/www/test/docs/site-search-recovery.browser.test.ts` | `apps/www/test/docs/site-search-dialog-reopen.browser.test.ts` | browser |
| `packages/adapters/base/test/adapter-base-regressions.test.ts` | `packages/adapters/base/test/gesture-host-detach-realm.test.ts` | behavior |
| `packages/adapters/base/test/wave6-host-events-regressions.test.ts` | `packages/adapters/base/test/web-host-expose-lifecycle.test.ts` | behavior |
| `packages/adapters/base/test/wave6-shader-regressions.test.ts` | `packages/adapters/base/test/shader-scene-dispose-lifecycle.test.ts` | behavior |
| `packages/adapters/base/test/wave8-web-material-regressions.test.ts` | `packages/adapters/base/test/web-material-program-watch.test.ts` | behavior |
| `packages/adapters/gpui-peer/test/wave10-peer-regressions.test.ts` | `packages/adapters/gpui-peer/test/peer-svg-wire-event-bus.test.ts` | behavior |
| `packages/adapters/react/test/focus-entry-regressions.test.ts` | `packages/adapters/react/test/focus-entry-owner-retry.test.ts` | behavior |
| `packages/adapters/react/test/iframe-paint-ref-and-portal-regressions.test.ts` | `packages/adapters/react/test/iframe-paint-portal-lifecycle.test.ts` | behavior |
| `packages/adapters/vue/test/focus-detach-recovery.integration.test.ts` | `packages/adapters/vue/test/focus-reattach-keepalive.integration.test.ts` | integration |
| `packages/adapters/vue/test/iframe-overlay-and-reattach-regressions.test.ts` | `packages/adapters/vue/test/iframe-overlay-dispose-reopen.test.ts` | behavior |
| `packages/adapters/vue2/test/focus-detach-recovery.integration.test.ts` | `packages/adapters/vue2/test/focus-reattach-keepalive.integration.test.ts` | integration |
| `packages/adapters/vue2/test/iframe-mount-overlay-and-global-regressions.test.ts` | `packages/adapters/vue2/test/iframe-mount-overlay-events.test.ts` | behavior |
| `packages/adapters/web-component/test/caller-projection-recovery.test.ts` | `packages/adapters/web-component/test/caller-projection-retry.test.ts` | behavior |
| `packages/adapters/web-component/test/focus-entry-and-surface-style-regressions.test.ts` | `packages/adapters/web-component/test/focus-entry-surface-cssom.test.ts` | behavior |
| `packages/adapters/web-component/test/portal-surface-and-selector-regressions.test.ts` | `packages/adapters/web-component/test/portal-rebind-focus-selector.test.ts` | behavior |
| `packages/adapters/web-component/test/shadow-s2-admission.test.ts` | `packages/adapters/web-component/test/style-split-admission.test.ts` | behavior |
| `packages/adapters/web-component/test/wave9-wc-regressions.test.ts` | `packages/adapters/web-component/test/wc-style-parser-color-scheme.test.ts` | behavior |
| `packages/app/test/cli-and-config-regressions.node-test.mjs` | `packages/app/test/cli-config-watch-lifecycle.node-test.mjs` | behavior |
| `packages/app/test/regressions.node-test.mjs` | `packages/app/test/process-family-output-safety.node-test.mjs` | behavior |
| `packages/app/test/wave9-audit-delay.node-test.mjs` | `packages/app/test/audit-intrinsic-delay-bindings.node-test.mjs` | behavior |
| `packages/cli/test/wave6-static-analysis-regressions.test.ts` | `packages/cli/test/hook-source-mutation-analysis.test.ts` | behavior |
| `packages/cli/test/wave8-soundness-regressions.test.ts` | `packages/cli/test/hook-source-binding-soundness.test.ts` | behavior |
| `packages/cli/test/wave9-private-style-handle-map.test.ts` | `packages/cli/test/style-handle-lexical-scope.test.ts` | behavior |
| `packages/compiler/test/native-no-legacy-guard.node-test.mjs` | `packages/compiler/test/orthogonal-emit-corpus-guard.node-test.mjs` | behavior |
| `packages/compiler/test/react-legacy-observer.node-test.mjs` | `packages/compiler/test/react-overlay-observer-commit.node-test.mjs` | behavior |
| `packages/compiler/test/slot-root-regression.node-test.mjs` | `packages/compiler/test/slot-root-view-admission.node-test.mjs` | behavior |
| `packages/compiler/test/vue-legacy-fixed-input.node-test.mjs` | `packages/compiler/test/vue-fixed-instance-input.node-test.mjs` | behavior |
| `packages/compiler/test/wave4-support-regressions.node-test.mjs` | `packages/compiler/test/presence-geometry-delay-settlement.node-test.mjs` | behavior |
| `packages/compiler/test/wave4-ts-target-regressions.node-test.mjs` | `packages/compiler/test/context-helper-task-emission.node-test.mjs` | behavior |
| `packages/compiler/test/wave5-middle-producer-regressions.node-test.mjs` | `packages/compiler/test/producer-context-read-order.node-test.mjs` | behavior |
| `packages/compiler/test/wave5-support-regressions.node-test.mjs` | `packages/compiler/test/layer-trigger-part-lifecycle.node-test.mjs` | behavior |
| `packages/compiler/test/wave9-probes-regressions.node-test.mjs` | `packages/compiler/test/flutter-capability-probes.node-test.mjs` | behavior |
| `packages/compiler/test/wc-native-no-legacy.node-test.mjs` | `packages/compiler/test/wc-native-local-counter.node-test.mjs` | behavior |
| `packages/hooks/test/hooks-regressions.test.ts` | `packages/hooks/test/hook-composition-collection.test.ts` | behavior |
| `packages/modules/as-trigger/test/legacy-group-anchor.test.ts` | `packages/modules/as-trigger/test/group-anchor-fallback.test.ts` | behavior |
| `packages/modules/control-label/test/failure-recovery.test.ts` | `packages/modules/control-label/test/label-association-retry.test.ts` | behavior |
| `packages/modules/overlay/test/wave7-lease-ownership.test.ts` | `packages/modules/overlay/test/overlay-zindex-lease-ownership.test.ts` | behavior |
| `packages/modules/positioning/test/wave7-web-leases.test.ts` | `packages/modules/positioning/test/positioning-web-lease-cleanup.test.ts` | behavior |
| `packages/prototypes/base/test/collection-nested-regressions.test.ts` | `packages/prototypes/base/test/collection-nested-disabled.test.ts` | behavior |
| `packages/prototypes/base/test/field-policy-regressions.test.ts` | `packages/prototypes/base/test/field-validation-policy.test.ts` | behavior |
| `packages/prototypes/base/test/select-legacy-slot.test.ts` | `packages/prototypes/base/test/select-slot-compatibility.test.ts` | behavior |
| `packages/prototypes/base/test/toast-resizable-regressions.test.ts` | `packages/prototypes/base/test/toast-action-resizable-context.test.ts` | behavior |
| `packages/prototypes/base/test/wave10-base-misc.test.ts` | `packages/prototypes/base/test/surface-select-progress-state.test.ts` | behavior |
| `packages/prototypes/base/test/wave11-dropdown-menu-hover-card.test.ts` | `packages/prototypes/base/test/dropdown-menu-hover-card-delays.test.ts` | behavior |
| `packages/prototypes/base/test/wave11-overlay-initial-open-presence.test.ts` | `packages/prototypes/base/test/overlay-initial-open-presence.test.ts` | behavior |
| `packages/prototypes/base/test/wave15-dialog-popover-lifecycle.test.ts` | `packages/prototypes/base/test/dialog-popover-mask-lifecycle.test.ts` | behavior |
| `packages/prototypes/base/test/wave2a-regressions.test.ts` | `packages/prototypes/base/test/radio-checkbox-group-state.test.ts` | behavior |
| `packages/prototypes/base/test/wave2b-regressions.test.ts` | `packages/prototypes/base/test/toast-overlay-command-interaction.test.ts` | behavior |
| `packages/prototypes/base/test/wave4-regressions.test.ts` | `packages/prototypes/base/test/overlay-presence-transition-teardown.test.ts` | behavior |
| `packages/prototypes/base/test/wave5-dialog-hover-card.test.ts` | `packages/prototypes/base/test/dialog-hover-card-reentrant-open.test.ts` | behavior |
| `packages/prototypes/base/test/wave5-otp-toggle-toolbar.test.ts` | `packages/prototypes/base/test/otp-toggle-toolbar-reentrant.test.ts` | behavior |
| `packages/prototypes/base/test/wave5-tree-virtual-calendar-table.test.ts` | `packages/prototypes/base/test/tree-virtual-list-calendar-state.test.ts` | behavior |
| `packages/prototypes/base/test/wave6-disclosure-row-file.test.ts` | `packages/prototypes/base/test/disclosure-row-file-input.test.ts` | behavior |
| `packages/prototypes/base/test/wave6-input-textarea.test.ts` | `packages/prototypes/base/test/input-textarea-composition-sync.test.ts` | behavior |
| `packages/prototypes/base/test/wave6-scroller-fieldset-date-picker.test.ts` | `packages/prototypes/base/test/scroller-fieldset-date-picker-state.test.ts` | behavior |
| `packages/prototypes/base/test/wave8-drawer-alert-dialog.test.ts` | `packages/prototypes/base/test/drawer-alert-dialog-reparent.test.ts` | behavior |
| `packages/prototypes/base/test/wave8-form-field-calendar.test.ts` | `packages/prototypes/base/test/form-field-calendar-sync.test.ts` | behavior |
| `packages/prototypes/base/test/wave8-typeahead-menus.test.ts` | `packages/prototypes/base/test/typeahead-dropdown-menu-lifecycle.test.ts` | behavior |
| `packages/prototypes/base/test/wave9-controls-retirement.test.ts` | `packages/prototypes/base/test/control-detach-retirement.test.ts` | behavior |
| `packages/prototypes/base/test/wave9-menu-search-toolbar-disclosure.test.ts` | `packages/prototypes/base/test/menu-search-toolbar-disclosure.test.ts` | behavior |
| `packages/prototypes/base/test/wave9-overlay-roots.test.ts` | `packages/prototypes/base/test/overlay-roots-reentrant-open.test.ts` | behavior |
| `packages/prototypes/brutalist/test/wave2-layout-interaction-regressions.test.ts` | `packages/prototypes/brutalist/test/brutalist-slider-menu-tokens.test.ts` | behavior |
| `packages/prototypes/brutalist/test/wave2-reduced-motion-regressions.test.ts` | `packages/prototypes/brutalist/test/brutalist-reduced-motion-overlays.test.ts` | behavior |
| `packages/prototypes/duostrap/test/meta-and-pointer-regressions.test.ts` | `packages/prototypes/duostrap/test/duostrap-motion-pointer-state.test.ts` | behavior |
| `packages/prototypes/duostrap/test/switch-tree-meter-regressions.test.ts` | `packages/prototypes/duostrap/test/duostrap-focus-contrast-motion.test.ts` | behavior |
| `packages/prototypes/liquid-glass/test/meta-reactivity-and-pointer-regressions.test.ts` | `packages/prototypes/liquid-glass/test/liquid-glass-reactive-pointer-tint.test.ts` | behavior |
| `packages/prototypes/liquid-glass/test/ring-contrast-and-motion-regressions.test.ts` | `packages/prototypes/liquid-glass/test/liquid-glass-ring-cascade-contrast.test.ts` | behavior |
| `packages/prototypes/shadcn/test/wave10-runtime-style-closure.test.ts` | `packages/prototypes/shadcn/test/runtime-style-closure-tokens.test.ts` | behavior |
| `packages/prototypes/shadcn/test/wave10-shadcn-rules.test.ts` | `packages/prototypes/shadcn/test/menu-subtrigger-otp-dark-rules.test.ts` | behavior |
| `packages/prototypes/shadcn/test/wave10-styled-lifecycle.test.ts` | `packages/prototypes/shadcn/test/styled-family-lifecycle-sync.test.ts` | behavior |
| `packages/prototypes/shadcn/test/wave2-layout-interaction-regressions.test.ts` | `packages/prototypes/shadcn/test/shadcn-slider-textarea-tokens.test.ts` | behavior |
| `packages/prototypes/shadcn/test/wave2-rings-and-reduced-motion-regressions.test.ts` | `packages/prototypes/shadcn/test/shadcn-overlay-rings-motion.test.ts` | behavior |
| `packages/runtime/test/hook-retry-recovery.test.ts` | `packages/runtime/test/hook-setup-retry.test.ts` | behavior |
| `packages/runtime/test/wave2-session-orchestrator-ashook-regressions.test.ts` | `packages/runtime/test/session-orchestrator-lifecycle.test.ts` | behavior |
| `packages/runtime/test/wave6-regressions.test.ts` | `packages/runtime/test/props-rollback-view-intent.test.ts` | behavior |
| `packages/spec/fixtures/test/node-validation-regressions.test.ts` | `packages/spec/fixtures/test/spec-node-path-relation-validation.test.ts` | behavior |
| `scripts/analysis/shadow-s4-paint-cleanup.test.mjs` | `scripts/analysis/shadow-paint-cleanup.test.mjs` | static-analysis |
| `scripts/analysis/test/wave10-analysis-regressions.test.mjs` | `scripts/analysis/test/style-source-spread-analysis.test.mjs` | static-analysis |
| `scripts/benchmark/test/wave10-benchmark-and-shadcn-source.test.mjs` | `scripts/benchmark/test/benchmark-doc-style-source.test.mjs` | benchmark |
| `scripts/docs/test/wave10-docs-and-matrices.test.mjs` | `scripts/docs/test/docs-table-diagram-matrix-checks.test.mjs` | behavior |
| `scripts/release/test/stage-promotion-recovery.test.mjs` | `scripts/release/test/stage-promotion-atomic-retry.test.mjs` | release |
| `scripts/test/regression-baseline.test.mjs` | `scripts/test/ci-shard-capacity-inventory.test.mjs` | behavior |

## Retained exceptions

| Path | Reason |
| --- | --- |
| `internal/contracts/types/as-hook.contract.v0.type-test.ts` | Public as-hook protocol contract type test (C-AS-HOOK spec family); hyphenated API name is retained. |
| `internal/contracts/types/dialog-as-hook.contract.v0.type-test.ts` | Public dialog as-hook protocol contract type test; hyphenated API name is retained. |
| `packages/compiler/test/adapter-as-hook-bridge.node-test.mjs` | Public adapter as-hook bridge contract test for the published as-hook protocol. |
| `packages/runtime/test/contract/as-hook.v0.contract.test.ts` | Public runtime as-hook v0 protocol contract test; hyphenated API name is retained. |
| `apps/www/src/components/PrototypePreviewer/lazy-chunk-recovery.test.ts` | Unit test named after its sibling source module lazy-chunk-recovery.ts, not a retired campaign label. |
