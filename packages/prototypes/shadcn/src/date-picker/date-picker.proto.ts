import { createContextKey, definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asPopoverRoot } from '@proto.ui/prototypes-base/popover/root/proto';
import { asPopoverTrigger } from '@proto.ui/prototypes-base/popover/trigger/proto';
import datePickerContentProto from './content.proto';
import {
  asDatePickerRoot,
  asDatePickerTrigger,
  asDatePickerDay,
  asDatePickerValue,
  type DatePickerRootProps,
  type DatePickerRootExposes,
  type DatePickerTriggerProps,
  type DatePickerTriggerExposes,
  type DatePickerContentProps,
  type DatePickerContentExposes,
  type DatePickerDayProps,
  type DatePickerDayExposes,
  type DatePickerValueProps,
  type DatePickerValueExposes,
} from '@proto.ui/prototypes-base/date-picker';
import {
  SHADCN_STYLE_IDS,
  setupShadcnStyleSelection04,
  type ShadcnStyleId,
  type ShadcnStyleProps,
} from '../style-scope';
import { setupCalendarDayVisual } from '../calendar/visual';
import {
  NAV_PROFILE,
  NAV_OUTLINE,
  NAV_OUTLINE_DARK,
  NAV_OUTLINE_HOVER,
  NAV_OUTLINE_HOVER_DARK,
} from '../calendar/navigation-04';
import { baseFact, setupBaseStyleScope } from '../combobox/base-facts';
export type * from '@proto.ui/prototypes-base/date-picker';
export type ShadcnDatePickerRootProps = DatePickerRootProps & ShadcnStyleProps;
export type ShadcnDatePickerTriggerProps = DatePickerTriggerProps & ShadcnStyleProps;
export type ShadcnDatePickerContentProps = DatePickerContentProps & ShadcnStyleProps;
export type ShadcnDatePickerDayProps = DatePickerDayProps & ShadcnStyleProps;
export type ShadcnDatePickerValueProps = DatePickerValueProps;

const DATE_PICKER_PRESENTATION = createContextKey<{ open: boolean; empty: boolean }>(
  'shadcn-date-picker-presentation'
);

/** MIT shadcn-ui/ui@3d98900e9b73c45f035f8109e9d41ba6a51685e7
 * bases/base/ui/{button,popover,calendar}.tsx、style-*.css 和 new-york-v4/ui。
 * 复用 Calendar 的导航按钮配方，弹层触发器保留独立尺寸和焦点样式。
 */
const TRIGGER_SIZE = {
  vega: 'h-9 gap-1.5 px-2.5',
  nova: 'h-8 gap-1.5 px-2.5',
  maia: 'h-9 gap-1.5 px-3',
  lyra: 'h-8 gap-1.5 px-2.5',
  mira: 'h-7 gap-1 px-2',
  luma: 'h-9 gap-1.5 px-3',
  sera: 'h-10 gap-1.5 px-6',
  rhea: 'h-8 gap-1.5 px-3',
  'new-york-v4': 'h-9 gap-2 px-4 py-2',
} as const satisfies Record<ShadcnStyleId, string>;

export const datePickerRoot = definePrototype({
  name: 'shadcn-date-picker-root',
  setup(def) {
    const behavior = asDatePickerRoot();
    const calendar = behavior.getAsHookHandle?.('as-calendar-root')?.stateHandles;
    // Base 已安装同一 0.4 Hook，直接取回该实例的句柄。
    const { open } = asPopoverRoot();
    if (!calendar) throw new Error('[shadcn-date-picker] Root facts unavailable.');
    const count = baseFact(def, 'selectedCount', calendar.selectedCount);
    const direction = baseFact(def, 'direction', calendar.direction);
    def.context.provide(DATE_PICKER_PRESENTATION, (read) => ({
      open: read.get(open),
      empty: read.get(count) === 0,
    }));
    setupBaseStyleScope(def);
    def.rule({ when: () => true, style: tw('inline-grid min-w-0 max-w-full text-foreground') });
    def.rule({ when: (read) => read.get(direction) === 'ltr', style: tw('direction-ltr') });
    def.rule({ when: (read) => read.get(direction) === 'rtl', style: tw('direction-rtl') });
    return (r) => r.slot();
  },
}) as Prototype<ShadcnDatePickerRootProps, DatePickerRootExposes>;
export { datePickerRoot as shadcnDatePickerRoot };

