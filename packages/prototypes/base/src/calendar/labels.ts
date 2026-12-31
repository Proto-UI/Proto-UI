import { date, text, type DateFormatOptions } from '@proto.ui/core/authoring';
import { addDays, weekIndex } from './civil';

export function calendarDateLabel(
  civilDate: string,
  locale = 'en-US',
  options: DateFormatOptions = { dateStyle: 'full' }
): string {
  return date.format(civilDate, locale, options);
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
