import { BRUTALIST_FOCUS_TOKENS, BRUTALIST_STRUCTURE_TOKENS } from '../style';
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
import { definePrototype, tw, type Definition } from '@proto.ui/core/authoring';
import { baseState, type Prototype } from '../transition/base-bridge';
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

function setupPointerHover(def: Definition) {
  const hovered = def.state.define('dataTablePointerHover', { initialize: () => false });
  const clear = def.action('clearHover', (run) => run.set(hovered, false));
  const enter = def.action('enterHover', (run) => run.set(hovered, true));
  def.event.on('pointer.enter', enter);
  def.event.on('pointer.leave', clear);
  def.event.on('pointer.cancel', clear);
  def.lifecycle.onUnmounted(clear);
  return hovered;
}

export const dataTableRoot = definePrototype({
  name: 'brutalist-data-table-root',
  setup(def) {
    asDataTableRoot();
    def.rule({
      when: () => true,
      style: tw(
        `table w-full min-w-0 max-w-full caption-bottom bg-secondary-background text-foreground ${BRUTALIST_STRUCTURE_TOKENS}`
      ),
    });
    return (r) => r.slot();
  },
}) as Prototype<DataTableRootProps, DataTableRootExposes>;
export { dataTableRoot as brutalistDataTableRoot };

export const dataTableRow = definePrototype({
  name: 'brutalist-data-table-row',
  setup(def) {
    const behavior = asDataTableRow();
    const state = behavior.stateHandles;
    if (state === undefined) throw new Error('[brutalist-data-table] Row state unavailable.');
    const { header } = def.props.define({
      header: { type: 'boolean', default: false, empty: 'fallback' },
    });
    const hidden = baseState(def, 'hidden', state.hidden);
    const selected = baseState(def, 'selected', state.selected);
    const collectionLast = baseState(def, 'collectionLast', state.collectionLast);
    const focusVisible = baseState(def, 'focusVisible', state.focusVisible);
    const hovered = setupPointerHover(def);
    def.rule({
      when: () => true,
      style: tw('min-w-0 max-w-full font-sans font-medium'),
    });
    def.rule({
      when: (w) => !w.get(hidden),
      style: tw('table-row'),
    });
    def.rule({
      when: (w) => !w.get(collectionLast),
      style: tw('border-b-2 border-black'),
    });
    def.rule({
      when: (w) => w.get(collectionLast),
      style: tw('border-b-0'),
    });
    def.rule({
      when: (w) => !w.get(hidden) && !w.get(header),
      style: tw('cursor-pointer'),
    });
    def.rule({
      when: (w) => !w.get(selected) && (!w.get(hovered) || w.get(hidden) || w.get(header)),
      style: tw('bg-secondary-background text-foreground'),
    });
    def.rule({
      when: (w) => w.get(hovered) && !w.get(selected) && !w.get(hidden) && !w.get(header),
      style: tw('bg-background text-foreground'),
    });
    def.rule({
      when: (w) => w.get(selected),
      style: tw('bg-main text-main-foreground'),
    });
    def.rule({
      when: (w) => w.get(focusVisible),
      style: tw(`${BRUTALIST_FOCUS_TOKENS} forced-colors-focus-outline`),
    });
    return (r) => r.slot();
  },
}) as Prototype<DataTableRowProps, DataTableRowExposes>;
export { dataTableRow as brutalistDataTableRow };

export const dataTableCell = definePrototype({
  name: 'brutalist-data-table-cell',
  setup(def) {
    const behavior = asDataTableCell();
    const state = behavior.stateHandles;
    if (state === undefined) throw new Error('[brutalist-data-table] Cell state unavailable.');
    const hidden = baseState(def, 'hidden', state.hidden);
    const value = baseState(def, 'displayValue', state.displayValue);
    const { renderValue } = def.props.define({
      renderValue: { type: 'boolean', default: true, empty: 'fallback' },
    });
    def.rule({
      when: () => true,
      style: tw(
        'min-w-0 max-w-full px-4 py-3 text-left align-middle text-sm font-sans font-medium text-inherit'
      ),
    });
    def.rule({
      when: (w) => !w.get(hidden),
      style: tw('table-cell'),
    });
    return (r) => (r.get(renderValue) ? r.el('div', {}, [r.get(value)]) : r.slot());
  },
}) as Prototype<DataTableCellProps, DataTableCellExposes>;
export { dataTableCell as brutalistDataTableCell };

export const dataTableHeader = definePrototype({
  name: 'brutalist-data-table-header',
  setup(def) {
    const behavior = asDataTableHeader();
    const state = behavior.stateHandles;
    if (state === undefined) throw new Error('[brutalist-data-table] Header state unavailable.');
    const hidden = baseState(def, 'hidden', state.hidden);
    const sort = baseState(def, 'sort', state.sort);
    const { sortable } = def.props.define({
      sortable: { type: 'boolean', default: true, empty: 'fallback' },
    });
    const hovered = setupPointerHover(def);
    def.rule({
      when: () => true,
      style: tw(
        'min-w-0 max-w-full px-4 py-3 text-left align-middle text-sm font-heading font-bold text-foreground select-none'
      ),
    });
    def.rule({
      when: (w) => !w.get(hidden),
      style: tw('table-cell'),
    });
    def.rule({
      when: (w) => w.get(sortable),
      style: tw('cursor-pointer'),
    });
    def.rule({
      when: (w) => !w.get(sortable),
      style: tw('cursor-default'),
    });
    def.rule({
      when: (w) => w.get(sortable) && w.get(hovered) && !w.get(hidden),
      style: tw('bg-main/20'),
    });
    def.rule({
      when: (w) => w.get(sort) === 'ascending' || w.get(sort) === 'descending',
      style: tw('underline underline-offset-4'),
    });
    return (r) => r.slot();
  },
}) as Prototype<DataTableHeaderProps, DataTableHeaderExposes>;
export { dataTableHeader as brutalistDataTableHeader };

export const dataTableCaption = definePrototype({
  name: 'brutalist-data-table-caption',
  setup(def) {
    asDataTableCaption();
    def.rule({
      when: () => true,
      style: tw(
        'table-caption mt-3 px-2 py-1 text-left text-sm font-heading font-bold text-foreground'
      ),
    });
    return (r) => r.slot();
  },
}) as unknown as Prototype<DataTableCaptionProps, DataTableCaptionExposes>;
export { dataTableCaption as brutalistDataTableCaption };

export const dataTablePrevious: Prototype<DataTablePreviousProps, DataTablePreviousExposes> =
  dataTablePreviousProto as unknown as Prototype<DataTablePreviousProps, DataTablePreviousExposes>;
export { dataTablePrevious as brutalistDataTablePrevious };

export const dataTableNext: Prototype<DataTableNextProps, DataTableNextExposes> =
  dataTableNextProto as unknown as Prototype<DataTableNextProps, DataTableNextExposes>;
export { dataTableNext as brutalistDataTableNext };

export { dataTableHeaderRow, brutalistDataTableHeaderRow } from './header-row.proto';
