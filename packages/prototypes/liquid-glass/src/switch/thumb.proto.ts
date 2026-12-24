import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSwitchThumb } from '@proto.ui/prototypes-base/switch/thumb/proto';

// Passive context-derived indicator: the sliding circle on the track. It owns
// no value, focus, event, input or material owner and mirrors the Root's
// published percentage (settled checked value or live directional preview)
// through the existing --pui-percentage expose projection.
const switchThumb = definePrototype({
  name: 'liquid-glass-switch-thumb',
  setup(def) {
    const { checked, direction, disabled, dragging } = asSwitchThumb();
    const reducedMotion = def.meta.preference('preference.reducedMotion');
    const contrast = def.meta.preference('preference.contrast');

    // Inside the 1px edge of the track 61 are left: 1, then 22 of travel, 37 of knob and 1.
    def.rule({
      when: () => true,
      style: tw(
        'absolute left-[calc(1px_+_(100%_-_39px)_*_var(--pui-percentage)_/_100)] top-1/2 block h-6 w-[37px] -translate-y-1/2 rounded-full border border-transparent bg-primary-foreground shadow-sm pointer-events-none transition-all duration-200 ease-in-out'
      ),
    });
    def.rule({
      when: (read) => read.get(direction) === 'rtl',
      style: tw('left-auto right-[calc(1px_+_(100%_-_39px)_*_var(--pui-percentage)_/_100)]'),
    });
    def.rule({
      when: (read) => read.get(dragging),
      style: tw('transition-none'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });

    // Apple's strong green is light in dark mode, so the knob on it is black there.
    def.rule({
      when: (read) => read.get(checked) && !read.get(disabled) && read.get(contrast) === 'more',
      style: tw('bg-strong-foreground'),
    });

    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default switchThumb;
