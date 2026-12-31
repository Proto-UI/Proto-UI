/** The inputs of `availableLayout`: a panel that lies on one edge of the available region. */

/** Where each input of the overlay layout stands in the authored `availableLayout` record. */
export const OVERLAY_LAYOUT_INPUTS = {
  layoutEdge: ['edge'],
  layoutExtent: ['extent'],
  layoutFraction: ['fraction'],
  layoutMinimumUnit: ['minimum', 'unit'],
  layoutMinimumValue: ['minimum', 'value'],
  layoutMaximumUnit: ['maximum', 'unit'],
  layoutMaximumValue: ['maximum', 'value'],
  layoutDisplacement: ['displacement'],
  layoutInsetSize: ['inset', 'size'],
  layoutInsetUntil: ['inset', 'until'],
  layoutSettleWhen: ['settle', 'when'],
  layoutSettleResponse: ['settle', 'response'],
  layoutSettleDamping: ['settle', 'damping'],
} as const satisfies Readonly<Record<string, readonly [string] | readonly [string, string]>>;

const LENGTH_UNITS = ['logical', 'root-text', 'available', 'available-minus-root-text'] as const;

/** The names that the layout inputs of an overlay can take. */
export const overlayLayoutNames = {
  layoutEdge: ['top', 'right', 'bottom', 'left'],
  layoutExtent: ['intrinsic', 'fraction'],
  layoutMinimumUnit: LENGTH_UNITS,
  layoutMaximumUnit: LENGTH_UNITS,
} as const;
