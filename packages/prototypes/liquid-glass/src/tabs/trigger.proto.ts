import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asTabsTrigger,
  TABS_CONTEXT,
  TABS_FAMILY,
  type TabsTriggerProps,
} from '@proto.ui/prototypes-base/tabs';
import { BAR_FAMILY } from '../held-bar.proto';
import { COMMAND_DISABLED, COMMAND_FOCUS, COMMAND_FOCUS_INSET } from '../interactive-surface';
import { FILL_FLAT_PRESSED, FILL_PROMINENT, FILL_PROMINENT_STRONG } from '../overlay-surface';
import { TYPE_FINE_BODY } from '../type-scale';
import { LIQUID_GLASS_TABS_LIST_VARIANT } from './variant-context';

export type FamilyTabsTriggerProps = TabsTriggerProps & { appearance?: 'default' | 'underline' };

const tabsTrigger = definePrototype({
  name: 'liquid-glass-tabs-trigger',
  setup(def) {
    const props = def.props.define({
      appearance: {
        type: 'enum',
        options: ['default', 'underline'] as const,
        default: 'default',
        empty: 'fallback',
      },
    });
    const { selected, marked, underHand, hovered, pressed, focusVisible, disabled } =
      asTabsTrigger();
    def.anatomy.claim(BAR_FAMILY, { role: 'part' });
    def.event.on(
      'pointer.down',
      def.action('tellBar', (run) => {
        if (run.get(disabled)) return;
        const bars = run.anatomy.order.partsOf(BAR_FAMILY, 'root');
        if (bars.length > 0) bars.at(0).call('hold');
      })
    );
    const profile = def.meta.preference('preference.controlProfile');
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    const colorScheme = def.meta.preference('preference.colorScheme');
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const tabsContext = def.context.consumeOptional(TABS_CONTEXT);
    const variantContext = def.context.consumeOptional(LIQUID_GLASS_TABS_LIST_VARIANT);
    const orientation = def.state.define<'horizontal' | 'vertical'>('orientation', {
      initialize: () => 'horizontal',
    });
    const variant = def.state.define<'default' | 'line' | 'bar'>('variant', {
      initialize: () => 'default',
    });
    const prominence = def.state.define<'regular' | 'prominent'>('prominence', {
      initialize: () => 'regular',
    });
    const sync = def.action('syncTabsContext', (run) => {
      const tabs = run.get(tabsContext);
      const list = run.get(variantContext);
      run.set(orientation, tabs.kind === 'some' ? tabs.value.orientation : 'horizontal');
      run.set(variant, list.kind === 'some' ? list.value.variant : 'default');
      run.set(
        prominence,
        list.kind === 'some' && list.value.prominence === 'prominent' ? 'prominent' : 'regular'
      );
    });
    def.observe([tabsContext, variantContext], sync);
    def.lifecycle.onCreated(sync);
    const blueSelected = def.derive(
      'blueSelected',
      (read) => read.get(profile) === 'fine' || read.get(prominence) === 'prominent'
    );

    // Borderless segmented tab; selected sits as a flat fill (grey on iOS, blue on macOS or prominent).
    def.rule({
      when: (read) => read.get(props.appearance) === 'default' && read.get(variant) === 'default',
      style: tw(
        'inline-flex box-border flex-none items-center justify-center gap-2 whitespace-nowrap px-3.5 py-1.5 text-sm font-normal text-muted-foreground select-none outline-none cursor-pointer transition-[color,box-shadow,background-color] duration-150'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(orientation) === 'horizontal',
      style: tw('rounded-full'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(orientation) === 'vertical',
      style: tw('w-full justify-start rounded-xl'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(profile) === 'fine',
      style: tw(`min-h-6 rounded-[6px] px-3 py-1 ${TYPE_FINE_BODY}`),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(hovered) &&
        !read.get(selected) &&
        !read.get(pressed) &&
        !read.get(disabled),
      style: tw('text-foreground bg-fill'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(selected) &&
        !read.get(blueSelected),
      style: tw('bg-segmented-selected text-foreground font-medium shadow-sm cursor-default'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(selected) &&
        !read.get(blueSelected) &&
        read.get(colorScheme) === 'dark',
      style: tw('bg-segmented-mark/47'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(selected) &&
        read.get(blueSelected),
      style: tw(`${FILL_PROMINENT} font-medium shadow-none cursor-default`),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(pressed) &&
        !read.get(disabled) &&
        !(read.get(selected) && read.get(blueSelected)),
      style: tw(FILL_FLAT_PRESSED),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(selected) &&
        read.get(blueSelected) &&
        read.get(pressed) &&
        !read.get(disabled),
      style: tw('bg-primary/80'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(selected) &&
        !read.get(blueSelected) &&
        (read.get(contrast) === 'more' || read.get(forcedColors) === 'active'),
      style: tw('ring-1 ring-inset ring-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(selected) &&
        read.get(blueSelected) &&
        read.get(contrast) === 'more',
      style: tw(FILL_PROMINENT_STRONG),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(focusVisible),
      style: tw(COMMAND_FOCUS_INSET),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(disabled),
      style: tw(COMMAND_DISABLED),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(disabled) &&
        !(read.get(selected) && read.get(blueSelected)),
      style: tw('text-muted-foreground'),
    });

    // The lens of the bar marks the tab, and the one that it is over takes the colour. Without an
    // Indicator the selected tab marks itself.
    const hasMark = def.state.define<boolean>('hasMark', { initialize: () => false });
    const seek = def.action('seekMark', (run) =>
      run.set(hasMark, run.anatomy.order.partsOf(TABS_FAMILY, 'indicator').length > 0)
    );
    def.lifecycle.onCreated(seek);
    def.anatomy.subscribeParts(TABS_FAMILY, 'indicator', (run, marks) =>
      run.set(hasMark, marks.length > 0)
    );

    // Apple's tab, 94 x 54, an icon of 28 over a label of 10 on 12. Neighbours overlap by 8.
    def.rule({
      when: (read) => read.get(props.appearance) === 'default' && read.get(variant) === 'bar',
      style: tw(
        'relative z-10 inline-flex box-border min-w-0 w-[94px] h-[54px] mx-[-4px] flex-col items-center justify-center gap-[3px] pt-px rounded-full text-[0.625rem] leading-[0.75rem] font-medium whitespace-nowrap select-none outline-none cursor-pointer'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' && read.get(variant) === 'bar' && read.get(marked),
      style: tw('font-semibold text-primary-ink'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'bar' &&
        read.get(selected) &&
        !read.get(hasMark),
      style: tw('bg-foreground/9'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'bar' &&
        read.get(selected) &&
        !read.get(hasMark) &&
        read.get(colorScheme) === 'dark',
      style: tw('bg-foreground/18'),
    });
    // Apple's blue reaches only about 3:1 here. Hosts that cannot say that nobody asked for more
    // contrast keep the stronger one.
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'bar' &&
        read.get(marked) &&
        read.get(contrast) === 'no-preference',
      style: tw('text-primary-bar'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'bar' &&
        read.get(focusVisible),
      style: tw(COMMAND_FOCUS_INSET),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'bar' &&
        read.get(disabled),
      style: tw(`${COMMAND_DISABLED} text-muted-foreground`),
    });

    // Apple's icon and label grow under the lens, 1.16 times.
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'bar' &&
        read.get(reducedMotion) === 'no-preference',
      style: tw('transition-transform duration-200'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'bar' &&
        read.get(underHand) &&
        read.get(reducedMotion) === 'no-preference',
      style: tw('scale-[1.16]'),
    });

    // P-LIQUID-GLASS-TABS-TRIGGER-VARIANT — Liquid Glass line trigger.
    def.rule({
      when: (read) => read.get(props.appearance) === 'default' && read.get(variant) === 'line',
      style: tw(
        'relative inline-flex flex-none h-auto items-center gap-1.5 whitespace-nowrap rounded-none border-0 border-transparent bg-transparent text-sm font-medium text-muted-foreground shadow-none select-none outline-none cursor-pointer transition-colors duration-150'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'line' &&
        read.get(orientation) === 'horizontal',
      style: tw('justify-center border-b-2 px-0 py-1.5'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'line' &&
        read.get(orientation) === 'vertical',
      style: tw('w-full justify-start border-l-2 pl-3 py-1.5'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'line' &&
        read.get(selected),
      style: tw('border-primary text-foreground cursor-default'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'line' &&
        read.get(hovered) &&
        !read.get(disabled),
      style: tw('text-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'line' &&
        read.get(focusVisible),
      style: tw(COMMAND_FOCUS),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'line' &&
        read.get(disabled),
      style: tw(`${COMMAND_DISABLED} text-muted-foreground`),
    });

    def.rule({
      when: (read) => read.get(props.appearance) === 'underline',
      style: tw(
        'relative inline-flex flex-none h-auto items-center gap-1.5 whitespace-nowrap rounded-none border-0 border-transparent bg-transparent text-sm font-medium text-muted-foreground shadow-none select-none outline-none cursor-pointer transition-colors duration-150'
      ),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'underline' && read.get(orientation) === 'horizontal',
      style: tw('justify-center border-b-2 px-0 py-1.5'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'underline' && read.get(orientation) === 'vertical',
      style: tw('w-full justify-start border-l-2 pl-3 py-1.5'),
    });
    def.rule({
      when: (read) => read.get(props.appearance) === 'underline' && read.get(selected),
      style: tw('border-primary text-foreground cursor-default'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'underline' && read.get(hovered) && !read.get(disabled),
      style: tw('text-foreground'),
    });
    def.rule({
      when: (read) => read.get(props.appearance) === 'underline' && read.get(focusVisible),
      style: tw(COMMAND_FOCUS),
    });
    def.rule({
      when: (read) => read.get(props.appearance) === 'underline' && read.get(disabled),
      style: tw(`${COMMAND_DISABLED} text-muted-foreground`),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default tabsTrigger;
