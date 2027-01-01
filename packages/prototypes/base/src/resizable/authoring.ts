import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export const RESIZABLE_FAMILY = createAnatomyFamily('base-resizable', {
  roles: {
    root: {
      actions: {
        /** A Panel's place and its `min`, `max` and `stop` (see `PanelLimits`). */
        __limitPanel: ['number', 'number', 'number', 'number'],
        requestResize: ['number', 'number', 'boolean'],
        cancelResize: [],
      },
    },
    panel: {},
    handle: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    panel: { min: 2, max: '*' },
    handle: { min: 1, max: '*' },
  },
});
export type ResizableFamily = typeof RESIZABLE_FAMILY extends AnatomyFamily<infer R> ? R : never;

export type ResizableContext = {
  /** The size of each Panel in percent, by its index. */
  sizes: number[];
  /** What each Panel may take; see `PanelLimits`. */
  min: number[];
  max: number[];
  stop: number[];
  step: number;
  /** The sizes and limits that the owner gave fit together. */
  valid: boolean;
  disabled: boolean;
  readOnly: boolean;
  orientation: 'horizontal' | 'vertical';
  direction: 'ltr' | 'rtl';
  /** Counts the times that Panels have to tell their limits again. */
  round: number;
  /** Counts changes of limits and policy. A pointer that is still down belongs to an earlier one. */
  epoch: number;
};
export const RESIZABLE_CONTEXT = createContextKey<ResizableContext>('base-resizable');
