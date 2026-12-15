import { PROTO_TARGETS, type ProtoTarget } from '../../core/src/targets.ts';

const probe = 'flutter' satisfies ProtoTarget;
const targets = Object.fromEntries(
  PROTO_TARGETS.map((target) => [target, target === probe ? 'probe' : 'partial'])
) as { [T in ProtoTarget]: T extends typeof probe ? 'probe' : 'partial' };

/** Public compiler status metadata for five targets and the experimental Flutter probe. */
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
