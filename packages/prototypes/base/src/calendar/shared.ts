import type { createContextKey } from '@proto.ui/core';
import { CALENDAR_CONTEXT as authoringContext, CALENDAR_FAMILY } from './authoring';
import type { CalendarRange, CalendarSelectionMode, CalendarSelectionReason } from './types';

export { CALENDAR_FAMILY };

export type CalendarContext = {
  mode: CalendarSelectionMode;
  value: string;
  values: string[];
  range: CalendarRange;
  selectionRequestId: number;
  selectionCommit: { id: number; complete: boolean; reason: CalendarSelectionReason } | null;
  month: string;
  previousMonth: string;
  nextMonth: string;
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

export const CALENDAR_CONTEXT = authoringContext as unknown as ReturnType<
  typeof createContextKey<CalendarContext>
>;

export const initial: CalendarContext = {
  mode: 'single',
  value: '',
  values: [],
  range: {},
  selectionRequestId: 0,
  selectionCommit: null,
  month: '1970-01',
  previousMonth: '1969-12',
  nextMonth: '1970-02',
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
