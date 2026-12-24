import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export const SLIDER_FAMILY = createAnatomyFamily('base-slider', {
  roles: {
    root: {
      actions: {
        beginInteraction: [],
        requestValue: ['number'],
        commitValue: [],
        cancelInteraction: [],
        resetValue: [],
      },
    },
    track: {},
    thumb: { focusSelf: true },
    indicator: {},
    label: {},
    value: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    track: { min: 1, max: 1 },
    thumb: { min: 1, max: 1 },
    indicator: { min: 0, max: 1 },
    label: { min: 0, max: 1 },
    value: { min: 0, max: 1 },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'track' },
    { kind: 'contains', parent: 'root', child: 'thumb' },
    { kind: 'contains', parent: 'root', child: 'indicator' },
    { kind: 'contains', parent: 'root', child: 'label' },
    { kind: 'contains', parent: 'root', child: 'value' },
  ],
});
export type SliderFamily = typeof SLIDER_FAMILY extends AnatomyFamily<infer R> ? R : never;

export type SliderContext = {
  value: number;
  interactionPhase: 'idle' | 'active' | 'commit' | 'cancel';
  /** Counts ended interactions. A pointer that is still down belongs to an earlier one. */
  session: number;
  /** Counts the changes a person made and the owner accepted. */
  changes: number;
  /** Track and Thumb are both present, which every interaction needs. */
  ready: boolean;
  min: number;
  max: number;
  step: number;
  percentage: number;
  displayPercentage: number;
  disabled: boolean;
  controlDisabled: boolean;
  controlReadOnly: boolean;
  readOnly: boolean;
  orientation: 'horizontal' | 'vertical';
  direction: 'ltr' | 'rtl';
  valueText: string;
  label: string;
};
export const SLIDER_CONTEXT = createContextKey<SliderContext>('base-slider');
