import { describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  calendarRoot,
  calendarDay,
  calendarNext,
  calendarHeading,
  addDays,
  addMonths,
  monthDays,
  dateAvailable,
  parseDate,
} from '../src/calendar';
import * as shadcn from '../../shadcn/src/calendar';
import * as brutalist from '../../brutalist/src/calendar';
import * as bootstrap from '../../duostrap/src/calendar';
import * as liquid from '../../liquid-glass/src/calendar';
for (const p of [calendarRoot, calendarDay, calendarNext, calendarHeading])
  AdaptToWebComponent(p, { registerAs: `test-${p.name}` });
const flush = async () => {
  for (let n = 0; n < 12; n++) await Promise.resolve();
};
describe('Calendar functional slice', () => {
  it.each([Number.MAX_SAFE_INTEGER, -Number.MAX_SAFE_INTEGER])(
    'preserves the original date when a safe-integer month shift overflows: %s',
    (count) => {
      expect(addMonths('2026-10-12', count)).toBe('2026-10-12');
    }
  );
  it('preserves the original date when the shifted month is valid but its end overflows', () => {
    const value = '2026-10-12';
    const count = (275760 - 2026) * 12 + (8 - 9);
    const shifted = new Date(`${value}T00:00:00.000Z`);
    shifted.setUTCDate(1);
    shifted.setUTCMonth(shifted.getUTCMonth() + count);
    expect(Number.isFinite(shifted.getTime())).toBe(true);
    const end = new Date(shifted.getTime());
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    expect(Number.isFinite(end.getTime())).toBe(false);
    expect(addMonths(value, count)).toBe(value);
  });
  it('preserves ordinary month navigation and invalid-argument handling', () => {
    expect(addMonths('2024-03-31', -1)).toBe('2024-02-29');
    expect(addMonths('2026-10-12', 0)).toBe('2026-10-12');
    expect(addMonths('2026-12-12', 1)).toBe('2027-01-12');
    for (const count of [NaN, Infinity, -Infinity, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      expect(addMonths('2026-10-12', count)).toBe('2026-10-12');
    }
    expect(addMonths('2025-02-29', 1)).toBe('2025-02-29');
  });
  it('validates civil dates and clamps month arithmetic through leap years', () => {
    expect(parseDate('2025-02-29')).toBe(null);
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2024-02-29', 12)).toBe('2025-02-28');
    expect(monthDays('2026-10', 1)).toHaveLength(35);
    expect(monthDays('2026-10', 1, true)).toHaveLength(42);
    expect(monthDays('2026-10', 1)[0]).toBe('2026-09-28');
    expect(dateAvailable('2026-10-10', '', '', ['2026-10-10'])).toBe(false);
  });
  it('matches the UTC calendar across century leap rules and the supported year boundaries', () => {
    for (const year of ['0000', '0001', '0099', '0100', '0400', '1900', '2000', '2100', '9999']) {
      for (const month of ['01', '02', '03', '12']) {
        const value = `${year}-${month}-01`;
        const first = new Date(`${value}T00:00:00.000Z`);
        const expected = (offset: number) => {
          const date = new Date(first.getTime() + offset * 86400000);
          return date.getUTCFullYear() < 0 || date.getUTCFullYear() > 9999
            ? ''
            : date.toISOString().slice(0, 10);
        };
        const start = (first.getUTCDay() + 6) % 7;
        expect(monthDays(`${year}-${month}`, 1, true)).toEqual(
          Array.from({ length: 42 }, (_, index) => expected(index - start))
        );
        for (const offset of [-146097, -1, 28, 29, 365, 146097]) {
          expect(addDays(value, offset)).toBe(expected(offset) || value);
        }
      }
    }
  });
  it('commits uncontrolled dates and month navigation using actual atoms', async () => {
    const root = document.createElement('test-base-calendar-root') as any;
    const day = document.createElement('test-base-calendar-day') as any;
    const next = document.createElement('test-base-calendar-next') as any;
    const heading = document.createElement('test-base-calendar-heading') as any;
    setElementProps(root, { defaultMonth: '2026-10' });
    setElementProps(day, { date: '2026-10-10' });
    root.append(day, next, heading);
    document.body.append(root);
    await flush();
    day.click();
    await flush();
    expect(root.getExposes().value.get()).toBe('2026-10-10');
    next.click();
    await flush();
    expect(root.getExposes().month.get()).toBe('2026-11');
    expect(heading.getExposes().month.get()).toBe('2026-11');
    root.remove();
  });
  it('controlled values emit requests without mutation and readOnly blocks them', async () => {
    const root = document.createElement('test-base-calendar-root') as any;
    setElementProps(root, { value: '2026-10-01', defaultMonth: '2026-10' });
    const requests: unknown[] = [];
    root.addEventListener('valueChange', (e: CustomEvent) => requests.push(e.detail));
    document.body.append(root);
    await flush();
    expect(root.getExposes().requestValue('2026-10-10')).toBe(true);
    expect(root.getExposes().value.get()).toBe('2026-10-01');
    expect(requests).toEqual([{ value: '2026-10-10' }]);
    setElementProps(root, { readOnly: true });
    await flush();
    expect(root.getExposes().requestValue('2026-10-11')).toBe(false);
    root.remove();
  });
});

for (const family of [shadcn, brutalist, bootstrap, liquid]) {
  it(`${family.calendarRoot.name} inherits the real date behavior`, async () => {
    for (const p of [family.calendarRoot, family.calendarDay])
      AdaptToWebComponent(p, { registerAs: `test-${p.name}` });
    const root = document.createElement(`test-${family.calendarRoot.name}`) as any;
    const day = document.createElement(`test-${family.calendarDay.name}`) as any;
    setElementProps(root, { defaultValue: '2026-10-09' });
    setElementProps(day, { offset: 13 });
    root.append(day);
    document.body.append(root);
    await flush();
    expect(root.getExposes().month.get()).toBe('2026-10');
    day.click();
    await flush();
    expect(root.getExposes().value.get()).toBe('2026-10-10');
    expect(day.getExposes().selected.get()).toBe(true);
    root.remove();
  });
}

it.each([{ defaultValue: '2026-10-10' }, { value: '2024-02-29' }])(
  'derives the initial displayed month from the selected date when no month is supplied: %o',
  async (props) => {
    const root = document.createElement('test-base-calendar-root') as any;
    setElementProps(root, props);
    document.body.append(root);
    try {
      await flush();
      expect(root.getExposes().month.get()).toBe((props.defaultValue ?? props.value)!.slice(0, 7));
    } finally {
      root.remove();
    }
  }
);

it.each([
  [{ defaultValue: '2026-10-10', defaultMonth: '1970-01' }, '1970-01'],
  [{ defaultValue: '2026-10-10', defaultMonth: '2020-03', month: '2030-05' }, '2030-05'],
  [{}, '1970-01'],
] as const)(
  'preserves explicit month precedence and deterministic empty fallback: %o',
  async (props, month) => {
    const root = document.createElement('test-base-calendar-root') as any;
    setElementProps(root, props);
    document.body.append(root);
    try {
      await flush();
      expect(root.getExposes().month.get()).toBe(month);
    } finally {
      root.remove();
    }
  }
);

it.each([
  { unavailable: {} },
  { unavailable: { 0: '2026-10-10', length: 1 } },
  { unavailable: ['2026-10-10', {}] },
])(
  'rejects malformed unavailable input without spreading a non-array: %o',
  async ({ unavailable }) => {
    const root = document.createElement('test-base-calendar-root') as any;
    setElementProps(root, { defaultMonth: '2026-10', unavailable });
    try {
      expect(() => document.body.append(root)).not.toThrow();
      await flush();
      expect(root.getExposes().requestValue('2026-10-10')).toBe(true);
      setElementProps(root, { unavailable: ['2026-10-11'] });
      await flush();
      expect(root.getExposes().requestValue('2026-10-11')).toBe(false);
      setElementProps(root, { unavailable: {} });
      await flush();
      expect(root.getExposes().requestValue('2026-10-11')).toBe(false);
    } finally {
      root.remove();
    }
  }
);
