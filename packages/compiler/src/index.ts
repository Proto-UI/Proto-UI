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
  targets: Object.freeze({
    react: 'partial',
    gpui: 'partial',
    vue2: 'partial',
    vue3: 'partial',
    'web-components': 'partial',
    flutter: 'probe',
  }),
} as const);

export type CompilerTarget = keyof typeof COMPILER_STATUS.targets;
