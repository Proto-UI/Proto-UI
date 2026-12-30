import { defineHook, tw, type DefHandle, type State } from '@proto.ui/core';
import type {
  DataTableRowProps,
  DataTableRowExposes,
  DataTableHeaderProps,
  DataTableHeaderExposes,
  DataTableCellProps,
  DataTableCellExposes,
} from '@proto.ui/prototypes-base/data-table';

function setupPointerHover(def: DefHandle<any, any>) {
  const hovered = def.state.bool('dataTablePointerHover', false);
  const clear = () => hovered.set(false, 'duostrap data table pointer hover reset');
  def.event.on('pointer.enter', () => hovered.set(true, 'duostrap data table pointer hover enter'));
  def.event.on('pointer.leave', clear);
  def.event.on('pointer.cancel', clear);
  def.lifecycle.onUnmounted(clear);
  return hovered;
}

type RowPaintState = {
  hidden: State<boolean>;
  selected: State<boolean>;
  focusVisible: State<boolean>;
  palette: { selected: string };
};

export const useDataTableRowPaint = defineHook<
  DataTableRowProps,
  DataTableRowExposes,
  {},
  RowPaintState
>({
  name: 'duostrap-data-table-row-paint',
  setup(def, state) {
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
      intent: (i) => i.feedback.style.use(tw(state.palette.selected)),
    });
    def.rule({
      when: (w) => w.state(state.focusVisible).eq(true),
      intent: (i) =>
        i.feedback.style.use(tw('outline-none ring-2 ring-ring forced-colors-focus-outline')),
    });
  },
});

type HeaderPaintState = {
  hidden: State<boolean>;
  sort: State<string>;
};

export const useDataTableHeaderPaint = defineHook<
  DataTableHeaderProps,
  DataTableHeaderExposes,
  {},
  HeaderPaintState
>({
  name: 'duostrap-data-table-header-paint',
  setup(def, state) {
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
      when: (w) =>
        w.any(w.state(state.sort).eq('ascending'), w.state(state.sort).eq('descending')),
      intent: (i) => i.feedback.style.use(tw('bg-secondary underline underline-offset-4')),
    });
    // Header sorting remains with Base. Its public capture does not expose
    // the inherited structure row coordinate, so the source's first-thead
    // border exception cannot be inferred from DOM or arbitrary slot order.
  },
});

type CellPaintState = {
  hidden: State<boolean>;
};

export const useDataTableCellPaint = defineHook<
  DataTableCellProps,
  DataTableCellExposes,
  {},
  CellPaintState
>({
  name: 'duostrap-data-table-cell-paint',
  setup(def, state) {
    def.feedback.style.use(
      tw('p-[8px] leading-[20px] text-left align-top font-normal border-t border-[#ddd]')
    );
    def.rule({
      when: (w) => w.state(state.hidden).eq(false),
      intent: (i) => i.feedback.style.use(tw('table-cell')),
    });
    // Base's renderer owns the actual record text, not an anonymous slot copy.
  },
});
