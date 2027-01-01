import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asRadioGroupRoot } from '@proto.ui/prototypes-base/radio-group/root/proto';
import type { ShadcnRadioGroupRootExposes, ShadcnRadioGroupRootProps } from './types';
import { setupRadioGroupRootVisual } from './root-visual';

export default definePrototype({
  name: 'shadcn-radio-group-root',
  setup(def) {
    asRadioGroupRoot();
    setupRadioGroupRootVisual(def);
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ShadcnRadioGroupRootProps, ShadcnRadioGroupRootExposes>;
