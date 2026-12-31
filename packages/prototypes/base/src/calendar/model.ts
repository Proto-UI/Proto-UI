import { text } from '@proto.ui/core/authoring';
import { addDays, ordinal, weekIndex } from './civil';

export { addDays, addMonths, dateAvailable, monthDays } from './civil';

/** 公开的 Date 接口只在 UTC 午夜与日历日期之间转换。 */
const utcMidnight = (value: string) => new Date(`${value}T00:00:00.000Z`);
export function parseDate(value: string): Date | null {
  return ordinal(value) < 0 ? null : utcMidnight(value);
}
export const dateKey = (date: Date): string => text.sliceUtf16(date.toISOString(), 0, 10);

/** 区域化只影响标签。日期运算和键盘导航不读取宿主时区。 */
export function calendarDateLabel(
  date: string,
  locale = 'en-US',
  options: Intl.DateTimeFormatOptions = { dateStyle: 'full' }
): string {
  if (ordinal(date) < 0) return '';
  const parsed = utcMidnight(date);
  try {
    return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(parsed);
  } catch {
    return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(parsed);
  }
}
export function calendarWeekdayInfo(offset: number, weekStartsOn = 0, locale = 'en-US') {
  const weekday = (weekIndex(offset) + weekIndex(weekStartsOn)) % 7;
  const date = addDays('2023-01-01', weekday);
  const short = calendarDateLabel(date, locale, { weekday: 'short' });
  const language = text.fold(text.sliceUtf16(locale, 0, 3));
  return {
    weekday,
    label: language === 'en' || language === 'en-' ? text.sliceUtf16(short, 0, 2) : short,
    description: calendarDateLabel(date, locale, { weekday: 'long' }),
  };
}
