import {
  createContextKey,
  definePrototype,
  tw,
  type Prototype,
  type RunHandle,
} from '@proto.ui/core';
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
  setupShadcnStyleScope,
  setupShadcnStyleSelection,
  type ShadcnStyleId,
  type ShadcnStyleProps,
} from '../style-scope';
import { setupCalendarDayVisual } from '../calendar/visual';
import { setupCollectionActionVisual } from '../toolbar/action-visual';
export type * from '@proto.ui/prototypes-base/date-picker';
export type ShadcnDatePickerRootProps = DatePickerRootProps & ShadcnStyleProps;
export type ShadcnDatePickerTriggerProps = DatePickerTriggerProps & ShadcnStyleProps;
export type ShadcnDatePickerContentProps = DatePickerContentProps & ShadcnStyleProps;
export type ShadcnDatePickerDayProps = DatePickerDayProps & ShadcnStyleProps;
export type ShadcnDatePickerValueProps = DatePickerValueProps;

const DATE_PICKER_PRESENTATION = createContextKey<{ open: boolean; empty: boolean }>(
  'shadcn-date-picker-presentation'
);

/** Proto composition, not an upstream standalone DatePicker API.
 * MIT shadcn-ui/ui@3d98900e9b73c45f035f8109e9d41ba6a51685e7:
 * bases/base/ui/{button,popover,calendar}.tsx, style-*.css .cn-popover-content,
 * and the separately read new-york-v4/ui/{button,popover,calendar}.tsx.
 * Root/Value are semantic composition owners, not additional popup surfaces.
 * Content realizes Calendar's padding on the existing popup host. It does not
 * instantiate another Calendar Root or add the generic Popover's padding too.
 * Source portal/side motion remains a separate acceptance axis.
 */
export const datePickerRoot = definePrototype<ShadcnDatePickerRootProps, DatePickerRootExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-grid',
        vue3: 'inline-grid',
        vue2: 'inline-grid',
        'web-components': 'inline-grid',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-date-picker-root',
  modules: asDatePickerRoot.modules,
  setup(def) {
    const behavior = asDatePickerRoot();
    const calendar = behavior.getAsHookHandle?.('as-calendar-root')?.stateHandles;
    const open = behavior.getAsHookHandle?.('as-popover-root')?.stateHandles?.open;
    if (!calendar || !open) throw new Error('[shadcn-date-picker] Root facts unavailable.');
    def.context.provide(DATE_PICKER_PRESENTATION, { open: false, empty: true });
    def.context.subscribe(DATE_PICKER_PRESENTATION);
    const syncPresentation = (run: RunHandle<ShadcnDatePickerRootProps>) => {
      const nextOpen = open.get();
      const nextEmpty = calendar.selectedCount.get() === 0;
      const current = run.context.read(DATE_PICKER_PRESENTATION);
      if (current.open !== nextOpen || current.empty !== nextEmpty) {
        run.context.update(DATE_PICKER_PRESENTATION, { open: nextOpen, empty: nextEmpty });
      }
    };
    open.watch((run, event) => {
      if (event.type === 'next') syncPresentation(run);
    });
    calendar.selectedCount.watch((run, event) => {
      if (event.type === 'next') syncPresentation(run);
    });
    def.lifecycle.onCreated(syncPresentation);
    def.lifecycle.onMounted(syncPresentation);
    setupShadcnStyleScope(def);
    def.feedback.style.use(tw('inline-grid min-w-0 max-w-full text-foreground'));
    def.rule({
      when: (w) => w.state(calendar.direction).eq('ltr'),
      intent: (i) => i.feedback.style.use(tw('direction-ltr')),
    });
    def.rule({
      when: (w) => w.state(calendar.direction).eq('rtl'),
      intent: (i) => i.feedback.style.use(tw('direction-rtl')),
    });
    return behavior.render;
  },
});
export { datePickerRoot as shadcnDatePickerRoot };

export const datePickerTrigger = definePrototype<
  ShadcnDatePickerTriggerProps,
  DatePickerTriggerExposes
