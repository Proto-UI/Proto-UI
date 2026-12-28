import type {
  DataTableRootProps,
  DataTableRootExposes,
  DataTableRowProps,
  DataTableRowExposes,
  DataTableCellProps,
  DataTableCellExposes,
  DataTableHeaderProps,
  DataTableHeaderExposes,
  DataTableCaptionProps,
  DataTableCaptionExposes,
  DataTablePreviousProps,
  DataTablePreviousExposes,
  DataTableNextProps,
  DataTableNextExposes,
} from '@proto.ui/prototypes-base/data-table';
import { definePrototype, tw, type DefHandle, type Prototype } from '@proto.ui/core';
import {
  asDataTableRoot,
  asDataTableRow,
  asDataTableCell,
  asDataTableHeader,
  asDataTableCaption,
} from '@proto.ui/prototypes-base/data-table';
import dataTablePreviousProto from './previous.proto';
import dataTableNextProto from './next.proto';
export type * from '@proto.ui/prototypes-base/data-table';

function setupPointerHover(def: DefHandle<any, any>) {
  const hovered = def.state.bool('dataTablePointerHover', false);
  const clear = () => hovered.set(false, 'duostrap data table pointer hover reset');
  def.event.on('pointer.enter', () => hovered.set(true, 'duostrap data table pointer hover enter'));
  def.event.on('pointer.leave', clear);
  def.event.on('pointer.cancel', clear);
  def.lifecycle.onUnmounted(clear);
  return hovered;
}

// Base owns sorting, paging, selection and passive Table Structure. Bootstrap
// 2.3.2 has .table, not this interactive DataTable protocol. The baseline table
// recipe is used while guarding display tokens against Base's hidden state.
export const dataTableRoot = definePrototype<DataTableRootProps, DataTableRootExposes>({
  name: 'duostrap-data-table-root',
  modules: asDataTableRoot.modules,
  setup(def) {
    const behavior = asDataTableRoot();
    def.feedback.style.use(
      tw(
        'table w-full max-w-full mb-[20px] border-collapse border-spacing-0 bg-transparent font-sans text-[14px] leading-[20px] text-foreground'
      )
    );
    return behavior.render;
  },
});
export { dataTableRoot as duostrapDataTableRoot };

export const dataTableRow = definePrototype<DataTableRowProps, DataTableRowExposes>({
  name: 'duostrap-data-table-row',
  modules: asDataTableRow.modules,
  setup(def) {
    const behavior = asDataTableRow();
    const state = behavior.stateHandles!;
    const hovered = setupPointerHover(def);
    def.rule({
      when: (w) => w.state(state.hidden).eq(false),
      intent: (i) => i.feedback.style.use(tw('table-row')),
    });
    def.rule({
      when: (w) => w.all(w.state(state.hidden).eq(false), w.prop('header').eq(false)),
      intent: (i) => i.feedback.style.use(tw('cursor-pointer')),
    });
    // Classic Duostrap .table-hover row highlight (#f5f5f5 in light theme via secondary).
    def.rule({
      when: (w) =>
        w.all(
          w.state(hovered).eq(true),
          w.state(state.selected).eq(false),
          w.state(state.hidden).eq(false),
          w.prop('header').eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw('bg-secondary')),
    });
    // Selection is a Proto extension, using the family accent pair; the light value is the source .info palette.
    def.rule({
      when: (w) => w.state(state.selected).eq(true),
      intent: (i) => i.feedback.style.use(tw('bg-accent text-accent-foreground')),
    });
    def.rule({
      when: (w) => w.state(state.focusVisible).eq(true),
      intent: (i) =>
        i.feedback.style.use(tw('outline-none ring-2 ring-ring forced-colors-focus-outline')),
    });
    return behavior.render;
  },
});
export { dataTableRow as duostrapDataTableRow };

export const dataTableCell = definePrototype<DataTableCellProps, DataTableCellExposes>({
  name: 'duostrap-data-table-cell',
  modules: asDataTableCell.modules,
  setup(def) {
    const behavior = asDataTableCell();
    const state = behavior.stateHandles!;
    def.feedback.style.use(
      tw('p-[8px] leading-[20px] text-left align-top font-normal border-t border-[#ddd]')
    );
    def.rule({
      when: (w) => w.state(state.hidden).eq(false),
      intent: (i) => i.feedback.style.use(tw('table-cell')),
    });
    // Base's renderer owns the actual record text, not an anonymous slot copy.
    return behavior.render;
  },
});
export { dataTableCell as duostrapDataTableCell };

export const dataTableHeader = definePrototype<DataTableHeaderProps, DataTableHeaderExposes>({
  name: 'duostrap-data-table-header',
  modules: asDataTableHeader.modules,
  setup(def) {
    const behavior = asDataTableHeader();
    const state = behavior.stateHandles!;
    const hovered = setupPointerHover(def);
    def.feedback.style.use(
      tw('p-[8px] leading-[20px] text-left font-bold border-t border-[#ddd] select-none')
    );
    def.rule({
      when: (w) => w.state(state.hidden).eq(false),
      intent: (i) => i.feedback.style.use(tw('table-cell')),
    });
    def.rule({
      when: (w) => w.prop('headerKind').eq('column'),
      intent: (i) => i.feedback.style.use(tw('align-bottom')),
    });
    def.rule({
      when: (w) => w.not(w.prop('headerKind').eq('column')),
      intent: (i) => i.feedback.style.use(tw('align-top')),
    });
    def.rule({
      when: (w) => w.prop('sortable').eq(true),
      intent: (i) => i.feedback.style.use(tw('cursor-pointer')),
    });
    def.rule({
      when: (w) => w.prop('sortable').eq(false),
      intent: (i) => i.feedback.style.use(tw('cursor-default')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.prop('sortable').eq(true),
          w.state(hovered).eq(true),
          w.state(state.hidden).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw('bg-secondary')),
    });
    def.rule({
      when: (w) => w.any(w.state(state.sort).eq('ascending'), w.state(state.sort).eq('descending')),
      intent: (i) => i.feedback.style.use(tw('bg-secondary underline underline-offset-4')),
    });
    // Header sorting remains with Base. Its public capture does not expose
    // the inherited structure row coordinate, so the source's first-thead
    // border exception cannot be inferred from DOM or arbitrary slot order.
    return behavior.render;
  },
});
export { dataTableHeader as duostrapDataTableHeader };

export const dataTableCaption = definePrototype<DataTableCaptionProps, DataTableCaptionExposes>({
  name: 'duostrap-data-table-caption',
  modules: asDataTableCaption.modules,
  setup(def) {
    const behavior = asDataTableCaption();
    def.feedback.style.use(tw('table-caption text-center font-normal'));
    return behavior.render;
  },
});
export { dataTableCaption as duostrapDataTableCaption };

// These are standalone Proto paging commands, not a fabricated Bootstrap
// .pagination ul/li topology. Consume passive .btn paint, not another Button.
export const dataTablePrevious: Prototype<DataTablePreviousProps, DataTablePreviousExposes> =
  dataTablePreviousProto as unknown as Prototype<DataTablePreviousProps, DataTablePreviousExposes>;
export { dataTablePrevious as duostrapDataTablePrevious };

export const dataTableNext: Prototype<DataTableNextProps, DataTableNextExposes> =
  dataTableNextProto as unknown as Prototype<DataTableNextProps, DataTableNextExposes>;
export { dataTableNext as duostrapDataTableNext };

export { dataTableHeaderRow, duostrapDataTableHeaderRow } from './header-row.proto';
