import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupPopoverContent } from '@proto.ui/prototypes-base/popover/content/proto';

const datePickerContent = definePrototype({
  name: 'liquid-glass-date-picker-content',
  setup(def) {
    const { open, transitionState } = setupPopoverContent(def, {
      side: 'bottom',
      sideOffset: 4,
      enterDuration: 150,
      leaveDuration: 150,
    });
    const props = def.props.define({
      material: {
        type: 'enum',
        options: ['auto', 'opaque'],
        default: 'auto',
        empty: 'fallback',
      },
    });
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    // Floating layer with concentric corners and a quiet inner rim.
    def.rule({
      when: () => true,
      style: tw(
        'z-50 grid w-auto min-w-0 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto gap-3 rounded-2xl border border-border bg-secondary text-secondary-foreground ring-1 ring-inset ring-border shadow-lg p-3 font-sans outline-none'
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
    def.rule({
      when: (read) => read.get(open) && read.get(props.material) === 'auto',
      material: { intent: 'liquid-glass', variant: 'regular' },
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default datePickerContent;
