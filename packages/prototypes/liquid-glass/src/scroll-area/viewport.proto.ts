import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupScrollAreaViewport } from '@proto.ui/prototypes-base/scroll-area/viewport/proto';

export default definePrototype({
  name: 'liquid-glass-scroll-area-viewport',
  setup(def) {
    // Preserve Base auto projection: the host chooses system or composed chrome
    // on the same surface lease. Inherit outer radius for concentric framing.
    const { focusVisible } = setupScrollAreaViewport(def, 'auto');
    def.rule({
      when: () => true,
      style: tw('min-h-0 min-w-0 h-full w-full rounded-[inherit] outline-none'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('ring-2 ring-ring ring-inset forced-colors-focus-outline'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
