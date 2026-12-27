import { defineAsHook, definePrototype, tw, type State } from '@proto.ui/core';
import {
  tableHeaderCell as baseTableHeaderCell,
  type TableHeaderCellProps,
  type TableHeaderCellExposes,
} from '@proto.ui/prototypes-base/table';
import type { DuostrapTableHeaderCellExposes, DuostrapTableHeaderCellProps } from './types';

type HeaderCellBehaviorContract = {
  asHooks: {
    'asTableStructure:headerCell': {
      readonly states: { readonly row: State<number> };
    };
  };
};

const asTableHeaderCell = defineAsHook<
  TableHeaderCellProps,
  TableHeaderCellExposes,
  HeaderCellBehaviorContract
>({ ...baseTableHeaderCell, name: 'as-duostrap-table-header-cell-base' });

export const tableHeaderCell = definePrototype<
  DuostrapTableHeaderCellProps,
  DuostrapTableHeaderCellExposes
>({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'th' },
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
  name: 'duostrap-table-header-cell',
  modules: asTableHeaderCell.modules,
  setup(def) {
    const behavior = asTableHeaderCell();
    const table = behavior.getAsHookHandle?.('asTableStructure:headerCell');
    if (!table)
      throw new Error('[duostrap-table-header-cell] Base Table Structure handle required.');
    def.props.define({
      condensed: { type: 'boolean', empty: 'fallback' },
      bordered: { type: 'boolean', empty: 'fallback' },
    });
    def.props.setDefaults({ condensed: false, bordered: false });
    def.feedback.style.use(tw('table-cell leading-[20px] text-start font-bold border-border'));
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
    // Base has no thead/tbody owners. Its explicit header kind is the lawful
    // presentation distinction: column headings bottom-align, row headings do not.
    def.rule({
      when: (w) => w.prop('headerKind').eq('column'),
      intent: (i) => i.feedback.style.use(tw('align-bottom')),
    });
    def.rule({
      when: (w) => w.not(w.prop('headerKind').eq('column')),
      intent: (i) => i.feedback.style.use(tw('align-top')),
    });
    // Table Structure publishes one-based coordinates for ARIA. Preserve the
    // first-heading-row border exception without inferring topology from slot text.
    def.rule({
      when: (w) => w.not(w.all(w.prop('headerKind').eq('column'), w.state(table.states.row).eq(1))),
      intent: (i) => i.feedback.style.use(tw('border-t')),
    });
    return behavior.render;
  },
});

export default tableHeaderCell;
