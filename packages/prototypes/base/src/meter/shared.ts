import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export const METER_FAMILY = createAnatomyFamily('base-meter', {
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

export type MeterFamily = typeof METER_FAMILY extends AnatomyFamily<infer R> ? R : never;

export type MeterContext = {
  value: number;
  percentage: number;
  indeterminate: boolean;
  status: string;
  valueText: string;
};

export const METER_CONTEXT = createContextKey<MeterContext>('base-meter');
