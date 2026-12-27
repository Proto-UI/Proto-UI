import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTabsTrigger, TABS_CONTEXT, type TabsTriggerProps } from '@proto.ui/prototypes-base/tabs';
import { DUOSTRAP_TABS_LIST_VARIANT } from './variant-context';

export type FamilyTabsTriggerProps = TabsTriggerProps & { appearance?: 'default' | 'underline' };

const tabsTrigger = definePrototype({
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
  name: 'duostrap-tabs-trigger',
  setup(def) {
    const props = def.props.define({
      appearance: {
        type: 'enum',
        options: ['default', 'underline'] as const,
        default: 'default',
        empty: 'fallback',
      },
    });
    const { selected, hovered, focused, focusVisible, disabled } = asTabsTrigger();
    const colorScheme = def.meta.preference('preference.colorScheme');
    const tabsContext = def.context.consumeOptional(TABS_CONTEXT);
    const variantContext = def.context.consumeOptional(DUOSTRAP_TABS_LIST_VARIANT);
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
        'inline-flex flex-none items-center justify-center gap-1.5 whitespace-nowrap px-[12px] py-[8px] border border-transparent text-[14px] leading-[20px] text-[#08c] select-none outline-none cursor-pointer'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(orientation) === 'horizontal',
      style: tw('mr-[2px] mb-[-1px] rounded-t-[4px]'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(orientation) === 'vertical',
      style: tw('w-full justify-start mb-[2px] mr-[-1px] rounded-l-[4px]'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(colorScheme) === 'dark',
      style: tw('text-ring'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(orientation) === 'horizontal' &&
        (read.get(hovered) || read.get(focused)) &&
        !read.get(selected) &&
        !read.get(disabled),
      style: tw('bg-[#eee] text-[#005580] border-[#eee_#eee_#ddd]'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(orientation) === 'vertical' &&
        (read.get(hovered) || read.get(focused)) &&
        !read.get(selected) &&
        !read.get(disabled),
      style: tw('bg-[#eee] text-[#005580] border-[#eee]'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(colorScheme) === 'dark' &&
        (read.get(hovered) || read.get(focused)) &&
        !read.get(selected) &&
        !read.get(disabled),
      style: tw('bg-secondary text-foreground border-border'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(orientation) === 'horizontal' &&
        read.get(selected),
      style: tw('bg-white text-[#555] border-[#ddd] border-b-transparent cursor-default'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(orientation) === 'vertical' &&
        read.get(selected),
      style: tw('bg-white text-[#555] border-[#eee_#fff_#eee_#eee] cursor-default'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(colorScheme) === 'dark' &&
        read.get(orientation) === 'horizontal' &&
        read.get(selected),
      style: tw('bg-background text-foreground border-border border-b-transparent cursor-default'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(colorScheme) === 'dark' &&
        read.get(orientation) === 'vertical' &&
        read.get(selected),
      style: tw('bg-background text-foreground border-border cursor-default'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(focusVisible),
      style: tw('outline-2 outline-ring outline-offset-2'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(disabled),
      style: tw('text-[#999] cursor-default'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(colorScheme) === 'dark' &&
        read.get(disabled),
      style: tw('text-muted-foreground cursor-default'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'default' &&
        read.get(disabled) &&
        (read.get(hovered) || read.get(focused)),
      style: tw('bg-transparent border-transparent'),
    });
    def.rule({
      when: (read) => read.get(props.appearance) === 'default' && read.get(variant) === 'line',
      style: tw(
        'relative inline-flex flex-none h-auto items-center gap-1.5 whitespace-nowrap rounded-none border-0 border-transparent bg-transparent text-[14px] leading-[20px] font-medium text-muted-foreground shadow-none select-none outline-none cursor-pointer'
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
        read.get(colorScheme) === 'dark' &&
        read.get(selected),
      style: tw('border-ring text-foreground cursor-default'),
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
      style: tw('outline-2 outline-ring outline-offset-2'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(variant) === 'line' &&
        read.get(disabled),
      style: tw('opacity-50 cursor-not-allowed'),
    });
    def.rule({
      when: (read) => read.get(props.appearance) === 'underline',
      style: tw(
        'relative inline-flex flex-none h-auto items-center gap-1.5 whitespace-nowrap rounded-none border-0 border-transparent bg-transparent text-[14px] leading-[20px] font-medium text-muted-foreground shadow-none select-none outline-none cursor-pointer'
      ),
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
        read.get(props.appearance) === 'underline' &&
        read.get(colorScheme) === 'dark' &&
        read.get(selected),
      style: tw('border-ring text-foreground cursor-default'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'underline' && read.get(hovered) && !read.get(disabled),
      style: tw('text-foreground'),
    });
    def.rule({
      when: (read) => read.get(props.appearance) === 'underline' && read.get(focusVisible),
      style: tw('outline-2 outline-ring outline-offset-2'),
    });
    def.rule({
      when: (read) => read.get(props.appearance) === 'underline' && read.get(disabled),
      style: tw('opacity-50 cursor-not-allowed'),
    });
    return (r) => r.slot();
  },
});

export default tabsTrigger;
