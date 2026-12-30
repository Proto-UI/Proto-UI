/** How tall the stage of a demo is. The page knows it before the demo loads, and it never follows
 * what the demo does later: a menu that opens lies on the stage and does not make it taller. */
export type StageSize = 'control' | 'panel' | 'screen';

const SCREEN = /^(?:alert-dialog|dialog|drawer|toast)(?:-|$)/;
const PANEL =
  /^(?:autocomplete|calendar|combobox|command|context-menu|date-picker|dropdown|hover-card|menubar|navigation-menu|popover|select)(?:-|$)/;

export function stageSize(id: string): StageSize {
  const part = /^(?:demo-)?liquid-glass-(.+)$/.exec(id)?.[1];
  if (!part) return 'control';
  return SCREEN.test(part) ? 'screen' : PANEL.test(part) ? 'panel' : 'control';
}
