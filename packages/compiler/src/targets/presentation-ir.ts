import type { ChildProp, SourceSpan } from './component-ir.ts';

/** 每个声明选择一个宿主操作，其输入和接收动作均在拥有者内解析。 */
export const presentationOps = {
  overlay: {
    modes: [],
    inputs: { open: 'bool', portal: 'bool', container: 'text' },
    required: ['open'],
    facts: {},
  },
  positioning: {
    modes: [],
    inputs: {
      x: 'number',
      y: 'number',
      sideOffset: 'number',
      alignOffset: 'number',
      avoidCollisions: 'bool',
      collisionPadding: 'number',
    },
    required: [],
    facts: {
      x: 'number',
      y: 'number',
      placement: 'text',
      align: 'text',
      availableWidth: 'number',
      availableHeight: 'number',
      anchored: 'bool',
    },
  },
  boundary: {
    modes: [],
    inputs: { closeOnEscape: 'bool', closeOnOutsidePress: 'bool', closeOnFocusOutside: 'bool' },
    required: [],
    facts: {},
  },
  focusScope: { modes: [], inputs: { trap: 'bool', loop: 'bool' }, required: [], facts: {} },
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
  material: {
    modes: [],
    inputs: {},
    required: [],
    facts: {},
  },
} as const;
export type PresentationKind = keyof typeof presentationOps;
export type MaterialSourceIR =
  | { readonly kind: 'owned-scene'; readonly slot: string }
  | { readonly kind: 'in-app-backdrop' }
  | { readonly kind: 'behind-window' };
export interface MaterialSlotIR {
  readonly version: 2;
  readonly shape: { readonly kind: 'rounded-rect'; readonly geometry: 'style' };
  readonly source: MaterialSourceIR;
  readonly fallback: { readonly fill: 'style'; readonly foreground: 'style' };
  readonly paintReservation?: 'required';
}
export const presentationPolicies: Partial<
  Record<PresentationKind, Readonly<Record<string, readonly string[]>>>
> = {
  positioning: {
    placement: ['top', 'right', 'bottom', 'left'],
    align: ['start', 'center', 'end'],
    strategy: ['fixed', 'absolute'],
  },
  focusScope: { entry: ['first', 'container', 'manual'], restore: ['trigger', 'previous', 'none'] },
};
export const isLayerBinding = (kind: PresentationKind) =>
  ['overlay', 'positioning', 'boundary', 'focusScope'].includes(kind);
export interface PresentationBinding {
  readonly policies?: Readonly<Record<string, string>>;
  readonly regions?: {
    readonly family: string;
    readonly anchor?: string;
    readonly trigger?: string;
  };
  readonly material?: MaterialSlotIR;
  readonly kind: PresentationKind;
  readonly mode?: string;
  readonly inputs: readonly ChildProp[];
  readonly callback?: string;
  readonly source: SourceSpan;
}
