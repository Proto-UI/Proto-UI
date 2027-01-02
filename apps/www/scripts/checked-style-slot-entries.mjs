// Only reviewed static root style rules may opt in. No ordinary component or
// demo loads editor data merely by appearing in the compiler manifest.
/** @type {readonly {
 *   prototypeId: string;
 *   parts: readonly string[];
 *   field: import('../src/components/PrototypePreviewer/checked-style-editor.ts').CheckedStyleField;
 * }[]} */
export const CHECKED_STYLE_SLOTS = Object.freeze([
  {
    prototypeId: 'duostrap-resizable-root',
    parts: ['duostrap-resizable-root', 'duostrap-resizable-panel', 'duostrap-resizable-handle'],
    field: {
      componentId: 'DuostrapResizableRoot',
      behaviorId: 'rule_style:180',
      original: 'font-sans',
      choices: ['font-sans', 'font-mono'],
    },
  },
]);
