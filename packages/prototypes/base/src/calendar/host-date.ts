import { text } from '@proto.ui/core/authoring';
import { ordinal } from './civil';

/** 公开的 Date 接口只在 UTC 午夜与日历日期之间转换。 */
const utcMidnight = (value: string) => new Date(`${value}T00:00:00.000Z`);
export function parseDate(value: string): Date | null {
  return ordinal(value) < 0 ? null : utcMidnight(value);
}
export const dateKey = (date: Date): string => text.sliceUtf16(date.toISOString(), 0, 10);
