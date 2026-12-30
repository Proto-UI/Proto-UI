import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupPopoverContent } from '@proto.ui/prototypes-base/popover/content/proto';
import { setupAnchoredPanelMotion } from '../panel-motion';
import { EDGE, POPOVER } from '../overlay-surface';

const popoverContent = definePrototype({
  name: 'liquid-glass-popover-content',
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
      prominence: {
        type: 'enum',
        options: ['regular', 'prominent'],
        default: 'regular',
        empty: 'fallback',
      },
    });
    const reducedTransparency = def.meta.preference('preference.reducedTransparency');
    const contrast = def.meta.preference('preference.contrast');
    const forcedColors = def.meta.preference('preference.forcedColors');
    const profile = def.meta.preference('preference.controlProfile');
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: () => true,
      style: tw(
        POPOVER,
        'font-sans z-50 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-y-auto flex flex-col gap-4 outline-none transition-none'
      ),
    });
    // The glass draws its own edge. Without it the shape needs a line.
    def.rule({
      when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
      style: tw(EDGE),
    });
    // Opaque fill where glass is refused, so that contrast stays readable.
    def.rule({
      when: (read) =>
        read.get(panel.isPresent) &&
        read.get(props.material) === 'auto' &&
        read.get(reducedTransparency) !== 'reduce' &&
        read.get(forcedColors) !== 'active' &&
        read.get(profile) !== 'fine',
      material: { intent: 'liquid-glass' },
    });
    // Panels of macOS are frosted: more blur, no bend and an even line at the edge.
    def.rule({
      when: (read) =>
        read.get(panel.isPresent) &&
        read.get(props.material) === 'auto' &&
        read.get(reducedTransparency) !== 'reduce' &&
        read.get(forcedColors) !== 'active' &&
        read.get(profile) === 'fine',
      material: { intent: 'liquid-glass', variant: 'frosted' },
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default popoverContent;
