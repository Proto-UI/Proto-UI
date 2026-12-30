import type { Prototype } from '../field/base-projection';
import { definePrototype } from '@proto.ui/core/authoring';
import { asRadioGroupRoot } from '@proto.ui/prototypes-base/radio-group';
import type { BrutalistRadioGroupRootProps, BrutalistRadioGroupRootExposes } from './types';
import { setupRadioGroupRootVisual } from './root-visual';
const prototype = definePrototype({
  name: 'brutalist-radio-group-root',
  setup(def) {
    asRadioGroupRoot();
    setupRadioGroupRootVisual(def);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default prototype as Prototype<BrutalistRadioGroupRootProps, BrutalistRadioGroupRootExposes>;
