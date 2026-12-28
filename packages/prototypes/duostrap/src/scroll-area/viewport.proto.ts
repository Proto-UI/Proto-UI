import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupScrollAreaViewport } from '@proto.ui/prototypes-base/scroll-area/viewport/proto';

export default definePrototype({
  name: 'duostrap-scroll-area-viewport',
  setup(def) {
    // Keep Base's auto preference: native/system is the historical default.
    // A composed-capable host may resolve the same domain to authored chrome.
    const { focusVisible } = setupScrollAreaViewport(def, 'auto');
    def.rule({
      when: () => true,
      style: tw('w-full h-full min-w-0 min-h-0 rounded-[4px] outline-none'),
    });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw('ring-2 ring-ring ring-inset forced-colors-focus-outline'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
