import type {
  FieldSelectTriggerProps,
  FieldSelectTriggerExposes,
} from '@proto.ui/prototypes-base/field';
import fieldLabelProto from './label.proto';
import fieldErrorProto from './error.proto';
import fieldValidityProto from './validity.proto';
import type {
  FieldLabelExposes,
  FieldDescriptionExposes,
  FieldLabelProps,
  FieldDescriptionProps,
  FieldErrorExposes,
  FieldErrorProps,
  FieldValidityExposes,
  FieldValidityProps,
} from '@proto.ui/prototypes-base/field';
import type { Prototype } from '@proto.ui/core';
import fieldDescriptionProto from './description.proto';

export { default as fieldRoot, default as liquidGlassFieldRoot } from './root.proto';
export const fieldLabel: Prototype<FieldLabelProps, FieldLabelExposes> =
  fieldLabelProto as Prototype<FieldLabelProps, FieldLabelExposes>;
export { fieldLabel as liquidGlassFieldLabel };
export type { LiquidGlassFieldControlProps } from './control.proto';
export { default as fieldControl, default as liquidGlassFieldControl } from './control.proto';
export const fieldDescription: Prototype<FieldDescriptionProps, FieldDescriptionExposes> =
  fieldDescriptionProto as Prototype<FieldDescriptionProps, FieldDescriptionExposes>;
export { fieldDescription as liquidGlassFieldDescription };
export const fieldError: Prototype<FieldErrorProps, FieldErrorExposes> =
  fieldErrorProto as Prototype<FieldErrorProps, FieldErrorExposes>;
export { fieldError as liquidGlassFieldError };
export const fieldValidity: Prototype<FieldValidityProps, FieldValidityExposes> =
  fieldValidityProto as Prototype<FieldValidityProps, FieldValidityExposes>;
export { fieldValidity as liquidGlassFieldValidity };
export type {
  FieldRootProps,
  FieldRootExposes,
  FieldLabelProps,
  FieldLabelExposes,
  FieldControlProps,
  FieldControlExposes,
  FieldDescriptionProps,
  FieldDescriptionExposes,
  FieldErrorProps,
  FieldErrorExposes,
  FieldValidityProps,
  FieldValidityExposes,
  FieldTextareaProps,
  FieldTextareaExposes,
  FieldTextareaAsHookContract,
  FieldSelectTriggerProps,
  FieldSelectTriggerExposes,
  FieldSelectTriggerAsHookContract,
  FieldSwitchProps,
  FieldSwitchExposes,
  FieldSwitchAsHookContract,
} from '@proto.ui/prototypes-base/field';

export { default as fieldTextarea, default as liquidGlassFieldTextarea } from './textarea.proto';
export type {
  LiquidGlassFieldTextareaProps,
  LiquidGlassFieldTextareaExposes,
} from './textarea.proto';
import fieldSelectTriggerProto from './select-trigger.proto';
export const fieldSelectTrigger = fieldSelectTriggerProto as Prototype<
  FieldSelectTriggerProps,
  FieldSelectTriggerExposes
>;
export { fieldSelectTrigger as liquidGlassFieldSelectTrigger };
export type {
  LiquidGlassFieldSelectTriggerProps,
  LiquidGlassFieldSelectTriggerExposes,
  LiquidGlassFieldSelectTriggerAsHookContract,
} from './select-trigger.proto';
export { default as fieldSwitch, default as liquidGlassFieldSwitch } from './switch.proto';
export type { LiquidGlassFieldSwitchProps, LiquidGlassFieldSwitchExposes } from './switch.proto';
