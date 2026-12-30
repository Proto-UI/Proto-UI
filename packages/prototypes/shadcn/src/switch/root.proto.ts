import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asSwitchRoot } from '@proto.ui/prototypes-base/switch/root/proto';
import { setupSwitchRootVisual04 } from './root-visual04';
import type { ShadcnSwitchRootExposes, ShadcnSwitchRootProps } from './types';

const switchRoot = definePrototype({
  name: 'shadcn-switch-root',
  setup(def) {
    const { checked, disabled, focusVisible, direction } = asSwitchRoot();
    setupSwitchRootVisual04(def, { checked, disabled, focusVisible, direction });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ShadcnSwitchRootProps, ShadcnSwitchRootExposes>;

export default switchRoot;
