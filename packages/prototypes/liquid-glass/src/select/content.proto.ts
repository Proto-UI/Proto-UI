import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asSelectContent } from '@proto.ui/prototypes-base/select';
import { applySelectContentDefaults } from './content-defaults';
import { bindBaseFact } from './authoring-facts';
import type { LiquidGlassSelectContentProps, LiquidGlassSelectContentExposes } from './types';

export default definePrototype({
  name: 'liquid-glass-select-content',
  setup(def) {
    const select = asSelectContent();
    // The menu takes the place of its control. With a mouse the chosen row lies on it.
    applySelectContentDefaults();
    // Keep Base portal, collision, focus and dismissal.
    // The surface needs this time to go back into its control.
    select.asTransition.configure({ enterDuration: 0, leaveDuration: 700 });
    const open = def.state.define('open', { initialize: () => select.stateHandles.open.get() });
    bindBaseFact(def, 'open', open, select.stateHandles.open);
    const placedBy = def.state.define('placedBy', {
      initialize: () => select.stateHandles.placedBy.get(),
    });
    bindBaseFact(def, 'placedBy', placedBy, select.stateHandles.placedBy);
    // Content is the transparent portal/lifecycle frame, never an inactive
    // material owner. Surface alone owns popup paint and its opaque fallback;
    // Viewport is the one scrollport in the connected composition.
    def.rule({
      when: () => true,
      style: tw('z-50 min-w-0 flex flex-col outline-none'),
    });
    // On its way back the list takes no more presses.
    def.rule({
      when: (read) => !read.get(open),
      style: tw('pointer-events-none'),
    });
    def.rule({
      when: (read) => read.get(placedBy) === 'popper',
      style: tw('max-h-[var(--proto-ui-available-height)]'),
    });
    return (r) => r.slot();
  },
}) as Prototype<LiquidGlassSelectContentProps, LiquidGlassSelectContentExposes>;
