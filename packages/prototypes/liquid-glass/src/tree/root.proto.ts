import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asTreeRoot } from '@proto.ui/prototypes-base/tree';
import { GROUP } from '../content-surface';

/** A card of rows, like an outline in an iOS list. On macOS the rows stand on the page itself. */
export default definePrototype({
  name: 'liquid-glass-tree-root',
  setup(def) {
    asTreeRoot();
    const profile = def.meta.preference('preference.controlProfile');
    const contrast = def.meta.preference('preference.contrast');
    def.rule({
      when: () => true,
      style: tw('flex flex-col w-full min-w-0 box-border overflow-hidden', GROUP),
    });
    def.rule({
      when: (read) => read.get(contrast) === 'more',
      style: tw('border-muted-foreground'),
    });
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      style: tw('rounded-none border-transparent bg-transparent text-foreground'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
