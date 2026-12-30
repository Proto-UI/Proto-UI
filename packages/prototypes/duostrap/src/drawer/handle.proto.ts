import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import {
  asDrawerHandle,
  type DrawerHandleProps,
  type DrawerHandleExposes,
} from '@proto.ui/prototypes-base/drawer';
import { useDrawerEdge } from './presentation';

export default definePrototype({
  name: 'duostrap-drawer-handle',
  setup(def) {
    useDrawerEdge(asDrawerHandle());
    def.rule({ when: () => true, style: tw('border border-border bg-muted shadow-inner') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<DrawerHandleProps, DrawerHandleExposes>;
