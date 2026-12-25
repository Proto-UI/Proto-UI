import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupPopoverContent } from '@proto.ui/prototypes-base/popover/content/proto';
import { EDGE, POPOVER } from '../overlay-surface';

const popoverContent = definePrototype({
  name: 'liquid-glass-popover-content',
  setup(def) {
    const { open, transitionState } = setupPopoverContent(def, {
      side: 'bottom',
      sideOffset: 4,
      // The entry ends with its phase, so no transform stays on the glass at rest.
      enterDuration: 150,
      leaveDuration: 0,
    });
    const props = def.props.define({
      material: {
        type: 'enum',
        options: ['auto', 'opaque'],
        default: 'auto',
        empty: 'fallback',
      },
      prominence: {
        type: 'enum',
        options: ['regular', 'prominent'],
        default: 'regular',
        empty: 'fallback',
      },
    });
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const reducedTransparency = def.meta.preference('preference.reducedTransparency');
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: () => true,
      style: tw(
        POPOVER,
        'font-sans z-50 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto flex flex-col gap-4 outline-none transition-none'
      ),
    });
    def.rule({
      when: (read) =>
        read.get(open) &&
        read.get(transitionState) === 'entering' &&
        read.get(reducedMotion) === 'no-preference',
      style: tw('animate-in fade-in-0 zoom-in-95 duration-150'),
    });
    def.rule({
      when: (read) =>
        !read.get(open) &&
        read.get(transitionState) === 'leaving' &&
        read.get(reducedMotion) === 'no-preference',
      style: tw('animate-out fade-out-0 zoom-out-95 duration-150'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('animate-none transition-none'),
    });
    // The glass draws its own edge. Without it the shape needs a line.
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw(EDGE),
    });
    // Opaque fill where glass is refused, so that contrast stays readable.
    def.rule({
      when: (read) =>
        read.get(open) &&
        read.get(props.material) === 'auto' &&
        read.get(reducedTransparency) !== 'reduce' &&
        read.get(forcedColors) !== 'active',
      material: { intent: 'liquid-glass' },
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default popoverContent;
