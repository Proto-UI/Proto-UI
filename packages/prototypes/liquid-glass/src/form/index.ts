import type { Prototype } from '@proto.ui/core';
import type { FormActionExposes } from '@proto.ui/prototypes-base/form';
import formResetProto from './reset.proto';
import formSubmitProto from './submit.proto';
import type { LiquidGlassFormActionProps } from './types';

export { default as formRoot } from './root.proto';
export { default as formField } from './field.proto';
export const formSubmit: Prototype<LiquidGlassFormActionProps, FormActionExposes> =
  formSubmitProto as Prototype<LiquidGlassFormActionProps, FormActionExposes>;
export type * from '@proto.ui/prototypes-base/form';
export const formReset: Prototype<LiquidGlassFormActionProps, FormActionExposes> =
  formResetProto as Prototype<LiquidGlassFormActionProps, FormActionExposes>;
export type { LiquidGlassFormActionProps, LiquidGlassFormActionVariant } from './types';
