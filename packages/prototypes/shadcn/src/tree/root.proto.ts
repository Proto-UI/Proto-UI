import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeRoot } from '@proto.ui/prototypes-base/tree';
import { SHADCN_STYLE_SCOPE_04, setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { TREE_APPEARANCE } from './appearance';

// Shadcn has no Tree. The words come from its Button, Toggle and Table styles
// (MIT, shadcn-ui/ui@3d98900e9b73c45f035f8109e9d41ba6a51685e7).
const ROOT_RADIUS = [
  ['vega', 'rounded-md'],
  ['nova', 'rounded-lg'],
  ['maia', 'rounded-[var(--pui-radius-4xl)]'],
  ['lyra', 'rounded-none'],
  ['mira', 'rounded-md'],
  ['luma', 'rounded-[var(--pui-radius-3xl)]'],
  ['sera', 'rounded-none'],
  ['rhea', 'rounded-[var(--pui-radius-2xl)]'],
  ['new-york-v4', 'rounded-md'],
] as const;

export default definePrototype({
  name: 'shadcn-tree-root',
  setup(def) {
    asTreeRoot();
    const props = def.props.define({
      appearance: {
        type: 'enum',
        options: ['default', 'embedded'],
        default: 'default',
        empty: 'fallback',
      },
    });
    const style = setupShadcnStyleSelection04(def, 'nova');
    def.context.provide(SHADCN_STYLE_SCOPE_04, (read) => read.get(style));
    def.context.provide(TREE_APPEARANCE, (read) => read.get(props.appearance));
    def.rule({ when: () => true, style: tw('min-w-0 max-w-full text-foreground flex flex-col') });
    def.rule({
      when: (read) => read.get(props.appearance) === 'default',
      style: tw('border border-border bg-background shadow-sm p-3 gap-2'),
    });
    for (let i = 0; i < ROOT_RADIUS.length; i++) {
      const profile = ROOT_RADIUS[i]![0];
      const tokens = ROOT_RADIUS[i]![1];
      def.rule({
        when: (read) => read.get(style) === profile && read.get(props.appearance) === 'default',
        style: tw(tokens),
      });
    }
    def.rule({
      when: (read) => read.get(props.appearance) === 'embedded',
      style: tw('gap-1.5 rounded-none border-0 bg-transparent shadow-none p-0'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
