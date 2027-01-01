import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import type { FieldSwitchExposes, FieldSwitchProps } from '@proto.ui/prototypes-base/field';
import { asFieldSwitch } from '@proto.ui/prototypes-base/field/switch/proto';
import { setupSwitchRootVisual04 } from '../switch/root-visual04';
import type { ShadcnSwitchRootExposes, ShadcnSwitchRootProps } from '../switch/types';

export type ShadcnFieldSwitchProps = FieldSwitchProps & ShadcnSwitchRootProps;
export type ShadcnFieldSwitchExposes = FieldSwitchExposes & ShadcnSwitchRootExposes;
export default definePrototype({
  name: 'shadcn-field-switch',
  setup(def) {
    const state = asFieldSwitch();
    setupSwitchRootVisual04(def, state, { kind: 'some', value: state.invalid });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ShadcnFieldSwitchProps, ShadcnFieldSwitchExposes>;
