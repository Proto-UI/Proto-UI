import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupPopoverContent } from '@proto.ui/prototypes-base/popover/content/proto';
import { setupAnchoredPanelMotion } from '../panel-motion';

const datePickerContent = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'grid',
        vue3: 'grid',
        vue2: 'grid',
        'web-components': 'grid',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'liquid-glass-date-picker-content',
  setup(def) {
    const panel = setupPopoverContent(def, {
      side: 'bottom',
      sideOffset: 4,
      until: 'motion',
    });
    setupAnchoredPanelMotion(def, panel);
    const props = def.props.define({
      material: {
        type: 'enum',
        options: ['auto', 'opaque'],
        default: 'auto',
        empty: 'fallback',
      },
    });
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    // Floating layer with concentric corners and a quiet inner rim.
    def.rule({
      when: () => true,
      style: tw(
        'z-50 grid w-auto min-w-0 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto gap-3 rounded-2xl border border-border bg-secondary text-secondary-foreground ring-1 ring-inset ring-border shadow-lg p-3 font-sans outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(panel.isPresent) && read.get(props.material) === 'auto',
      material: { intent: 'liquid-glass', variant: 'regular' },
    });
    return (r) => r.slot();
  },
});

export default datePickerContent;
