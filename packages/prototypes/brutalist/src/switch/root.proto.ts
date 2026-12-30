import { definePrototype } from '@proto.ui/core/authoring';
import { projectBase } from '../field/base-projection';
import { asSwitchRoot } from '@proto.ui/prototypes-base/switch';
import type { BrutalistSwitchRootProps, BrutalistSwitchRootExposes } from './types';
import { setupSwitchRootVisual, asBrutalistSwitchRoot } from './root-visual';

const prototype = definePrototype({
  name: 'brutalist-switch-root',
  setup(def) {
    const control = asBrutalistSwitchRoot();
    if (!control.stateHandles)
      throw new Error('[brutalist-switch-root] Missing Base Switch facts.');
    setupSwitchRootVisual(def, control.stateHandles);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default projectBase<BrutalistSwitchRootProps, BrutalistSwitchRootExposes>(prototype, asSwitchRoot.modules);
