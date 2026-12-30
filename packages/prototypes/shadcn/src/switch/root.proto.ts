import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asSwitchRoot } from '@proto.ui/prototypes-base/switch/root/proto';
import { setupSwitchRootVisual04 } from './root-visual04';
import { SHOWN_ON } from './visual';
import type { ShadcnSwitchRootExposes, ShadcnSwitchRootProps } from './types';

const switchRoot = definePrototype({
  name: 'shadcn-switch-root',
  setup(def) {
    const { percentage, disabled, focusVisible, direction } = asSwitchRoot();
    // The track takes the colour of the half that the knob is in, so it turns during a drag.
    const shownOn = def.derive('switchShownOn', (read) => read.get(percentage) >= SHOWN_ON);
    setupSwitchRootVisual04(def, { shownOn, disabled, focusVisible, direction });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ShadcnSwitchRootProps, ShadcnSwitchRootExposes>;

export default switchRoot;
