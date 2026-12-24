import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export const PROGRESS_FAMILY = createAnatomyFamily('base-progress', {
  roles: {
    root: {},
    label: {},
    track: {},
    indicator: {},
    value: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    label: { min: 0, max: 1 },
    track: { min: 0, max: 1 },
    indicator: { min: 0, max: 1 },
    value: { min: 0, max: 1 },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'label' },
    { kind: 'contains', parent: 'root', child: 'track' },
    { kind: 'contains', parent: 'root', child: 'indicator' },
    { kind: 'contains', parent: 'root', child: 'value' },
  ],
});

export type ProgressFamily = typeof PROGRESS_FAMILY extends AnatomyFamily<infer R> ? R : never;

export type ProgressContext = {
  value: number;
  percentage: number;
  indeterminate: boolean;
  status: string;
  valueText: string;
};

export const PROGRESS_CONTEXT = createContextKey<ProgressContext>('base-progress');