>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'shadcn-date-picker-trigger',
  modules: asDatePickerTrigger.modules,
  setup(def) {
    const behavior = asDatePickerTrigger();
    const state = behavior.getAsHookHandle?.('as-popover-trigger')?.stateHandles;
    if (!state) throw new Error('[shadcn-date-picker] Trigger state unavailable.');
    const open = def.state.bool('datePickerExpandedPaint', false);
    const empty = def.state.bool('datePickerEmptyPaint', true);
    const syncPresentation = (run: RunHandle<ShadcnDatePickerTriggerProps>) => {
      const presentation = run.context.tryRead(DATE_PICKER_PRESENTATION);
      open.set(presentation?.open ?? false, 'date picker observed open');
      empty.set(presentation?.empty ?? true, 'date picker observed empty');
    };
    def.context.trySubscribe(DATE_PICKER_PRESENTATION, syncPresentation);
    def.lifecycle.onCreated(syncPresentation);
    def.lifecycle.onMounted(syncPresentation);
    const style = setupCollectionActionVisual(
      def,
      {
        disabled: state.disabled,
        focusVisible: state.focusVisible,
        hovered: state.hovered,
        pressed: state.pressed,
        open,
      },
      'outline',
      false,
      true
    );
    def.feedback.style.use(tw('justify-between text-start cursor-pointer'));
    def.rule({
      when: (w) => w.not(w.state(style).eq('sera')),
      intent: (i) => i.feedback.style.use(tw('font-normal')),
    });
    def.rule({
      when: (w) => w.all(w.state(empty).eq(true), w.state(state.disabled).eq(false)),
      intent: (i) => i.feedback.style.use(tw('text-muted-foreground')),
    });
    def.rule({
      when: (w) => w.meta('preference.reducedMotion').eq('reduce'),
      intent: (i) => i.feedback.style.use(tw('transition-none')),
    });
    return behavior.render;
  },
});
export { datePickerTrigger as shadcnDatePickerTrigger };

export const datePickerContent: Prototype<ShadcnDatePickerContentProps, DatePickerContentExposes> =
  datePickerContentProto as Prototype<ShadcnDatePickerContentProps, DatePickerContentExposes>;
export { datePickerContent as shadcnDatePickerContent };

export const datePickerDay = definePrototype<ShadcnDatePickerDayProps, DatePickerDayExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'shadcn-date-picker-day',
  modules: asDatePickerDay.modules,
  setup(def) {
    const behavior = asDatePickerDay();
    const state = behavior.getAsHookHandle?.('as-calendar-day')?.stateHandles;
    if (!state) throw new Error('[shadcn-date-picker] Day state unavailable.');
    setupCalendarDayVisual(def, state);
    def.rule({
      when: (w) =>
        w.all(
          w.state(state.rangePending).eq(true),
          w.state(state.selected).eq(false),
          w.state(state.rangeMiddle).eq(false),
          w.state(state.disabled).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw('bg-accent/50 text-accent-foreground')),
    });
    def.rule({
      when: (w) => w.any(w.state(state.rangeStart).eq(true), w.state(state.rangeEnd).eq(true)),
      intent: (i) => i.feedback.style.use(tw('font-medium')),
    });
    def.rule({
      when: (w) => w.meta('preference.reducedMotion').eq('reduce'),
      intent: (i) => i.feedback.style.use(tw('transition-none')),
    });
    return behavior.render;
  },
});
export { datePickerDay as shadcnDatePickerDay };

export const datePickerValue = definePrototype<ShadcnDatePickerValueProps, DatePickerValueExposes>({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-date-picker-value',
  modules: asDatePickerValue.modules,
  setup(def) {
    const behavior = asDatePickerValue();
    // Text inherits its actual Trigger's typography and empty color, including Mira and Sera.
    def.feedback.style.use(tw('min-w-0 text-start'));
    return behavior.render;
  },
});
export { datePickerValue as shadcnDatePickerValue };
