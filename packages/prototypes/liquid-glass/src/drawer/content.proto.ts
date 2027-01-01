import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupDrawerContent } from '@proto.ui/prototypes-base/drawer/content/proto';
import { asHeldSheet } from '../held-panel.proto';
import { EDGE } from '../overlay-surface';
import { sheetGlass, sheetTiming } from './motion';

const drawerContent = definePrototype({
  name: 'liquid-glass-drawer-content',
  setup(def) {
    const { side, transitionState, isPresent, dragging, draggedOut, full } = setupDrawerContent(
      def,
      { timing: sheetTiming, inset: 8 }
    );
    asHeldSheet();
    const props = def.props.define({
      material: { type: 'enum', options: ['auto', 'opaque'], default: 'auto', empty: 'fallback' },
    });
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const colorScheme = def.meta.preference('preference.colorScheme');
    def.rule({
      when: () => true,
      style: tw(
        'rounded-continuous-[38px] bg-background text-foreground px-4 pb-4 flex flex-col gap-4 outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(side) === 'bottom',
      style: tw('slide-in-from-bottom pt-[5px]'),
    });
    def.rule({ when: (read) => read.get(side) === 'top', style: tw('slide-in-from-top pt-4') });
    def.rule({ when: (read) => read.get(side) === 'left', style: tw('slide-in-from-left pt-4') });
    def.rule({ when: (read) => read.get(side) === 'right', style: tw('slide-in-from-right pt-4') });
    // Base 负责松手吸附和中途接管。这里只在进出场时移动锚点，拖动直接跟手。
    def.rule({ when: (read) => read.get(dragging), style: tw('transition-none') });
    const slides = def.derive<boolean>(
      'slides',
      (read) =>
        !read.get(dragging) && !read.get(draggedOut) && read.get(reducedMotion) === 'no-preference'
    );
    def.rule({
      when: (read) => read.get(slides) && read.get(transitionState) === 'entering',
      style: tw(
        'animate-slide-in transition-none duration-500 ease-[cubic-bezier(0.326,0.677,0.114,1)]'
      ),
    });
    def.rule({
      when: (read) => read.get(slides) && read.get(transitionState) === 'leaving',
      style: tw(
        'animate-slide-out transition-none duration-500 ease-[cubic-bezier(0.326,0.677,0.114,1)]'
      ),
    });
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw(EDGE),
    });

    def.view.material({ source: { kind: 'in-app-backdrop' } });
    // Over a dark page Apple's solid sheet is a step brighter than the page.
    def.rule({
      when: (read) => read.get(full) && read.get(colorScheme) === 'dark',
      style: tw('bg-secondary'),
    });
    // A sheet of full height is a page of its own. The glass turns into its fill on the way there.
    def.rule({
      when: (read) => read.get(isPresent) && !read.get(full) && read.get(props.material) === 'auto',
      material: { intent: 'liquid-glass', fade: sheetGlass },
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerContent;
