import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupScrollAreaViewport } from '@proto.ui/prototypes-base/scroll-area/viewport/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';

export default definePrototype({
  name: 'shadcn-scroll-area-viewport',
  setup(def) {
    const { focusVisible } = setupScrollAreaViewport(def, 'composed');
    setupShadcnStyleSelection04(def, 'new-york-v4');
    const motion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw('h-full w-full rounded-[inherit] transition-[color,box-shadow] outline-none'),
    });
    def.rule({ when: (read) => read.get(motion) === 'reduce', style: tw('transition-none') });
    def.rule({
      when: (read) => read.get(focusVisible),
      style: tw(
        'ring-3 ring-ring/50 ring-inset outline-1 outline-ring forced-colors-focus-outline'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
