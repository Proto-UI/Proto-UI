import { tw, type Definition, type Renderer } from '@proto.ui/core/authoring';
import { baseFact } from '../combobox/base-facts';
import type { asCalendarDay, CalendarPreviousProps } from '@proto.ui/prototypes-base/calendar';
import {
  SHADCN_STYLE_IDS,
  setupShadcnStyleSelection04,
  type ShadcnStyleId,
  type ShadcnStyleProps,
} from '../style-scope';

/** MIT shadcn-ui/ui@3d98900e9b73c45f035f8109e9d41ba6a51685e7:
 * bases/base/ui/calendar.tsx and styles/style-*.css .cn-calendar;
 * new-york-v4/ui/calendar.tsx is an independently read source, not Nova.
 * --spacing(6/7/8) remains 1.5/1.75/2rem through finite spacing tokens.
 * Base selection covers single, multiple and inclusive range segments. Week numbers, dropdown captions,
 * multi-month responsive layout and descendant icon recipes are not claimed.
 * The existing unscoped Nova comparison remains separately bound to the
 * 2026-10-10 base-nova/calendar.json snapshot, SHA256
 * cc9ff16599d1664cec2d6a91ba82d0927953d8eedd51a7d56bba48a6522c28eb.
 * Its p-2 / 1.75rem cells are not a New York baseline.
 */
export const CALENDAR_CELL_SIZE = {
  vega: 'h-8 w-8',
  nova: 'h-7 w-7',
  maia: 'h-8 w-8',
  lyra: 'h-7 w-7',
  mira: 'h-6 w-6',
  luma: 'h-8 w-8',
  sera: 'h-8 w-8',
  rhea: 'h-8 w-8',
  'new-york-v4': 'h-8 w-8',
} as const satisfies Record<ShadcnStyleId, string>;
export const CALENDAR_WEEKDAY_WIDTH = {
  vega: 'w-8',
  nova: 'w-7',
  maia: 'w-8',
  lyra: 'w-7',
  mira: 'w-6',
  luma: 'w-8',
  sera: 'w-8',
  rhea: 'w-8',
  'new-york-v4': 'w-8',
} as const satisfies Record<ShadcnStyleId, string>;
export const CALENDAR_CAPTION_SIZE = {
  vega: 'h-8',
  nova: 'h-7',
  maia: 'h-8',
  lyra: 'h-7',
  mira: 'h-6',
  luma: 'h-8',
  sera: 'h-8',
  rhea: 'h-8',
  'new-york-v4': 'h-8',
} as const satisfies Record<ShadcnStyleId, string>;
export const CALENDAR_CELL_RADIUS = {
  vega: 'rounded-md',
  nova: 'rounded-md',
  maia: 'rounded-[var(--pui-radius-4xl)]',
  lyra: 'rounded-none',
  mira: 'rounded-md',
  luma: 'rounded-[var(--pui-radius-4xl)]',
  sera: 'rounded-none',
  rhea: 'rounded-[var(--pui-radius-2xl)]',
  'new-york-v4': 'rounded-md',
} as const satisfies Record<ShadcnStyleId, string>;
const DAY_PROFILE = {
  vega: 'rounded-md text-sm',
  nova: 'rounded-lg text-sm',
  maia: 'rounded-[var(--pui-radius-4xl)] text-sm',
  lyra: 'rounded-none text-xs',
  mira: 'rounded-md text-xs',
  luma: 'rounded-[var(--pui-radius-4xl)] text-sm',
  sera: 'rounded-none text-xs uppercase tracking-widest',
  rhea: 'rounded-[var(--pui-radius-2xl)] text-sm',
  'new-york-v4': 'rounded-md text-sm',
} as const satisfies Record<ShadcnStyleId, string>;
const DAY_RANGE_START_RADIUS = {
  vega: 'rounded-none rounded-l-md',
  nova: 'rounded-none rounded-l-lg',
  maia: 'rounded-none rounded-l-[var(--pui-radius-4xl)]',
  lyra: 'rounded-none',
  mira: 'rounded-none rounded-l-md',
  luma: 'rounded-none rounded-l-[var(--pui-radius-4xl)]',
  sera: 'rounded-none',
  rhea: 'rounded-none rounded-l-[var(--pui-radius-2xl)]',
  'new-york-v4': 'rounded-none rounded-l-md',
} as const satisfies Record<ShadcnStyleId, string>;
const DAY_RANGE_END_RADIUS = {
  vega: 'rounded-none rounded-r-md',
  nova: 'rounded-none rounded-r-lg',
  maia: 'rounded-none rounded-r-[var(--pui-radius-4xl)]',
  lyra: 'rounded-none',
  mira: 'rounded-none rounded-r-md',
  luma: 'rounded-none rounded-r-[var(--pui-radius-4xl)]',
  sera: 'rounded-none',
  rhea: 'rounded-none rounded-r-[var(--pui-radius-2xl)]',
  'new-york-v4': 'rounded-none rounded-r-md',
} as const satisfies Record<ShadcnStyleId, string>;
const DAY_FOCUS = {
  vega: 'relative z-10 border-ring ring-3 ring-ring/50 forced-colors-focus-outline',
  nova: 'relative z-10 border-ring ring-3 ring-ring/50 forced-colors-focus-outline',
  maia: 'relative z-10 border-ring ring-3 ring-ring/50 forced-colors-focus-outline',
  lyra: 'relative z-10 border-ring ring-1 ring-ring/50 forced-colors-focus-outline',
  mira: 'relative z-10 border-ring ring-2 ring-ring/30 forced-colors-focus-outline',
  luma: 'relative z-10 border-ring ring-3 ring-ring/30 forced-colors-focus-outline',
  sera: 'relative z-10 border-ring ring-2 ring-ring/30 forced-colors-focus-outline',
  rhea: 'relative z-10 border-ring ring-3 ring-ring/30 forced-colors-focus-outline',
  'new-york-v4': 'relative z-10 border-ring ring-3 ring-ring/50 forced-colors-focus-outline',
} as const satisfies Record<ShadcnStyleId, string>;

