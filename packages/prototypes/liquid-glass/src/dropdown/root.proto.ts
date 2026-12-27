import { definePrototype, tw } from '@proto.ui/core';
import {
  asDropdownRoot,
  type DropdownRootProps,
  type DropdownRootExposes,
} from '@proto.ui/prototypes-base/dropdown';
export default definePrototype<DropdownRootProps, DropdownRootExposes>({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'liquid-glass-dropdown-root',
  setup(def) {
    asDropdownRoot();
  },
});
