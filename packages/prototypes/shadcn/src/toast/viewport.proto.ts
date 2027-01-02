import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asToastViewport } from '@proto.ui/prototypes-base/toast/viewport/proto';
import { setupShadcnStyleScope04 } from '../style-scope/authoring';

const PLACES = [
  ['top-left', 'top-6 left-6'],
  ['top-center', 'top-6 left-1/2 -translate-x-1/2'],
  ['top-right', 'top-6 right-6'],
  ['bottom-left', 'bottom-6 left-6'],
  ['bottom-center', 'bottom-6 left-1/2 -translate-x-1/2'],
  ['bottom-right', 'bottom-6 right-6'],
] as const;

export default definePrototype({
  name: 'shadcn-toast-viewport',
  setup(def) {
    const { expanded, hasOpen, position, stackHeight } = asToastViewport();
    setupShadcnStyleScope04(def);
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.rule({
      when: () => true,
      style: tw(
        'fixed z-50 block w-[356px] max-w-[calc(100vw_-_2rem)] transition-[height] duration-350 ease-[cubic-bezier(0.22,1,0.36,1)]'
      ),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });
    def.rule({ when: (read) => !read.get(hasOpen), style: tw('h-0') });
    // Only the cards take the pointer while the pile is closed. The open pile takes it as a whole,
    // with the gaps between its cards, so that the hover does not flicker.
    def.rule({
      when: (read) => !read.get(hasOpen) || !read.get(expanded),
      style: tw('pointer-events-none'),
    });
    def.rule({
      when: (read) => read.get(hasOpen) && read.get(expanded),
      style: tw('pointer-events-auto'),
    });
    def.rule({
      when: (read) => read.get(hasOpen) && read.get(stackHeight) >= 1,
      style: tw('h-[calc(var(--pui-stack-height)*1px)]'),
    });
    for (let index = 0; index < PLACES.length; index++) {
      const place = PLACES[index]![0];
      const tokens = PLACES[index]![1];
      def.rule({ when: (read) => read.get(position) === place, style: tw(tokens) });
    }
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
