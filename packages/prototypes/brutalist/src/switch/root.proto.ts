import { definePrototype } from '@proto.ui/core/authoring';
import type { Prototype } from '../field/base-projection';
import type { BrutalistSwitchRootProps, BrutalistSwitchRootExposes } from './types';
import { setupSwitchRootVisual, useSwitchFacts } from './root-visual';

const prototype = definePrototype({
  name: 'brutalist-switch-root',
  setup(def) {
    const control = useSwitchFacts(def);
    if (typeof control.stateHandles === 'undefined')
      throw new Error('[brutalist-switch-root] Missing Base Switch facts.');
    setupSwitchRootVisual(def, control.stateHandles);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default prototype as Prototype<BrutalistSwitchRootProps, BrutalistSwitchRootExposes>;
