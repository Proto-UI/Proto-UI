import {
  createAnatomyFamily,
  createContextKey,
  type AnatomyFamily,
} from '@proto.ui/core/authoring';

export const CALENDAR_FAMILY = createAnatomyFamily('base-calendar', {
  roles: {
    root: {
      actions: {
        requestMonth: ['string'],
        navigate: ['string', 'string'],
        requestValue: ['string', 'string'],
      },
    },
    grid: {},
    row: {},
    day: { states: { date: 'string', disabled: 'boolean', focused: 'boolean' } },
    heading: {},
    caption: {},
    weekdays: {},
    weekday: {},
    previous: {},
    next: {},
  },
  cardinality: {
    root: { min: 1, max: 1 },
    grid: { min: 0, max: 1 },
    row: { min: 0, max: '*' },
    day: { min: 0, max: '*' },
    heading: { min: 0, max: 1 },
    caption: { min: 0, max: 1 },
    weekdays: { min: 0, max: 1 },
    weekday: { min: 0, max: 7 },
    previous: { min: 0, max: 1 },
    next: { min: 0, max: 1 },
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

export type CalendarFamily = typeof CALENDAR_FAMILY extends AnatomyFamily<infer R> ? R : never;

// 导航按钮只消费禁用状态和相邻月份，不依赖选择、提案或焦点请求。
export const CALENDAR_NAVIGATION_CONTEXT = createContextKey<{
  disabled: boolean;
  previousMonth: string;
  nextMonth: string;
}>('base-calendar-navigation');
