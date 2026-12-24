import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asSelectSurface,
  SELECT_AUTHORING_CONTEXT,
} from '@proto.ui/prototypes-base/select/surface/proto';

// In the complete Surface/Viewport/ItemText composition Content is only the
// portal frame: this Surface is the single eligible owner of the popup paint
// and material slot, so no overlapping nested owners exist.
const selectSurface = definePrototype({
  name: 'liquid-glass-select-surface',
  setup(def) {
    asSelectSurface();
    const context = def.context.consume(SELECT_AUTHORING_CONTEXT);
    const open = def.derive<boolean>('open', (read) => read.get(context).open);
    // Identical version-2 slot as legacy Content: only one owner per surface.
    def.view.material({
      source: { kind: 'in-app-backdrop' },
    });
    def.rule({
      when: (read) => read.get(open),
      material: { intent: 'liquid-glass' },
    });
    // Same panel geometry and opaque colors as the former Content paint.
    // Clipping is not another scrollport; Viewport alone owns scrolling.
    def.rule({
      when: () => true,
      style: tw(
        'z-50 relative flex flex-col min-w-0 w-[max(var(--proto-ui-anchor-width),12rem)] max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-hidden outline-none rounded-2xl border border-border bg-secondary text-secondary-foreground shadow-md ring-1 ring-inset ring-foreground/10'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default selectSurface;
