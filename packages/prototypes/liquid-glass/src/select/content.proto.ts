import { defineAsHook, definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { setupSelectContent } from '@proto.ui/prototypes-base/select/content/proto';
import type { LiquidGlassSelectContentProps, LiquidGlassSelectContentExposes } from './types';

const asGlassSelectPanel = defineAsHook({
  name: 'as-liquid-glass-select-panel',
  setup(def) {
    return setupSelectContent(def, {
      position: 'auto',
      overAnchor: true,
      enterDuration: 0,
      leaveDuration: 700,
    });
  },
});

export default definePrototype({
  name: 'liquid-glass-select-content',
  setup(def) {
    // One Base presence owns exit, positioning, focus and dismissal.
    // Surface owns paint; the frame stops taking presses during its exit.
    const { open, placedBy } = asGlassSelectPanel();
    def.rule({ when: () => true, style: tw('z-50 min-w-0 flex flex-col outline-none') });
    def.rule({ when: (read) => !read.get(open), style: tw('pointer-events-none') });
    def.rule({
      when: (read) => read.get(placedBy) === 'popper',
      style: tw('max-h-[var(--proto-ui-available-height)]'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<LiquidGlassSelectContentProps, LiquidGlassSelectContentExposes>;
