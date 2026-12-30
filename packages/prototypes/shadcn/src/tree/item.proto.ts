import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeItem } from '@proto.ui/prototypes-base/tree';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { TREE_APPEARANCE } from './appearance';

const ITEM_PROFILE = [
  ['vega', 'min-h-9 rounded-md px-3 py-2 text-sm'],
  ['nova', 'min-h-8 rounded-md px-3 py-2 text-sm'],
  ['maia', 'min-h-9 rounded-[var(--pui-radius-4xl)] px-3 py-2 text-sm'],
  ['lyra', 'min-h-8 rounded-none px-2.5 py-2 text-xs'],
  ['mira', 'min-h-7 rounded-md px-2 py-1 text-xs'],
  ['luma', 'min-h-9 rounded-[var(--pui-radius-3xl)] px-3 py-2 text-sm'],
  ['sera', 'min-h-10 rounded-none px-6 py-2 text-xs uppercase tracking-widest'],
  ['rhea', 'min-h-8 rounded-[var(--pui-radius-2xl)] px-2.5 py-2 text-sm'],
  ['new-york-v4', 'min-h-9 rounded-md px-3 py-2 text-sm'],
] as const;
const ITEM_FOCUS = [
  ['vega', 'ring-3 ring-ring/50'],
  ['nova', 'ring-3 ring-ring/50'],
  ['maia', 'ring-3 ring-ring/50'],
  ['lyra', 'ring-1 ring-ring/50'],
  ['mira', 'ring-2 ring-ring/30'],
  ['luma', 'ring-3 ring-ring/30'],
  ['sera', 'ring-2 ring-ring/30'],
  ['rhea', 'ring-3 ring-ring/30'],
  ['new-york-v4', 'ring-3 ring-ring/50'],
] as const;

export default definePrototype({
  name: 'shadcn-tree-item',
  setup(def) {
    const { selected, hidden, disabled, hovered, focused, focusVisible } = asTreeItem();
    const props = def.props.define({
      appearance: {
        type: 'enum',
        options: ['inherit', 'default', 'embedded'],
        default: 'inherit',
        empty: 'fallback',
      },
    });
    const style = setupShadcnStyleSelection04(def, 'nova');
    const colorScheme = def.meta.preference('preference.colorScheme');
    const inherited = def.context.consumeOptional(TREE_APPEARANCE);
    const embedded = def.derive('embedded', (read) => {
      const own = read.get(props.appearance);
      if (own !== 'inherit') return own === 'embedded';
      const root = read.get(inherited);
      return root.kind === 'some' && root.value === 'embedded';
    });
    const lit = def.derive(
      'lit',
      (read) => read.get(hovered) && !read.get(disabled) && !read.get(selected)
    );
    const small = def.derive('small', (read) => {
      const profile = read.get(style);
      return profile === 'lyra' || profile === 'mira' || profile === 'sera';
    });
    def.rule({
      when: () => true,
      style: tw(
        'min-w-0 max-w-full text-foreground items-center gap-2 cursor-pointer select-none outline-none transition-colors'
      ),
    });
    def.rule({ when: (read) => !read.get(hidden), style: tw('flex') });
    for (let i = 0; i < ITEM_PROFILE.length; i++) {
      const profile = ITEM_PROFILE[i]![0];
      const tokens = ITEM_PROFILE[i]![1];
      def.rule({
        when: (read) => read.get(style) === profile && !read.get(embedded),
        style: tw(tokens),
      });
    }
    def.rule({
      when: (read) => read.get(lit) && !read.get(embedded) && read.get(style) !== 'new-york-v4',
      style: tw('bg-muted text-foreground'),
    });
    def.rule({
      when: (read) => read.get(lit) && !read.get(embedded) && read.get(style) === 'new-york-v4',
      style: tw('bg-accent text-accent-foreground'),
    });
    def.rule({
      when: (read) =>
        read.get(lit) &&
        !read.get(embedded) &&
        read.get(style) !== 'new-york-v4' &&
        read.get(colorScheme) === 'dark',
      style: tw('bg-muted/50'),
    });
    def.rule({
      when: (read) =>
        read.get(lit) &&
        !read.get(embedded) &&
        read.get(style) === 'new-york-v4' &&
        read.get(colorScheme) === 'dark',
      style: tw('bg-accent/50'),
    });
    for (let i = 0; i < ITEM_FOCUS.length; i++) {
      const profile = ITEM_FOCUS[i]![0];
      const tokens = ITEM_FOCUS[i]![1];
      def.rule({
        when: (read) => read.get(style) === profile && read.get(focusVisible),
        style: tw(tokens),
      });
    }
    def.rule({
      when: (read) => read.get(selected) && !read.get(embedded),
      style: tw('bg-primary text-primary-foreground font-medium'),
    });
    def.rule({
      when: (read) => read.get(embedded),
      style: tw('w-full min-h-8 rounded-none px-2 py-1'),
    });
    def.rule({ when: (read) => read.get(embedded) && read.get(small), style: tw('text-xs') });
    def.rule({ when: (read) => read.get(embedded) && !read.get(small), style: tw('text-sm') });
    def.rule({
      when: (read) => read.get(embedded) && read.get(style) === 'sera',
      style: tw('uppercase tracking-widest'),
    });
    def.rule({
      when: (read) => read.get(embedded) && read.get(selected),
      style: tw('bg-muted-foreground/15 font-medium'),
    });
    def.rule({
      when: (read) => read.get(embedded) && !read.get(selected),
      style: tw('font-normal'),
    });
    def.rule({
      when: (read) =>
        read.get(embedded) &&
        !read.get(selected) &&
        !read.get(disabled) &&
        (read.get(hovered) || read.get(focused)),
      style: tw('bg-muted-foreground/10'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('outline-none forced-colors-focus-outline'),
    });
    def.rule({ when: (read) => read.get(disabled), style: tw('opacity-50 cursor-default') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
