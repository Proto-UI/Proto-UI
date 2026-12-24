import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asDropdownShortcut } from '@proto.ui/prototypes-base/dropdown/shortcut/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

const dropdownShortcut = definePrototype({
  name: 'shadcn-dropdown-shortcut',
  setup(def) {
    const { active } = asDropdownShortcut();
    const style = setupShadcnStyleSelection04(def, 'new-york-v4');
    def.rule({
      when: () => true,
      style: tw('ml-auto tracking-widest text-muted-foreground'),
    });
    def.rule({
      when: (read) => read.get(style) === 'mira',
      style: tw('text-[0.625rem]'),
    });
    def.rule({
      when: (read) => read.get(style) !== 'mira',
      style: tw('text-xs'),
    });
    def.rule({
      when: (read) => read.get(active),
      // Inherit the active item's foreground so destructive items preserve
      // destructive text contrast instead of forcing accent foreground.
      style: tw('text-inherit'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default dropdownShortcut;
