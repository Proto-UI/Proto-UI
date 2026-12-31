import { date, text } from '@proto.ui/core/authoring';
import { addDays, weekIndex } from './civil';

export function calendarDateLabel(civilDate: string, locale = 'en-US'): string {
  return date.format(civilDate, locale, { dateStyle: 'full' });
}

export function calendarWeekdayInfo(offset: number, weekStartsOn = 0, locale = 'en-US') {
  const weekday = (weekIndex(offset) + weekIndex(weekStartsOn)) % 7;
  const day = addDays('2023-01-01', weekday);
  const short = date.format(day, locale, { weekday: 'short' });
  const language = text.fold(text.sliceUtf16(locale, 0, 3));
  return {
    weekday,
    label: language === 'en' || language === 'en-' ? text.sliceUtf16(short, 0, 2) : short,
    description: date.format(day, locale, { weekday: 'long' }),
  };
}
