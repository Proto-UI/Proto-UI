import type { ResizablePanelProps } from '../src/resizable';
import type { PanelLimits } from '../src/resizable/layout';

/** The limits of a group as its Panels tell them. */
export const limitsOf = (panels: readonly Omit<ResizablePanelProps, 'index'>[]): PanelLimits => ({
  min: panels.map((panel) => panel.min ?? 0),
  max: panels.map((panel) => panel.max ?? 100),
  stop: panels.map((panel) => (panel.collapsible ? (panel.collapsedSize ?? 0) : -1)),
});
