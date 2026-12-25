import type { Prototype } from '@proto.ui/core';
import type {
  FieldsetPartProps,
  FieldsetRootExposes,
  FieldsetRootProps,
} from '@proto.ui/prototypes-base/fieldset';
import root from './root.proto';
import legend from './legend.proto';
import description from './description.proto';
import fieldsetRows from './rows.proto';
const fieldsetRoot = root as unknown as Prototype<FieldsetRootProps, FieldsetRootExposes>;
const fieldsetLegend = legend as unknown as Prototype<
  import('./legend.proto').LiquidGlassFieldsetLegendProps,
  FieldsetRootExposes
>;
const fieldsetDescription = description as unknown as Prototype<
  FieldsetPartProps,
  FieldsetRootExposes
>;
export { fieldsetRoot, fieldsetLegend, fieldsetRows, fieldsetDescription };
export type * from '@proto.ui/prototypes-base/fieldset';
export type { LiquidGlassFieldsetLegendProps } from './legend.proto';
