/** Public compiler status metadata covering all six Tier-1 Proto-UI targets. */
export const COMPILER_STATUS = Object.freeze({
  implementation: 'partial',
  legacyImplementation: 'retired',
  frontend: Object.freeze({
    implementation: 'complete',
    analysisComplete: true,
    languageVersion: '0.4',
  }),
  targets: Object.freeze({
    react: 'partial',
    gpui: 'partial',
    vue2: 'partial',
    vue3: 'partial',
    'web-components': 'partial',
    flutter: 'partial',
  }),
} as const);

export type CompilerTarget = keyof typeof COMPILER_STATUS.targets;
