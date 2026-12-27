import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asCommandSeparator } from '@proto.ui/prototypes-base/command/separator/proto';

export default definePrototype({
  name: 'duostrap-command-separator',
  setup(def) {
    asCommandSeparator();
    def.rule({
      when: () => true,
      style: tw('mx-[1px] my-[9px] h-[1px] overflow-hidden bg-[#e5e5e5] border-b border-b-[#fff]'),
    });
    return () => null;
  },
});
