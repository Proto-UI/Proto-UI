import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asSelectSurface,
  SELECT_AUTHORING_CONTEXT,
} from '@proto.ui/prototypes-base/select/surface/proto';
import { EDGE, MENU_SURFACE, MENU_SURFACE_FINE } from '../overlay-surface';
import { setupMenuMotion } from '../panel-motion';

// In the complete Surface/Viewport/ItemText composition Content is only the
// portal frame: this Surface is the single eligible owner of the popup paint
// and material slot, so no overlapping nested owners exist.
const selectSurface = definePrototype({
  name: 'liquid-glass-select-surface',
  setup(def) {
    asSelectSurface();
    const context = def.context.consume(SELECT_AUTHORING_CONTEXT);
    const open = def.derive<boolean>('open', (read) => read.get(context).open);
    setupMenuMotion(def, open);
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    def.view.material({
      source: { kind: 'in-app-backdrop' },
    });
    const profile = def.meta.preference('preference.controlProfile');
    // A closing menu is still glass. A closed one is not drawn, so its glass costs nothing.
    def.rule({
      when: (read) => read.get(profile) !== 'fine',
      material: { intent: 'liquid-glass' },
    });
    // Menus of macOS are frosted: more blur, no bend and an even line at the edge.
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      material: { intent: 'liquid-glass', variant: 'frosted' },
    });
    // Clipping is not another scrollport; Viewport alone owns scrolling.
    def.rule({
      when: () => true,
      style: tw(
        MENU_SURFACE,
        'z-50 relative flex flex-col min-w-0 w-[max(var(--proto-ui-anchor-width),250px)] max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-hidden outline-none'
      ),
    });
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      style: tw(MENU_SURFACE_FINE, 'w-max min-w-[max(var(--proto-ui-anchor-width),84px)]'),
    });
    // The glass draws its own edge. Without it the shape needs a line.
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw(EDGE),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default selectSurface;
