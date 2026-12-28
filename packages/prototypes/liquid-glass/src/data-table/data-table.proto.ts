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
import { COMMAND_FOCUS_INSET } from '../interactive-surface';
import dataTablePreviousProto from './previous.proto';
import dataTableNextProto from './next.proto';
export type * from '@proto.ui/prototypes-base/data-table';

export interface LiquidGlassDataTableControlProps {
  variant?: 'regular' | 'prominent';
  /** Auto enhances only when live host material preferences and support allow it. */
  material?: 'auto' | 'opaque';
}

export type LiquidGlassDataTablePreviousProps = DataTablePreviousProps &
  LiquidGlassDataTableControlProps;
export type LiquidGlassDataTableNextProps = DataTableNextProps & LiquidGlassDataTableControlProps;

function setupPointerHover(def: DefHandle<any, any>) {
  const hovered = def.state.bool('dataTablePointerHover', false);
  const clear = () => hovered.set(false, 'liquid glass data table pointer hover reset');
  def.event.on('pointer.enter', () =>
    hovered.set(true, 'liquid glass data table pointer hover enter')
  );
  def.event.on('pointer.leave', clear);
  def.event.on('pointer.cancel', clear);
  def.lifecycle.onUnmounted(clear);
  return hovered;
}

// Under Liquid Glass layering, dense tabular content remains on an opaque
// content sheet (never glass-on-glass rows), while floating pagination commands
// carry the interactive Liquid Glass control layer with opaque style fallbacks.
export const dataTableRoot = definePrototype<DataTableRootProps, DataTableRootExposes>({
  name: 'liquid-glass-data-table-root',
  modules: asDataTableRoot.modules,
  setup(def) {
    const behavior = asDataTableRoot();
    def.feedback.style.use(
      tw(
        'table w-full min-w-0 max-w-full caption-bottom overflow-hidden rounded-2xl border border-border bg-secondary text-secondary-foreground shadow-sm font-sans'
      )
    );
    return behavior.render;
  },
});
export { dataTableRoot as liquidGlassDataTableRoot };

export const dataTableRow = definePrototype<DataTableRowProps, DataTableRowExposes>({
  name: 'liquid-glass-data-table-row',
  modules: asDataTableRow.modules,
  setup(def) {
    const behavior = asDataTableRow();
    const state = behavior.stateHandles;
    if (!state) throw new Error('[liquid-glass-data-table] Row state unavailable.');
    const hovered = setupPointerHover(def);
    def.feedback.style.use(tw('min-w-0 max-w-full text-foreground transition-colors'));
    def.rule({
      when: (w) => w.state(state.hidden).eq(false),
      intent: (i) => i.feedback.style.use(tw('table-row')),
    });
    def.rule({
      when: (w) => w.state(state.collectionLast).eq(false),
      intent: (i) => i.feedback.style.use(tw('border-b border-border/60')),
    });
    def.rule({
      when: (w) => w.state(state.collectionLast).eq(true),
      intent: (i) => i.feedback.style.use(tw('border-b-0')),
    });
    def.rule({
      when: (w) => w.all(w.state(state.hidden).eq(false), w.prop('header').eq(false)),
      intent: (i) => i.feedback.style.use(tw('cursor-pointer')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.state(hovered).eq(true),
          w.state(state.selected).eq(false),
          w.state(state.hidden).eq(false),
          w.prop('header').eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw('bg-muted/50')),
    });
    def.rule({
      when: (w) => w.state(state.selected).eq(true),
      intent: (i) => i.feedback.style.use(tw('bg-primary/15 text-foreground')),
    });
    def.rule({
      when: (w) => w.state(state.focusVisible).eq(true),
      intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS_INSET)),
    });
    return behavior.render;
  },
});
export { dataTableRow as liquidGlassDataTableRow };

