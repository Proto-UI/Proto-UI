/** Availability of the replacement compiler. This module does not compile source. */
export const COMPILER_STATUS = Object.freeze({
  implementation: 'partial',
  legacyImplementation: 'retired',
  frontend: Object.freeze({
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
  }),
} as const);

export type CompilerTarget = keyof typeof COMPILER_STATUS.targets;
