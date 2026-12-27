import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asPopoverClose } from '@proto.ui/prototypes-base/popover/close/proto';
import { setupPopoverCommandPaint } from './command-paint';

export default definePrototype({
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
  name: 'shadcn-popover-close',
  setup(def) {
    const command = asPopoverClose();
    const outlined = def.derive<boolean>('outlined', () => true);
    const style = setupPopoverCommandPaint(def, command, outlined);
    // The Trigger has a popup, and upstream's press movement leaves such buttons out.
    def.rule({
      when: (read) =>
        read.get(style) !== 'new-york-v4' &&
        read.get(command.pressed) &&
        !read.get(command.disabled),
      style: tw('translate-y-px'),
    });
    return (r) => r.slot();
  },
});
