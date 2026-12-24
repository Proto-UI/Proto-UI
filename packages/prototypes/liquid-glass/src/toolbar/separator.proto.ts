import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToolbarSeparator } from '@proto.ui/prototypes-base/toolbar';

const toolbarSeparator = definePrototype({
  name: 'liquid-glass-toolbar-separator',
  setup(def) {
    const { orientation } = asToolbarSeparator();

    def.rule({
      when: () => true,
      style: tw('shrink-0 bg-border'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('w-px self-stretch mx-1 my-1'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('h-px w-full my-1 mx-0'),
    });
    return () => null;
  },
});

export default toolbarSeparator;
