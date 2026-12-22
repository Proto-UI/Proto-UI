import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSwitchThumb } from '@proto.ui/prototypes-base/switch/thumb/proto';

// Passive context-derived indicator: the sliding circle on the track. It owns
// no value, focus, event, input or material owner and mirrors the Root's
// published percentage (settled checked value or live directional preview)
// through the existing --pui-percentage expose projection.
const switchThumb = definePrototype({
  name: 'liquid-glass-switch-thumb',
  setup(def) {
    const { direction, dragging } = asSwitchThumb();
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    // size-6 (1.5rem) thumb inside the h-7 (1.75rem) track with p-0.5 (0.125rem)
    // track padding: offset = padding + (track width - 2*padding - thumb) * p/100.
    def.rule({
      when: () => true,
      style: tw(
        'absolute left-[calc(0.125rem_+_(100%_-_1.75rem)_*_var(--pui-percentage)_/_100)] top-1/2 block size-6 -translate-y-1/2 rounded-full border border-border bg-primary-foreground shadow-sm pointer-events-none transition-all duration-150 ease-in-out'
      ),
    });
    def.rule({
      when: (read) => read.get(direction) === 'rtl',
      style: tw(
        'left-auto right-[calc(0.125rem_+_(100%_-_1.75rem)_*_var(--pui-percentage)_/_100)]'
      ),
    });
    def.rule({
      when: (read) => read.get(dragging),
      style: tw('transition-none'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });

    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default switchThumb;
