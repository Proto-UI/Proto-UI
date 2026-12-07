import { createAnatomyFamily, createContextKey } from '@proto.ui/core';
import type { CalendarRange, CalendarSelectionMode, CalendarSelectionReason } from './types';

export const CALENDAR_FAMILY = createAnatomyFamily('base-calendar', {
  roles: {
    root: { cardinality: { min: 1, max: 1 } },
    grid: { cardinality: { min: 0, max: 1 } },
    row: { cardinality: { min: 0, max: '*' } },
    day: { cardinality: { min: 0, max: '*' } },
    heading: { cardinality: { min: 0, max: 1 } },
    caption: { cardinality: { min: 0, max: 1 } },
    weekdays: { cardinality: { min: 0, max: 1 } },
    weekday: { cardinality: { min: 0, max: 7 } },
    previous: { cardinality: { min: 0, max: 1 } },
    next: { cardinality: { min: 0, max: 1 } },
  },
  relations: [
    { kind: 'contains', parent: 'root', child: 'grid' },
    { kind: 'contains', parent: 'grid', child: 'row' },
    { kind: 'contains', parent: 'root', child: 'caption' },
    { kind: 'contains', parent: 'grid', child: 'weekdays' },
    { kind: 'contains', parent: 'weekdays', child: 'weekday' },
    { kind: 'contains', parent: 'row', child: 'day' },
  ],
});

export type CalendarContext = {
  mode: CalendarSelectionMode;
  value: string;
  values: string[];
  range: CalendarRange;
  selectionRequestId: number;
  selectionCommit: { id: number; complete: boolean; reason: CalendarSelectionReason } | null;
  month: string;
  min: string;
  max: string;
  unavailable: string[];
  disabled: boolean;
  readOnly: boolean;
  weekStartsOn: number;
  fixedWeeks: boolean;
  weekCount: number;
  today: string;
  locale: string;
  direction: 'ltr' | 'rtl';
  active: string;
  focusRequest: { id: number; date: string } | null;
};

export const CALENDAR_CONTEXT = createContextKey<CalendarContext>('base-calendar');

export const initial: CalendarContext = {
  mode: 'single',
  value: '',
  values: [],
  range: {},
  selectionRequestId: 0,
  selectionCommit: null,
  month: '1970-01',
  min: '',
  max: '',
  unavailable: [],
  disabled: false,
  readOnly: false,
  weekStartsOn: 0,
  fixedWeeks: false,
  weekCount: 5,
  today: '',
  locale: 'en-US',
  direction: 'ltr',
  active: '',
  focusRequest: null,
};
