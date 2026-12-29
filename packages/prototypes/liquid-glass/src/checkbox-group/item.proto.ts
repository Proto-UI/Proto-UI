import { definePrototype } from '@proto.ui/core/authoring';
import { asCheckboxGroupItem } from '@proto.ui/prototypes-base/checkbox-group/item/proto';
import { setupCheckboxRow } from './indicator-paint';

export default definePrototype({
  name: 'liquid-glass-checkbox-group-item',
  setup(def) {
    return setupCheckboxRow(def, asCheckboxGroupItem());
  },
});
