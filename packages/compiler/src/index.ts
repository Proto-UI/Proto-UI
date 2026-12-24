import { PROTO_TARGETS, type ProtoTarget } from '../../core/src/targets.ts';

// Six official targets per maintainer decision (2026-12-22, refined 2026-12-24): React, GPUI,
// Vue 3, Vue 2, Web Components, and Flutter. Qt/C++ (`qt-cpp`) is the extension probe and is
// not in PROTO_TARGETS. Pre-acceptance status never counts as passed acceptance.
const probe = 'flutter' satisfies ProtoTarget;
// In COMPILER_STATUS.targets, 'partial' means an official target with partial implementation
// and acceptance progress; 'probe' is the pre-acceptance stage label for the sixth official
// target Flutter, not an experimental or non-official tier.
const targets = Object.fromEntries(
  PROTO_TARGETS.map((target) => [target, target === probe ? 'probe' : 'partial'])
) as { [T in ProtoTarget]: T extends typeof probe ? 'probe' : 'partial' };

/**
 * Public compiler status metadata for the six official targets (React, GPUI, Vue 3, Vue 2,
 * Web Components, and Flutter). In `targets`, `'partial'` means an official target with partial
 * implementation/acceptance progress, and `'probe'` is specifically the pre-acceptance stage
 * label for the sixth official target Flutter, which has not yet passed acceptance — not an
 * experimental or non-official tier. Qt/C++ (`qt-cpp`) is the extension probe and is outside
 * `PROTO_TARGETS`. `compiler-matrix-report.mjs` keeps its C55 cross-OS matrix `OFFICIAL_TARGETS`
 * and `PROBE_TARGETS` buckets for historical matrix accounting; it never counts Flutter's
 * pre-acceptance cells as passed official C55 cells, and C55 matrix cells and denominator are
 * unchanged.
 */
export const COMPILER_STATUS = Object.freeze({
  implementation: 'partial',
  legacyImplementation: 'retired',
  frontend: Object.freeze({
    // A per-program analysis result does not establish complete language coverage.
    implementation: 'partial',
    analysisComplete: false,
    languageVersion: '0.4',
  }),
  targets: Object.freeze(targets),
} as const);

export type CompilerTarget = keyof typeof COMPILER_STATUS.targets;
