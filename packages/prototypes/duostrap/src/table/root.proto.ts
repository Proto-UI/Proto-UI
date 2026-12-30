import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asTableRoot } from './base';
import { useTableRootPaint } from './paint';
import type { DuostrapTableRootExposes, DuostrapTableRootProps } from './types';

export const tableRoot = definePrototype({
  name: 'duostrap-table-root',
  setup() {
    asTableRoot();
    useTableRootPaint();
    return (r) => r.slot();
  },
}) as unknown as Prototype<DuostrapTableRootProps, DuostrapTableRootExposes>;

export default tableRoot;
