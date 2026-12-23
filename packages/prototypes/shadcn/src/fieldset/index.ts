import type { Prototype } from '@proto.ui/core';
import type { FieldsetRootExposes } from '@proto.ui/prototypes-base/fieldset';
import root from './root.proto';
import legend from './legend.proto';
import description from './description.proto';
import type {
  ShadcnFieldsetRootProps,
  ShadcnFieldsetPartProps,
  ShadcnFieldsetLegendProps,
} from './types';
const fieldsetRoot = root as unknown as Prototype<ShadcnFieldsetRootProps, FieldsetRootExposes>;
const fieldsetLegend = legend as unknown as Prototype<
  ShadcnFieldsetLegendProps,
  FieldsetRootExposes
>;
const fieldsetDescription = description as unknown as Prototype<
  ShadcnFieldsetPartProps,
  FieldsetRootExposes
>;
export { fieldsetRoot, fieldsetLegend, fieldsetDescription };
export type * from '@proto.ui/prototypes-base/fieldset';
export type {
  ShadcnFieldsetRootProps,
  ShadcnFieldsetPartProps,
  ShadcnFieldsetLegendProps,
} from './types';