export const dataTableCell = definePrototype<DataTableCellProps, DataTableCellExposes>({
  name: 'liquid-glass-data-table-cell',
  modules: asDataTableCell.modules,
  setup(def) {
    const behavior = asDataTableCell();
    const state = behavior.stateHandles;
    if (!state) throw new Error('[liquid-glass-data-table] Cell state unavailable.');
    def.feedback.style.use(
      tw('min-w-0 max-w-full px-4 py-3 text-left align-middle text-sm text-inherit')
    );
    def.rule({
      when: (w) => w.state(state.hidden).eq(false),
      intent: (i) => i.feedback.style.use(tw('table-cell')),
    });
    return behavior.render;
  },
});
export { dataTableCell as liquidGlassDataTableCell };

export const dataTableHeader = definePrototype<DataTableHeaderProps, DataTableHeaderExposes>({
  name: 'liquid-glass-data-table-header',
  modules: asDataTableHeader.modules,
  setup(def) {
    const behavior = asDataTableHeader();
    const state = behavior.stateHandles;
    if (!state) throw new Error('[liquid-glass-data-table] Header state unavailable.');
    const hovered = setupPointerHover(def);
    def.feedback.style.use(
      tw(
        'min-w-0 max-w-full px-4 py-3 text-left align-middle text-xs font-semibold tracking-wide select-none transition-colors'
      )
    );
    def.rule({
      when: (w) => w.state(state.hidden).eq(false),
      intent: (i) => i.feedback.style.use(tw('table-cell')),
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
          w.state(state.sort).eq('none'),
          w.any(
            w.prop('sortable').eq(false),
            w.state(hovered).eq(false),
            w.state(state.hidden).eq(true)
          )
        ),
      intent: (i) => i.feedback.style.use(tw('text-muted-foreground')),
    });
    def.rule({
      when: (w) =>
        w.any(
          w.state(state.sort).eq('ascending'),
          w.state(state.sort).eq('descending'),
          w.all(
            w.prop('sortable').eq(true),
            w.state(hovered).eq(true),
            w.state(state.hidden).eq(false)
          )
        ),
      intent: (i) => i.feedback.style.use(tw('text-foreground')),
    });
    def.rule({
      when: (w) =>
        w.all(
          w.prop('sortable').eq(true),
          w.state(hovered).eq(true),
          w.state(state.hidden).eq(false)
        ),
      intent: (i) => i.feedback.style.use(tw('bg-muted/50')),
    });
    def.rule({
      when: (w) => w.any(w.state(state.sort).eq('ascending'), w.state(state.sort).eq('descending')),
      intent: (i) => i.feedback.style.use(tw('underline underline-offset-4')),
    });
    return behavior.render;
  },
});
export { dataTableHeader as liquidGlassDataTableHeader };

export const dataTableCaption = definePrototype<DataTableCaptionProps, DataTableCaptionExposes>({
  name: 'liquid-glass-data-table-caption',
  modules: asDataTableCaption.modules,
  setup(def) {
    const behavior = asDataTableCaption();
    def.feedback.style.use(
      tw('table-caption mt-3 px-2 text-left text-xs font-medium text-muted-foreground')
    );
    return behavior.render;
  },
});
export { dataTableCaption as liquidGlassDataTableCaption };

export const dataTablePrevious: Prototype<
  LiquidGlassDataTablePreviousProps,
  DataTablePreviousExposes
> = dataTablePreviousProto as unknown as Prototype<
  LiquidGlassDataTablePreviousProps,
  DataTablePreviousExposes
>;
export { dataTablePrevious as liquidGlassDataTablePrevious };

export const dataTableNext: Prototype<LiquidGlassDataTableNextProps, DataTableNextExposes> =
  dataTableNextProto as unknown as Prototype<LiquidGlassDataTableNextProps, DataTableNextExposes>;
export { dataTableNext as liquidGlassDataTableNext };

export { dataTableHeaderRow, liquidGlassDataTableHeaderRow } from './header-row.proto';
