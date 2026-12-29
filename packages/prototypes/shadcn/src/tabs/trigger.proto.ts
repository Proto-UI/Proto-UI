import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTabsTrigger, TABS_CONTEXT } from '@proto.ui/prototypes-base/tabs';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { TAB_TRIGGER_RECIPES, TAB_TRIGGER_VERTICAL } from './visual';
import { TABS_LIST_VARIANT } from './visual-authoring';

const tabsTrigger = definePrototype({
  name: 'shadcn-tabs-trigger',
  setup(def) {
    const props = def.props.define({
      appearance: {
        type: 'enum',
        options: ['default', 'underline'] as const,
        default: 'default',
        empty: 'fallback',
      },
    });
    const { disabled, hovered, focusVisible, selected } = asTabsTrigger();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    const tabs = def.context.consume(TABS_CONTEXT);
    const list = def.context.consumeOptional(TABS_LIST_VARIANT);
    const vertical = def.derive<boolean>(
      'vertical',
      (read) => read.get(tabs).orientation === 'vertical'
    );
    const line = def.derive<boolean>('line', (read) => {
      const scope = read.get(list);
      return scope.kind === 'some' && scope.value.variant === 'line';
    });
    const colorScheme = def.meta.preference('preference.colorScheme');
    const shadow = def.derive<boolean>(
      'shadow',
      (read) =>
        read.get(style) === 'vega' ||
        read.get(style) === 'nova' ||
        read.get(style) === 'new-york-v4'
    );
    const canTintBorder = def.derive<boolean>(
      'canTintBorder',
      (read) => read.get(style) !== 'luma' && read.get(style) !== 'rhea'
    );
    const lineIndication = def.declareDecoration();

    def.rule({
      when: (read) => read.get(props.appearance) === 'default',
      style: tw(
        'relative inline-flex h-[calc(100%_-_1px)] flex-1 items-center justify-center whitespace-nowrap text-foreground/60 transition-all select-none border border-transparent outline-none'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        (read.get(style) === 'vega' || read.get(style) === 'new-york-v4'),
      style: tw('gap-1.5 rounded-md px-2 py-1 text-sm font-medium'),
    });
    for (let i = 0; i < TAB_TRIGGER_RECIPES.length; i++) {
      const profile = TAB_TRIGGER_RECIPES[i]![0];
      const tokens = TAB_TRIGGER_RECIPES[i]![1];
      def.rule({
        when: (read) => read.get(props.appearance) === 'default' && read.get(style) === profile,
        style: tw(tokens),
      });
    }
    def.rule({
      when: (read) => read.get(props.appearance) === 'default' && read.get(vertical),
      style: tw('w-full justify-start'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(vertical) &&
        (read.get(style) === 'lyra' || read.get(style) === 'mira'),
      style: tw('py-[0.3125rem]'),
    });
    for (let i = 0; i < TAB_TRIGGER_VERTICAL.length; i++) {
      const profile = TAB_TRIGGER_VERTICAL[i]![0];
      const tokens = TAB_TRIGGER_VERTICAL[i]![1];
      def.rule({
        when: (read) =>
          read.get(props.appearance) === 'default' &&
          read.get(vertical) &&
          read.get(style) === profile,
        style: tw(tokens),
      });
    }
    def.rule({
      when: (read) => read.get(props.appearance) === 'default' && read.get(colorScheme) === 'dark',
      style: tw('text-muted-foreground'),
    });
    def.rule({
      when: (read) => read.get(props.appearance) === 'default' && read.get(hovered),
      style: tw('text-foreground'),
    });
    def.rule({
      when: (read) => read.get(props.appearance) === 'default' && read.get(selected),
      style: tw('bg-background text-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        !read.get(line) &&
        read.get(selected) &&
        read.get(shadow),
      style: tw('shadow-sm'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(line) &&
        read.get(selected) &&
        read.get(shadow),
      style: tw('shadow-none'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(selected) &&
        read.get(colorScheme) === 'dark',
      style: tw('bg-input/30 text-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(selected) &&
        read.get(colorScheme) === 'dark' &&
        read.get(canTintBorder),
      style: tw('border-input'),
    });
    def.rule({
      when: (read) => read.get(props.appearance) === 'default' && read.get(line),
      style: tw('bg-transparent'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(line) &&
        read.get(selected) &&
        read.get(colorScheme) === 'dark',
      style: tw('border-transparent'),
    });
    def.rule({
      when: (read) => read.get(props.appearance) === 'default' && read.get(focusVisible),
      style: tw('ring-3 ring-ring/50 outline-1 outline-ring'),
    });
    def.rule({
      when: (read) =>
        read.get(props.appearance) === 'default' &&
        read.get(focusVisible) &&
        read.get(canTintBorder),
      style: tw('border-ring'),
    });
    def.rule({
      when: (read) => read.get(props.appearance) === 'default' && read.get(disabled),
      style: tw('pointer-events-none opacity-50'),
    });

    // Keep one decorative leaf across orientation, selection and appearance changes.
    def.rule({
      target: lineIndication,
      when: (read) => read.get(props.appearance) === 'default',
      style: tw('absolute bg-foreground opacity-0 transition-opacity'),
    });
    def.rule({
      target: lineIndication,
      when: (read) => read.get(props.appearance) === 'default' && !read.get(vertical),
      style: tw('left-0 right-0 bottom-[-5px] h-0.5'),
    });
    def.rule({
      target: lineIndication,
      when: (read) => read.get(props.appearance) === 'default' && read.get(vertical),
      style: tw('top-0 bottom-0 -right-1 w-0.5'),
    });
    def.rule({
      target: lineIndication,
      when: (read) =>
        read.get(props.appearance) === 'default' && read.get(line) && read.get(selected),
      style: tw('opacity-100'),
    });

    // Underline uses the host border. Keep its unused line out of the label flow.
    def.rule({
      when: (read) => read.get(props.appearance) === 'underline',
      style: tw(
        'relative inline-flex flex-none h-auto items-center justify-center gap-1 whitespace-nowrap rounded-none border-0 border-b-2 border-transparent bg-transparent px-0 pt-1 pb-1 text-base font-medium text-muted-foreground shadow-none select-none outline-none'
      ),
    });
    def.rule({
      target: lineIndication,
      when: (read) => read.get(props.appearance) === 'underline',
      style: tw('absolute opacity-0'),
    });
    def.rule({
      when: (read) => read.get(props.appearance) === 'underline' && read.get(selected),
      style: tw('border-foreground text-foreground'),
    });
    def.rule({
      when: (read) => read.get(props.appearance) === 'underline' && read.get(hovered),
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

    return (r) => r.el('div', {}, [r.slot(), r.decoration(lineIndication)]);
  },
});
export default tabsTrigger;
