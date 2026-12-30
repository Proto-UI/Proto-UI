import measured from './preview-stage-heights.json';

/** Which kind of stage a demo gets. A page knows it before the demo loads, and it never follows what
 * the demo does later: a menu that opens lies on the stage and does not make it taller. */
export type StageSize = 'control' | 'panel' | 'screen';

const SCREEN = /^(?:alert-dialog|dialog|drawer|toast)(?:-|$)/;
const PANEL =
  /^(?:autocomplete|combobox|command|context-menu|date-picker|dropdown|hover-card|menubar|navigation-menu|popover|select)(?:-|$)/;

export function stageSize(id: string): StageSize {
  const part = /^(?:demo-)?liquid-glass-(.+)$/.exec(id)?.[1];
  if (!part) return 'control';
  return SCREEN.test(part) ? 'screen' : PANEL.test(part) ? 'panel' : 'control';
}

/** Rem on a phone and on a wide page, for demos that are taller than the stage of their kind.
 * `scripts/measure-preview-stages.mjs` writes the numbers. */
export function stageStyle(id: string): string | undefined {
  const heights = (measured as Record<string, number[]>)[id];
  return heights && `--stage-narrow:${heights[0]}rem;--stage-wide:${heights[1]}rem`;
}
