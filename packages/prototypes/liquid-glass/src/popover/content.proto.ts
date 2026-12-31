import { definePrototype, tw } from '@proto.ui/core/authoring';
import { setupPopoverContent } from '@proto.ui/prototypes-base/popover/content/proto';
import { setupAnchoredPanelMotion } from '../panel-motion';
import { EDGE, POPOVER } from '../overlay-surface';

const popoverContent = definePrototype({
  name: 'liquid-glass-popover-content',
  setup(def) {
    const props = def.props.define({
      arrow: { type: 'boolean', default: true, empty: 'fallback' },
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
    // The arrow of iOS, or that of NSPopover on macOS. Its tip ends just before the trigger.
    const arrowWidth = def.derive<number>('arrowWidth', (read) => (read.get(props.arrow) ? 26 : 0));
    const arrowHeight = def.derive<number>('arrowHeight', (read) =>
      read.get(profile) === 'fine' ? 11 : 13
    );
    const arrowRadius = def.derive<number>('arrowRadius', (read) =>
      read.get(profile) === 'fine' ? 4 : 3
    );
    const panel = setupPopoverContent(def, {
      side: 'bottom',
      sideOffset: 14,
      until: 'motion',
      arrow: { arrowWidth, arrowHeight, arrowRadius, arrowPadding: 27 },
    });
    // Apple's box grows from 87.5 to 190.5, both without the arrow.
    setupAnchoredPanelMotion(def, panel, 0.54);
    def.view.material({ source: { kind: 'in-app-backdrop' } });
    def.rule({
      when: () => true,
      style: tw(
        POPOVER,
        'font-sans z-50 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] flex flex-col outline-none transition-none'
      ),
    });
    // The corners are rounder on a panel without an arrow, and tighter on macOS.
    def.rule({
      when: (read) => read.get(props.arrow) && read.get(profile) !== 'fine',
      style: tw('rounded-continuous-[27px]'),
    });
    def.rule({
      when: (read) => read.get(profile) === 'fine',
      style: tw('rounded-continuous-[20px]'),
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
    // The content scrolls inside, because a box that cuts would cut the arrow.
    return (r) =>
      r.el('div', {}, [
        r.el(
          'div',
          {
            // While the panel grows, its content is cut and has no scroll bar.
            style:
              r.get(panel.transitionState) === 'entered'
                ? tw('min-h-0 overflow-y-auto rounded-[inherit] flex flex-col gap-4 p-4')
                : tw('min-h-0 overflow-hidden rounded-[inherit] flex flex-col gap-4 p-4'),
          },
          [r.slot()]
        ),
      ]);
  },
});

export default popoverContent;
