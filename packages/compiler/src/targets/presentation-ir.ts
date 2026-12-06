import type { ChildProp, SourceSpan } from './component-ir.ts';

/** 每个声明选择一个宿主操作，其输入和接收动作均在拥有者内解析。 */
export const presentationOps = {
  geometry: {
    modes: ['exact', 'at-least'],
    inputs: { revision: 'number', request: 'number' },
    required: ['revision'],
    facts: {
      status: 'text',
      requested: 'number',
      measurable: 'bool',
      width: 'number',
      height: 'number',
    },
  },
  axis: {
    modes: ['horizontal', 'vertical', 'both'],
    inputs: { reverse: 'bool', disabled: 'bool' },
    required: [],
    facts: {
      phase: 'text',
      reason: 'text',
      ratioX: 'number',
      ratioY: 'number',
      deltaX: 'number',
      deltaY: 'number',
      totalX: 'number',
      totalY: 'number',
    },
  },
  scroll: {
    modes: ['vertical', 'horizontal'],
    inputs: { preserveAnchor: 'bool', position: 'number' },
    required: [],
    facts: { position: 'number', viewportRatio: 'number', atStart: 'bool', atEnd: 'bool' },
  },
  window: {
    modes: [],
    inputs: { keys: 'text-list', itemExtent: 'number', overscan: 'number', limit: 'number' },
    required: ['keys', 'itemExtent'],
    facts: { start: 'number', end: 'number', keys: 'text-list', available: 'bool' },
  },
  presence: {
    modes: ['transition', 'immediate'],
    inputs: { present: 'bool', duration: 'number' },
    required: ['present'],
    facts: { phase: 'text' },
  },
} as const;
export type PresentationKind = keyof typeof presentationOps;
export interface PresentationBinding {
  readonly kind: PresentationKind;
  readonly mode?: string;
  readonly inputs: readonly ChildProp[];
  readonly callback?: string;
  readonly source: SourceSpan;
}
