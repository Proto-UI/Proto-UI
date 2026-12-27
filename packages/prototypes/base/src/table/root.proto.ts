import { definePrototype } from '@proto.ui/core';
import { asAccessible, asTableStructure } from '@proto.ui/hooks';
import { TABLE_STRUCTURE_FAMILY } from '@proto.ui/module-table-structure';
import type { TableRootExposes, TableRootProps } from './types';

export const tableRoot = definePrototype<TableRootProps, TableRootExposes>({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'table' },
    layout: {
      kind: 'explicit',
      targets: { react: 'table', vue3: 'table', vue2: 'table', 'web-components': 'table' },
    },
  },
  name: 'base-table-root',
  setup(def) {
    def.anatomy.claim(TABLE_STRUCTURE_FAMILY, { role: 'root' });
    const accessible = asAccessible();
    const table = asTableStructure<TableRootProps>('root');
    accessible.role(table.states.a11yRole);
    accessible.state('rowCount', table.states.rowCount);
    accessible.state('columnCount', table.states.columnCount);
    def.expose.method('getStructure', () => table.getSnapshot());
    return (render) => render.slot();
  },
});

export default tableRoot;
