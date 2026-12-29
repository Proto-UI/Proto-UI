import { definePrototype } from '@proto.ui/core/authoring';
import { asCheckboxGroupAll } from '@proto.ui/prototypes-base/checkbox-group/all/proto';
import { setupCheckboxRow } from './indicator-paint';

export default definePrototype({
  name: 'liquid-glass-checkbox-group-all',
  setup(def) {
    return setupCheckboxRow(def, asCheckboxGroupAll());
  },
});
