import type { Prototype } from '@proto.ui/core';
import fieldsetRootProto from './root.proto';
import fieldsetLegendProto from './legend.proto';
import fieldsetDescriptionProto from './description.proto';
import type { FieldsetRootExposes, FieldsetRootProps, FieldsetPartProps } from './types';

export * from './types';
export * from './shared';
export { asFieldsetRoot } from './root.proto';
export { asFieldsetLegend } from './legend.proto';
export { asFieldsetDescription } from './description.proto';
export type { FieldsetHookResult } from './root.proto';

export const fieldsetRoot: Prototype<FieldsetRootProps, FieldsetRootExposes> =
  fieldsetRootProto as Prototype<FieldsetRootProps, FieldsetRootExposes>;
export const fieldsetLegend: Prototype<FieldsetPartProps, FieldsetRootExposes> =
  fieldsetLegendProto as Prototype<FieldsetPartProps, FieldsetRootExposes>;
export const fieldsetDescription: Prototype<FieldsetPartProps, FieldsetRootExposes> =
  fieldsetDescriptionProto as Prototype<FieldsetPartProps, FieldsetRootExposes>;
