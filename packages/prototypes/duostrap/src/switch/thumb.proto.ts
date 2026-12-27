import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSwitchThumb } from '@proto.ui/prototypes-base/switch/thumb/proto';

// Independently expressed Duostrap design-language projection.
// Base retains all semantics; source attribution: ../../THIRD_PARTY_NOTICES.md.
// Extension: core Duostrap does not supply a Switch component.
const switchThumb = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'duostrap-switch-thumb',
  setup(def) {
    const { direction, dragging } = asSwitchThumb();
    const reducedMotion = def.meta.preference('preference.reducedMotion');

    // A full-height rigid face meets the housing edge rather than floating.
    // The 40px box has 38px inside its two borders. A 20px face leaves the
    // original 18px travel; the inherited percentage also drives dragging.
    def.rule({
      when: () => true,
      style: tw(
        'absolute left-0 top-1/2 block w-5 h-full -translate-y-1/2 shrink-0 bg-[#f5f5f5_linear-gradient(#fff,#e6e6e6)_0_0_repeat-x] border border-[#ccc] pointer-events-none rounded-none shadow-[inset_0_1px_0_rgb(255_255_255/20%),0_1px_2px_rgb(0_0_0/5%)] transition-transform duration-150 ease-in-out translate-x-[calc((100%_-_2px)_*_var(--pui-percentage)/100)]'
      ),
    });
    // An explicit RTL direction mirrors the whole thumb: it rests against the
    // right housing edge and travels towards the left.
    def.rule({
      when: (read) => read.get(direction) === 'rtl',
      style: tw('left-auto right-0 translate-x-[calc((2px_-_100%)_*_var(--pui-percentage)/100)]'),
    });
    // Direct manipulation follows its owner without a trailing CSS animation.
    def.rule({
      when: (read) => read.get(dragging),
      style: tw('transition-none'),
    });
    def.rule({
      when: (read) => read.get(reducedMotion) === 'reduce',
      style: tw('transition-none'),
    });

    return (r) => r.slot();
  },
});

export default switchThumb;
