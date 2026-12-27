import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSelectSeparator } from '@proto.ui/prototypes-base/select/separator/proto';

// `.dropdown-menu .divider` = `.nav-divider` (navs.less): a 1px `#e5e5e5`
// top line over a 1px white bottom line at `margin: 9px 1px`. The caller
// renders no content; the part keeps Base's aria-hidden tree marker.
const selectSeparator = definePrototype({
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
  name: 'duostrap-select-separator',
  setup(def) {
    asSelectSeparator();
    def.rule({
      when: () => true,
      style: tw(
        'block pointer-events-none my-[9px] mx-px h-0 border-0 border-t border-b border-[#e5e5e5_#e5e5e5_#fff_#e5e5e5]'
      ),
    });
    return () => null;
  },
});

export default selectSeparator;
