import type { Prototype } from '@proto.ui/core';
import type {
  FieldDescriptionExposes,
  FieldDescriptionProps,
} from '@proto.ui/prototypes-base/field';
import fieldDescriptionProto from './description.proto';

export { default as fieldRoot, default as liquidGlassFieldRoot } from './root.proto';
export { default as fieldLabel, default as liquidGlassFieldLabel } from './label.proto';
export { default as fieldControl, default as liquidGlassFieldControl } from './control.proto';
export const fieldDescription: Prototype<FieldDescriptionProps, FieldDescriptionExposes> =
  fieldDescriptionProto as Prototype<FieldDescriptionProps, FieldDescriptionExposes>;
export { fieldDescription as liquidGlassFieldDescription };
export { default as fieldError, default as liquidGlassFieldError } from './error.proto';
export { default as fieldValidity, default as liquidGlassFieldValidity } from './validity.proto';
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
export {
  default as fieldSelectTrigger,
  default as liquidGlassFieldSelectTrigger,
} from './select-trigger.proto';
export type {
  LiquidGlassFieldSelectTriggerProps,
  LiquidGlassFieldSelectTriggerExposes,
  LiquidGlassFieldSelectTriggerAsHookContract,
} from './select-trigger.proto';
export { default as fieldSwitch, default as liquidGlassFieldSwitch } from './switch.proto';
export type { LiquidGlassFieldSwitchProps, LiquidGlassFieldSwitchExposes } from './switch.proto';
