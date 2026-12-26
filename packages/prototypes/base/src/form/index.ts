import type { AsHookCaller, Prototype } from '@proto.ui/core';
import formResetProto, { asFormReset as asFormResetProto } from './reset.proto';
import formSubmitProto, { asFormSubmit as asFormSubmitProto } from './submit.proto';
import type { FormActionAsHookContract, FormActionExposes, FormActionProps } from './types';
export * from './types';
export * from './shared';
export { default as formRoot, asFormRoot } from './root.proto';
export { default as formField, asFormField } from './field.proto';
export const asFormSubmit: AsHookCaller<
  FormActionProps,
  FormActionExposes,
  FormActionAsHookContract
> = asFormSubmitProto as unknown as AsHookCaller<
  FormActionProps,
  FormActionExposes,
  FormActionAsHookContract
>;
export const formSubmit: Prototype<FormActionProps, FormActionExposes> =
  formSubmitProto as Prototype<FormActionProps, FormActionExposes>;
export const asFormReset: AsHookCaller<
  FormActionProps,
  FormActionExposes,
  FormActionAsHookContract
> = asFormResetProto as unknown as AsHookCaller<
  FormActionProps,
  FormActionExposes,
  FormActionAsHookContract
>;
export const formReset: Prototype<FormActionProps, FormActionExposes> = formResetProto as Prototype<
  FormActionProps,
  FormActionExposes
>;
