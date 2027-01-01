import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asSwitchRoot } from '@proto.ui/prototypes-base/switch/root/proto';
import { setupSwitchRootVisual04 } from './root-visual04';
import type { ShadcnSwitchRootExposes, ShadcnSwitchRootProps } from './types';

const switchRoot = definePrototype({
  name: 'shadcn-switch-root',
  setup(def) {
    setupSwitchRootVisual04(def, asSwitchRoot());
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ShadcnSwitchRootProps, ShadcnSwitchRootExposes>;

export default switchRoot;