export const datePickerTrigger = definePrototype({
  name: 'shadcn-date-picker-trigger',
  setup(def) {
    asDatePickerTrigger();
    const { disabled, hovered, focusVisible: focus } = asPopoverTrigger();
    const presentation = def.context.consumeOptional(DATE_PICKER_PRESENTATION);
    const open = def.derive('datePickerExpandedPaint', (read) => {
      const value = read.get(presentation);
      return value.kind === 'some' && value.value.open;
    });
    const empty = def.derive('datePickerEmptyPaint', (read) => {
      const value = read.get(presentation);
      return value.kind !== 'some' || value.value.empty;
    });
    const style = setupShadcnStyleSelection04(def, 'nova');
    const scheme = def.meta.preference('preference.colorScheme');
    const motion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw(
        'inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-all outline-none select-none cursor-pointer text-foreground'
      ),
    });
    for (const id of SHADCN_STYLE_IDS) {
      def.rule({ when: (read) => read.get(style) === id, style: NAV_PROFILE[id] });
      def.rule({ when: (read) => read.get(style) === id, style: tw(TRIGGER_SIZE[id]) });
      def.rule({ when: (read) => read.get(style) === id, style: NAV_OUTLINE[id] });
      def.rule({
        when: (read) => read.get(style) === id && read.get(scheme) === 'dark',
        style: NAV_OUTLINE_DARK[id],
      });
      def.rule({
        when: (read) => read.get(style) === id && read.get(hovered) && !read.get(disabled),
        style: NAV_OUTLINE_HOVER[id],
      });
      def.rule({
        when: (read) =>
          read.get(style) === id &&
          read.get(hovered) &&
          !read.get(disabled) &&
          read.get(scheme) === 'dark',
        style: NAV_OUTLINE_HOVER_DARK[id],
      });
      if (id !== 'new-york-v4')
        def.rule({
          when: (read) => read.get(style) === id && read.get(open),
          style: tw('bg-muted text-foreground'),
        });
      def.rule({
        when: (read) => read.get(style) === id && read.get(focus),
        style: tw(
          id === 'lyra'
            ? 'border-ring ring-1 ring-ring/50'
            : id === 'mira' || id === 'sera'
              ? 'border-ring ring-2 ring-ring/30'
              : 'border-ring ring-3 ring-ring/50'
        ),
      });
    }
    def.rule({ when: (read) => read.get(focus), style: tw('forced-colors-focus-outline') });
    def.rule({ when: (read) => read.get(disabled), style: tw('pointer-events-none opacity-50') });
    def.rule({ when: () => true, style: tw('justify-between text-start cursor-pointer') });
    def.rule({ when: (read) => read.get(style) !== 'sera', style: tw('font-normal') });
    def.rule({
      when: (read) => read.get(empty) && !read.get(disabled),
      style: tw('text-muted-foreground'),
    });
    def.rule({ when: (read) => read.get(motion) === 'reduce', style: tw('transition-none') });
    return (r) => r.slot();
  },
}) as Prototype<ShadcnDatePickerTriggerProps, DatePickerTriggerExposes>;
export { datePickerTrigger as shadcnDatePickerTrigger };

export const datePickerContent: Prototype<ShadcnDatePickerContentProps, DatePickerContentExposes> =
  datePickerContentProto as Prototype<ShadcnDatePickerContentProps, DatePickerContentExposes>;
export { datePickerContent as shadcnDatePickerContent };

export const datePickerDay = definePrototype({
  name: 'shadcn-date-picker-day',
  setup(def) {
    const behavior = asDatePickerDay();
    const state = behavior.getAsHookHandle?.('as-calendar-day')?.stateHandles;
    if (!state) throw new Error('[shadcn-date-picker] Day state unavailable.');
    const day = setupCalendarDayVisual(def, state);
    def.rule({
      when: (read) =>
        read.get(day.pending) &&
        !read.get(day.selected) &&
        !read.get(day.middle) &&
        !read.get(day.disabled),
      style: tw('bg-accent/50 text-accent-foreground'),
    });
    def.rule({
      when: (read) => read.get(day.start) || read.get(day.end),
      style: tw('font-medium'),
    });
    def.rule({ when: (read) => read.get(day.motion) === 'reduce', style: tw('transition-none') });
    return day.render;
  },
}) as Prototype<ShadcnDatePickerDayProps, DatePickerDayExposes>;
export { datePickerDay as shadcnDatePickerDay };

export const datePickerValue = definePrototype({
  name: 'shadcn-date-picker-value',
  setup(def) {
    const behavior = asDatePickerValue();
    const display = baseFact(def, 'displayValue', behavior.getState!('displayValue')!);
    def.rule({ when: () => true, style: tw('min-w-0 text-start') });
    return (r) => r.el('span', {}, [r.get(display)]);
  },
}) as Prototype<ShadcnDatePickerValueProps, DatePickerValueExposes>;
export { datePickerValue as shadcnDatePickerValue };
