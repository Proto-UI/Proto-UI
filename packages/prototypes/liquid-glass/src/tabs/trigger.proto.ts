import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTabsTrigger, TABS_CONTEXT, type TabsTriggerProps } from '@proto.ui/prototypes-base/tabs';
import { BAR_FAMILY } from '../held-bar.proto';
import {
  COMMAND_DISABLED,
  COMMAND_FOCUS,
  COMMAND_FOCUS_INSET,
  COMMAND_PRESS,
} from '../interactive-surface';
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
    const { selected, hovered, pressed, focusVisible, disabled } = asTabsTrigger();
    def.anatomy.claim(BAR_FAMILY, { role: 'part' });
    def.event.on(
      'pointer.down',
      def.action('tellBar', (run) => {
        if (run.get(disabled)) return;
        const bars = run.anatomy.order.partsOf(BAR_FAMILY, 'root');
        if (bars.length > 0) bars.at(0).call('hold');
      })
    );
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const tabsContext = def.context.consumeOptional(TABS_CONTEXT);
    const variantContext = def.context.consumeOptional(LIQUID_GLASS_TABS_LIST_VARIANT);
    const orientation = def.state.define<'horizontal' | 'vertical'>('orientation', {
      initialize: () => 'horizontal',
    });
    const variant = def.state.define<'default' | 'line'>('variant', {
      initialize: () => 'default',
    });
    const sync = def.action('syncTabsContext', (run) => {
      const tabs = run.get(tabsContext);
      const list = run.get(variantContext);
      run.set(orientation, tabs.kind === 'some' ? tabs.value.orientation : 'horizontal');
      run.set(variant, list.kind === 'some' ? list.value.variant : 'default');
    });
    def.observe([tabsContext, variantContext], sync);
    def.lifecycle.onCreated(sync);

    def.rule({
      when: (read) => read.get(props.appearance) === 'default' && read.get(variant) === 'default',
      style: tw(
        'inline-flex flex-none items-center justify-center gap-2 whitespace-nowrap border border-transparent px-3.5 py-1.5 text-sm font-medium text-muted-foreground select-none outline-none cursor-pointer transition-[color,box-shadow,background-color] duration-150'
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
        read.get(selected),
      style: tw(
        'bg-background text-foreground border-border/60 ring-1 ring-inset ring-foreground/10 shadow-sm cursor-default'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(hovered) &&
        !read.get(selected) &&
        !read.get(pressed) &&
        !read.get(disabled),
      style: tw('text-foreground bg-foreground/5'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(pressed) &&
        !read.get(disabled),
      style: tw(COMMAND_PRESS),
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
      style: tw(`${COMMAND_DISABLED} text-muted-foreground`),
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
