import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import { asSelectRoot } from '@proto.ui/prototypes-base/select/root/proto';
import type { LiquidGlassSelectRootProps, LiquidGlassSelectRootExposes } from './types';

export default definePrototype({
  name: 'liquid-glass-select-root',
  setup(def) {
    // Base alone owns open, selection, collection and controlled requests.
    asSelectRoot();
    def.rule({
      when: () => true,
      style: tw('inline-flex min-w-0 max-w-full'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<LiquidGlassSelectRootProps, LiquidGlassSelectRootExposes>;