export type ShadcnCalendarButtonVariant = 'ghost' | 'outline';
export type ShadcnCalendarNavProps = CalendarPreviousProps &
  ShadcnStyleProps & {
    buttonVariant?: ShadcnCalendarButtonVariant;
  };

export function setupCalendarDayVisual(
  def: Definition,
  state: NonNullable<ReturnType<typeof asCalendarDay>['stateHandles']>
) {
  const style = setupShadcnStyleSelection04(def, 'nova');
  const scheme = def.meta.preference('preference.colorScheme');
  const motion = def.meta.preference('preference.reducedMotion');
  const date = baseFact(def, 'date', state.date);
  const selected = baseFact(def, 'selected', state.selected);
  const today = baseFact(def, 'today', state.today);
  const disabled = baseFact(def, 'disabled', state.disabled);
  const hovered = baseFact(def, 'hovered', state.hovered);
  const pressed = baseFact(def, 'pressed', state.pressed);
  const outside = baseFact(def, 'outside', state.outside);
  const focusVisible = baseFact(def, 'focusVisible', state.focusVisible);
  const start = baseFact(def, 'rangeStart', state.rangeStart);
  const end = baseFact(def, 'rangeEnd', state.rangeEnd);
  const middle = baseFact(def, 'rangeMiddle', state.rangeMiddle);
  const pending = baseFact(def, 'rangePending', state.rangePending);
  const hover = def.derive(
    'dayHover',
    (read) => read.get(hovered) && !read.get(disabled) && !read.get(selected)
  );
  def.rule({
    when: () => true,
    style: tw(
      'relative isolate z-10 inline-flex shrink-0 flex-col items-center justify-center gap-1 border-0 p-0 text-center font-normal leading-none outline-none select-none cursor-pointer transition-all'
    ),
  });
  def.rule({
    when: (read) => !read.get(selected) && !read.get(today) && !read.get(hover),
    style: tw('bg-transparent'),
  });
  for (const profile of SHADCN_STYLE_IDS) {
    def.rule({
      when: (read) => read.get(style) === profile,
      style: tw(CALENDAR_CELL_SIZE[profile]),
    });
    def.rule({ when: (read) => read.get(style) === profile, style: tw(DAY_PROFILE[profile]) });
    def.rule({
      when: (read) =>
        read.get(style) === profile && read.get(start) && !read.get(end) && !read.get(pending),
      style: tw(DAY_RANGE_START_RADIUS[profile]),
    });
    def.rule({
      when: (read) => read.get(style) === profile && read.get(end) && !read.get(start),
      style: tw(DAY_RANGE_END_RADIUS[profile]),
    });
    def.rule({
      when: (read) => read.get(style) === profile && read.get(today) && !read.get(selected),
      style: tw(
        profile === 'new-york-v4'
          ? 'bg-accent text-accent-foreground font-medium'
          : 'bg-muted text-foreground font-medium'
      ),
    });
    def.rule({
      when: (read) => read.get(style) === profile && read.get(hover),
      style: tw(
        profile === 'new-york-v4' ? 'bg-accent text-accent-foreground' : 'bg-muted text-foreground'
      ),
    });
    def.rule({
      when: (read) => read.get(style) === profile && read.get(hover) && read.get(scheme) === 'dark',
      style: tw(
        profile === 'new-york-v4'
          ? 'bg-accent/50 text-accent-foreground'
          : 'bg-muted/50 text-foreground'
      ),
    });
    def.rule({
      when: (read) => read.get(style) === profile && read.get(focusVisible),
      style: tw(DAY_FOCUS[profile]),
    });
  }
  def.rule({
    when: (read) => read.get(selected) && !read.get(middle) && !read.get(pending),
    style: tw('bg-primary text-primary-foreground'),
  });
  def.rule({
    when: (read) => read.get(pending),
    style: tw('bg-primary/90 text-primary-foreground ring-2 ring-ring/50'),
  });
  def.rule({
    when: (read) => read.get(middle),
    style: tw('rounded-none bg-accent text-accent-foreground'),
  });
  def.rule({
    when: (read) =>
      read.get(pressed) &&
      !read.get(disabled) &&
      !read.get(selected) &&
      read.get(style) !== 'new-york-v4' &&
      read.get(motion) !== 'reduce',
    style: tw('translate-y-px'),
  });
  def.rule({
    when: (read) => read.get(outside) && !read.get(selected),
    style: tw('text-muted-foreground'),
  });
  def.rule({
    when: (read) => read.get(disabled),
    style: tw('pointer-events-none text-muted-foreground opacity-50'),
  });
  const render = (r: Renderer) => {
    const value = r.get(date);
    return value ? r.el('span', {}, [String(Number(value.slice(-2)))]) : null;
  };
  return { render, start, end, middle, pending, selected, disabled, motion };
}
