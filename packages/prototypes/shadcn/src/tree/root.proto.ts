import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeRoot } from '@proto.ui/prototypes-base/tree';
import { SHADCN_STYLE_SCOPE_04, setupShadcnStyleSelection04 } from '../style-scope/authoring';
import { TREE_APPEARANCE } from './appearance';

// Shadcn has no Tree. Rows, the line of a nested list and the chosen row follow its Sidebar menu
// (MIT, shadcn-ui/ui@3d98900e9b73c45f035f8109e9d41ba6a51685e7), so a Tree needs no card of its own.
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
    def.rule({ when: () => true, style: tw('w-full min-w-0 text-foreground flex flex-col') });
    def.rule({
      when: (read) => read.get(props.appearance) === 'default',
      style: tw('gap-0.5'),
    });
    def.rule({
      when: (read) => read.get(props.appearance) === 'embedded',
      style: tw('gap-0'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
