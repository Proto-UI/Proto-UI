import { definePrototype, tw } from '@proto.ui/core';
import { asSelectContent } from '@proto.ui/prototypes-base/select';
import type { LiquidGlassSelectContentProps, LiquidGlassSelectContentExposes } from './types';

export default definePrototype<LiquidGlassSelectContentProps, LiquidGlassSelectContentExposes>({
  name: 'liquid-glass-select-content',
  setup(def) {
    const select = asSelectContent();
    // The menu takes the place of its control. With a mouse the chosen row lies on it.
    def.props.setDefaults({ position: 'auto', overAnchor: true });
    // Keep Base portal, collision, focus and dismissal.
    // The surface needs this time to go back into its control.
    select.asTransition.configure({ enterDuration: 0, leaveDuration: 700 });
    // Content is the transparent portal/lifecycle frame, never an inactive
    // material owner. Surface alone owns popup paint and its opaque fallback;
    // Viewport is the one scrollport in the connected composition.
    def.feedback.style.use(tw('z-50 min-w-0 flex flex-col outline-none'));
    // On its way back the list takes no more presses.
    def.rule({
      when: (w) => w.state(select.stateHandles.open).eq(false),
      intent: (i) => i.feedback.style.use(tw('pointer-events-none')),
    });
    def.rule({
      when: (w) => w.state(select.stateHandles.placedBy).eq('popper'),
      intent: (i) => i.feedback.style.use(tw('max-h-[var(--proto-ui-available-height)]')),
    });
  },
});
