import type { AsHookCaller, Prototype } from '@proto.ui/core';
import fieldsetRootProto, { asFieldsetRoot as asFieldsetRootProto } from './root.proto';
import fieldsetLegendProto, { asFieldsetLegend as asFieldsetLegendProto } from './legend.proto';
import fieldsetDescriptionProto, {
  asFieldsetDescription as asFieldsetDescriptionProto,
} from './description.proto';
import type {
  FieldsetRootExposes,
  FieldsetRootProps,
  FieldsetAsHookContract,
  FieldsetPartProps,
} from './types';
import type { FieldsetHookResult } from './root.proto';

export * from './types';
export * from './shared';

export const asFieldsetRoot: AsHookCaller<
  FieldsetRootProps,
  FieldsetRootExposes,
  FieldsetAsHookContract
> = asFieldsetRootProto as unknown as AsHookCaller<
  FieldsetRootProps,
  FieldsetRootExposes,
  FieldsetAsHookContract
>;

export const fieldsetRoot: Prototype<FieldsetRootProps, FieldsetRootExposes> =
  fieldsetRootProto as Prototype<FieldsetRootProps, FieldsetRootExposes>;

export const asFieldsetLegend: AsHookCaller<
  FieldsetPartProps,
  FieldsetRootExposes,
  FieldsetAsHookContract
> = asFieldsetLegendProto as unknown as AsHookCaller<
  FieldsetPartProps,
  FieldsetRootExposes,
  FieldsetAsHookContract
>;

export const fieldsetLegend: Prototype<FieldsetPartProps, FieldsetRootExposes> =
  fieldsetLegendProto as Prototype<FieldsetPartProps, FieldsetRootExposes>;

export const asFieldsetDescription: AsHookCaller<
  FieldsetPartProps,
  FieldsetRootExposes,
  FieldsetAsHookContract
> = asFieldsetDescriptionProto as unknown as AsHookCaller<
  FieldsetPartProps,
  FieldsetRootExposes,
  FieldsetAsHookContract
>;

export const fieldsetDescription: Prototype<FieldsetPartProps, FieldsetRootExposes> =
  fieldsetDescriptionProto as Prototype<FieldsetPartProps, FieldsetRootExposes>;

export type { FieldsetHookResult };
