import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asSelectContent } from '@proto.ui/prototypes-base/select';
import { useBaseVisual } from './authoring-facts';
import type { LiquidGlassSelectContentProps, LiquidGlassSelectContentExposes } from './types';

export default definePrototype({
  name: 'liquid-glass-select-content',
  setup(def) {
    const select = asSelectContent();
    // Keep Base portal, collision, focus and dismissal.
    // The surface needs this time to go back into its control.
    select.asTransition.configure({ enterDuration: 0, leaveDuration: 700 });
    // Content is the transparent portal/lifecycle frame, never an inactive
    // material owner. Surface alone owns popup paint and its opaque fallback;
    // Viewport is the one scrollport in the connected composition.
    def.rule({
      when: () => true,
      style: tw('z-50 min-w-0 flex flex-col outline-none'),
    });
    useBaseVisual((base) => {
      // The menu takes the place of its control. With a mouse the chosen row lies on it.
      base.props.setDefaults({ position: 'auto', overAnchor: true });
      // On its way back the list takes no more presses.
      base.rule({
        when: (w) => w.state(select.stateHandles.open).eq(false),
        intent: (i) => i.feedback.style.use(tw('pointer-events-none')),
      });
      base.rule({
        when: (w) => w.state(select.stateHandles.placedBy).eq('popper'),
        intent: (i) => i.feedback.style.use(tw('max-h-[var(--proto-ui-available-height)]')),
      });
    });
    return (r) => r.slot();
  },
}) as Prototype<LiquidGlassSelectContentProps, LiquidGlassSelectContentExposes>;
