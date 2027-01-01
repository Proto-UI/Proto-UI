import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import type { FieldControlExposes } from '@proto.ui/prototypes-base/field';
import { asFieldTextControl } from '@proto.ui/prototypes-base/field/control/proto';
import { setupInputVisual04 } from '../input/visual04';
import type { ShadcnFieldControlProps } from './types';

export default definePrototype({
  name: 'shadcn-field-control',
  setup(def) {
    const state = asFieldTextControl();
    setupInputVisual04(def, state, { kind: 'some', value: state.invalid }, true);
    return (r) => r.nativeControl();
  },
}) as Prototype<ShadcnFieldControlProps, FieldControlExposes>;
