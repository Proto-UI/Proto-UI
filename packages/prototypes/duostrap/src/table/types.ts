import type {
  TableRootExposes,
  TableCaptionProps,
  TableCaptionExposes,
  TableRowExposes,
  TableHeaderCellProps,
  TableHeaderCellExposes,
  TableCellProps,
  TableCellExposes,
} from '@proto.ui/prototypes-base/table';

export interface DuostrapTableRootProps {
  /** Applies the classic Duostrap `.table-bordered` outer frame and 4px radius. */
  bordered?: boolean;
}
export type DuostrapTableRootExposes = TableRootExposes;

export type DuostrapTableCaptionProps = TableCaptionProps;
export type DuostrapTableCaptionExposes = TableCaptionExposes;

/**
 * Caller-supplied visual membership for Duostrap row presentation.
 * Does not declare a Table Structure row-group or change accessibility.
 */
export type DuostrapTableSection = 'header' | 'body' | 'footer';
export type DuostrapTableRowTone = 'default' | 'info' | 'warning' | 'error';

export interface DuostrapTableRowProps {
  /** Caller identifies the visual section; defaults to `'body'`. */
  section?: DuostrapTableSection;
  /** Applies Duostrap `.table-striped` secondary tint on body rows. */
  striped?: boolean;
  /** Enables passive Duostrap `.table-hover` highlight on body rows. */
  hoverable?: boolean;
  /** Applies classic Duostrap contextual row coloring (`info` | `warning` | `error`). */
  tone?: DuostrapTableRowTone;
}
export type DuostrapTableRowExposes = TableRowExposes;

export interface DuostrapTableHeaderCellProps extends TableHeaderCellProps {
  /** Applies Duostrap `.table-condensed` padding (`4px 5px`). */
  condensed?: boolean;
  /** Applies a leading vertical cell rule for `.table-bordered` layouts. */
  bordered?: boolean;
}
export type DuostrapTableHeaderCellExposes = TableHeaderCellExposes;

export interface DuostrapTableCellProps extends TableCellProps {
  /** Applies Duostrap `.table-condensed` padding (`4px 5px`). */
  condensed?: boolean;
  /** Applies a leading vertical cell rule for `.table-bordered` layouts. */
  bordered?: boolean;
}
export type DuostrapTableCellExposes = TableCellExposes;
