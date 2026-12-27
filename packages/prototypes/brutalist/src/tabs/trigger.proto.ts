import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTabsTrigger, TABS_CONTEXT } from '@proto.ui/prototypes-base/tabs';
import {
  BRUTALIST_DISABLED_TOKENS,
  BRUTALIST_FOCUS_TOKENS,
  BRUTALIST_FLAT_MOTION_TOKENS,
} from '../style';
import { BRUTALIST_TABS_LIST_VARIANT } from './variant-context';

const BASE_TOKENS =
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-base border-2 border-transparent px-3 py-1.5 text-sm font-heading font-bold outline-none text-foreground select-none';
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
  name: 'brutalist-tabs-trigger',
  setup(def) {
    const props = def.props.define({
      appearance: {
        type: 'enum',
        options: ['default', 'underline'] as const,
        default: 'default',
        empty: 'fallback',
      },
    });
    const { disabled, hovered, focusVisible, pressed, selected } = asTabsTrigger();
    const tabsContext = def.context.consumeOptional(TABS_CONTEXT);
    const variantContext = def.context.consumeOptional(BRUTALIST_TABS_LIST_VARIANT);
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
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: (read) => read.get(reducedMotion) === 'no-preference',
      style: tw(BRUTALIST_FLAT_MOTION_TOKENS),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) !== 'no-preference',
      style: tw('transition-none'),
    });
    def.rule({
      when: (r) => r.get(pressed) && !r.get(disabled),
      style: tw('opacity-80'),
    });
    def.rule({
      when: (r) => r.get(props.appearance) === 'default' && r.get(variant) === 'default',
      style: tw(BASE_TOKENS),
    });
    def.rule({
      when: (r) =>
        r.get(props.appearance) === 'default' &&
        r.get(variant) === 'default' &&
        r.get(orientation) === 'vertical',
      style: tw('w-full justify-start'),
    });
    def.rule({
      when: (r) =>
        r.get(props.appearance) === 'default' && r.get(variant) === 'default' && r.get(selected),
      style: tw('bg-main text-main-foreground border-black'),
    });
    def.rule({
      when: (r) =>
        r.get(props.appearance) === 'default' &&
        r.get(variant) === 'default' &&
        !r.get(selected) &&
        (r.get(hovered) || r.get(pressed)),
      style: tw('bg-secondary-background border-black'),
    });
    def.rule({
      when: (r) =>
        r.get(props.appearance) === 'default' &&
        r.get(variant) === 'default' &&
        r.get(focusVisible),
      style: tw(BRUTALIST_FOCUS_TOKENS),
    });
    def.rule({
      when: (r) =>
        r.get(props.appearance) === 'default' && r.get(variant) === 'default' && r.get(disabled),
      style: tw(BRUTALIST_DISABLED_TOKENS),
    });
    def.rule({
      when: (r) => r.get(props.appearance) === 'default' && r.get(variant) === 'line',
      style: tw(
        'relative inline-flex flex-none h-auto items-center gap-1.5 whitespace-nowrap rounded-none border-0 border-transparent bg-transparent text-sm font-heading font-bold text-muted-foreground shadow-none select-none outline-none cursor-pointer'
      ),
    });
    def.rule({
      when: (r) =>
        r.get(props.appearance) === 'default' &&
        r.get(variant) === 'line' &&
        r.get(orientation) === 'horizontal',
      style: tw('justify-center border-b-2 px-1 pt-1 pb-1.5'),
    });
    def.rule({
      when: (r) =>
        r.get(props.appearance) === 'default' &&
        r.get(variant) === 'line' &&
        r.get(orientation) === 'vertical',
      style: tw('w-full justify-start border-l-2 pl-3 py-1.5'),
    });
    def.rule({
      when: (r) =>
        r.get(props.appearance) === 'default' && r.get(variant) === 'line' && r.get(selected),
      style: tw('border-foreground text-foreground cursor-default'),
    });
    def.rule({
      when: (r) =>
        r.get(props.appearance) === 'default' &&
        r.get(variant) === 'line' &&
        r.get(hovered) &&
        !r.get(selected) &&
        !r.get(disabled),
      style: tw('bg-secondary-background text-foreground'),
    });
    def.rule({
      when: (r) =>
        r.get(props.appearance) === 'default' && r.get(variant) === 'line' && r.get(focusVisible),
      style: tw(BRUTALIST_FOCUS_TOKENS),
    });
    def.rule({
      when: (r) =>
        r.get(props.appearance) === 'default' && r.get(variant) === 'line' && r.get(disabled),
      style: tw(BRUTALIST_DISABLED_TOKENS),
    });
    def.rule({
      when: (r) => r.get(props.appearance) === 'underline',
      style: tw(
        'relative inline-flex flex-none h-auto items-center gap-1.5 whitespace-nowrap rounded-none border-0 border-transparent bg-transparent text-sm font-heading font-bold text-muted-foreground shadow-none select-none outline-none'
      ),
    });
    def.rule({
      when: (r) => r.get(props.appearance) === 'underline' && r.get(orientation) === 'horizontal',
      style: tw('justify-center border-b-2 px-0 pt-1 pb-1.5'),
    });
    def.rule({
      when: (r) => r.get(props.appearance) === 'underline' && r.get(orientation) === 'vertical',
      style: tw('w-full justify-start border-l-2 pl-3 py-1.5'),
    });
    def.rule({
      when: (r) => r.get(props.appearance) === 'underline' && r.get(selected),
      style: tw('border-foreground text-foreground'),
    });
    def.rule({
      when: (r) => r.get(props.appearance) === 'underline' && r.get(hovered) && !r.get(disabled),
      style: tw('text-foreground'),
    });
    def.rule({
      when: (r) => r.get(props.appearance) === 'underline' && r.get(focusVisible),
      style: tw(BRUTALIST_FOCUS_TOKENS),
    });
    def.rule({
      when: (r) => r.get(props.appearance) === 'underline' && r.get(disabled),
      style: tw(BRUTALIST_DISABLED_TOKENS),
    });
    return (r) => r.slot();
  },
});
export default tabsTrigger;
