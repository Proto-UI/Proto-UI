import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export const SLIDER_VALUES_FAMILY = createAnatomyFamily('base-slider-values', {
  roles: {
    root: {
      actions: {
        __press: ['number', 'number'],
        __drag: ['number', 'number'],
        __release: ['number', 'number'],
        __abandon: [],
        __syncThumbs: [],
        __focusMoved: [],
        requestKeyboardValue: ['number', 'string', 'boolean'],
      },
    },
    track: {},
    thumb: {
      states: {
        index: 'number',
        __slot: 'string',
        __locked: 'boolean',
        disabled: 'boolean',
        focused: 'boolean',
      },
      focusSelf: true,
    },
    indicator: {},
    label: {},
    value: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    track: { min: 0, max: 1 },
    thumb: { min: 0, max: '*' },
    indicator: { min: 0, max: '*' },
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
export type SliderValuesFamily =
  typeof SLIDER_VALUES_FAMILY extends AnatomyFamily<infer R> ? R : never;

export type SliderValuesContext = {
  /** The values in order, as the Thumbs show them. */
  values: number[];
  /** The limits make sense and each value has its one Thumb. */
  editable: boolean;
  min: number;
  max: number;
  disabled: boolean;
  readOnly: boolean;
  orientation: 'horizontal' | 'vertical';
  direction: 'ltr' | 'rtl';
  label: string;
  interacting: boolean;
  activeIndex: number;
  /** Counts ended interactions. A pointer that is still down belongs to an earlier one. */
  session: number;
};
export const SLIDER_VALUES_CONTEXT = createContextKey<SliderValuesContext>('base-slider-values');
