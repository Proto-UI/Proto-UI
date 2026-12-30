import { projectBase } from './base-projection';
import { definePrototype } from '@proto.ui/core/authoring';
import {
  asFieldSwitch,
  type FieldSwitchProps,
  type FieldSwitchExposes,
} from '@proto.ui/prototypes-base/field';
import { setupFieldSwitchVisual } from '../switch/root-visual';
import type { BrutalistSwitchRootProps, BrutalistSwitchRootExposes } from '../switch/types';
export type BrutalistFieldSwitchProps = FieldSwitchProps & BrutalistSwitchRootProps;
export type BrutalistFieldSwitchExposes = FieldSwitchExposes & BrutalistSwitchRootExposes;
const prototype = definePrototype({
  name: 'brutalist-field-switch',
  setup(def) {
    setupFieldSwitchVisual(def);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default projectBase<BrutalistFieldSwitchProps, BrutalistFieldSwitchExposes>(
  prototype,
  asFieldSwitch.modules
);
