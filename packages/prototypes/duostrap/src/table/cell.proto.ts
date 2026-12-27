import { defineAsHook, definePrototype, tw } from '@proto.ui/core';
import {
  tableCell as baseTableCell,
  type TableCellProps,
  type TableCellExposes,
} from '@proto.ui/prototypes-base/table';
import type { DuostrapTableCellExposes, DuostrapTableCellProps } from './types';

const asTableCell = defineAsHook<TableCellProps, TableCellExposes, {}>({
  ...baseTableCell,
  name: 'as-duostrap-table-cell-base',
});

export const tableCell = definePrototype<DuostrapTableCellProps, DuostrapTableCellExposes>({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'td' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'table-cell',
        vue3: 'table-cell',
        vue2: 'table-cell',
        'web-components': 'table-cell',
      },
    },
    contentModel: 'table-cell',
  },
  name: 'duostrap-table-cell',
  modules: asTableCell.modules,
  setup(def) {
    const behavior = asTableCell();
    def.props.define({
      condensed: { type: 'boolean', empty: 'fallback' },
      bordered: { type: 'boolean', empty: 'fallback' },
    });
    def.props.setDefaults({ condensed: false, bordered: false });
    def.feedback.style.use(
      tw('table-cell leading-[20px] align-top font-normal border-t border-border')
    );
    def.rule({
      when: (w) => w.prop('condensed').eq(false),
      intent: (i) => i.feedback.style.use(tw('p-[8px]')),
    });
    def.rule({
      when: (w) => w.prop('condensed').eq(true),
      intent: (i) => i.feedback.style.use(tw('px-[5px] py-[4px]')),
    });
    def.rule({
      when: (w) => w.prop('bordered').eq(true),
      intent: (i) => i.feedback.style.use(tw('border-l')),
    });
    return behavior.render;
  },
});

export default tableCell;
