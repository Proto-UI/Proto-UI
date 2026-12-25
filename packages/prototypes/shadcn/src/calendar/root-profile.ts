import type { ShadcnStyleId } from '../style-scope/ids';

/** Padding of the calendar, by profile. */
export const CALENDAR_ROOT_PROFILE = {
  vega: 'p-3',
  nova: 'p-2',
  maia: 'p-3',
  lyra: 'p-2',
  mira: 'p-3',
  luma: 'p-3',
  sera: 'p-3',
  rhea: 'p-3',
  'new-york-v4': 'p-3',
} as const satisfies Record<ShadcnStyleId, string>;
