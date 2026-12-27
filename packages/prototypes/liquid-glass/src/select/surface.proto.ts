import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asSelectSurface,
  SELECT_AUTHORING_CONTEXT,
} from '@proto.ui/prototypes-base/select/surface/proto';
import { asHeldMenu } from '../held-panel.proto';
import { EDGE, MENU_SURFACE, MENU_SURFACE_FINE } from '../overlay-surface';

// In the complete Surface/Viewport/ItemText composition Content is only the
// portal frame: this Surface is the single eligible owner of the popup paint
// and material slot, so no overlapping nested owners exist.
const selectSurface = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'liquid-glass-select-surface',
  setup(def) {
    asSelectSurface();
    asHeldMenu();
    const context = def.context.consume(SELECT_AUTHORING_CONTEXT);
    const open = def.derive<boolean>('open', (read) => read.get(context).open);
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    def.view.material({
      source: { kind: 'in-app-backdrop' },
    });
    def.rule({
      when: (read) => read.get(open),
      material: { intent: 'liquid-glass' },
    });
    // Clipping is not another scrollport; Viewport alone owns scrolling.
    def.rule({
      when: () => true,
      style: tw(
        MENU_SURFACE,
        'z-50 relative flex flex-col min-w-0 w-[max(var(--proto-ui-anchor-width),250px)] max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-hidden outline-none'
      ),
    });
    const profile = def.meta.preference('preference.controlProfile');
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      style: tw(MENU_SURFACE_FINE, 'w-[max(var(--proto-ui-anchor-width),84px)]'),
    });
    // The glass draws its own edge. Without it the shape needs a line.
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw(EDGE),
    });
    return (r) => r.slot();
  },
});

export default selectSurface;
