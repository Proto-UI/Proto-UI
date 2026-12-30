import type { AsHookCaller, Prototype } from '@proto.ui/core';
import formResetProto, { asFormReset as asFormResetProto } from './reset.proto';
import formSubmitProto, { asFormSubmit as asFormSubmitProto } from './submit.proto';
import type {
  FormActionAsHookContract,
  FormActionExposes,
  FormActionProps,
  FormRootProps,
  FormRootExposes,
  FormRootAsHookContract,
  FormFieldProps,
  FormFieldExposes,
  FormFieldAsHookContract,
} from './types';
import formRootProto, { asFormRoot as asFormRootProto } from './root.proto';
import formFieldProto, { asFormField as asFormFieldProto } from './field.proto';
export * from './types';
export * from './shared';
export const asFormRoot: AsHookCaller<FormRootProps, FormRootExposes, FormRootAsHookContract> =
  asFormRootProto as unknown as AsHookCaller<
    FormRootProps,
    FormRootExposes,
    FormRootAsHookContract
  >;
export const formRoot: Prototype<FormRootProps, FormRootExposes> =
  formRootProto as unknown as Prototype<FormRootProps, FormRootExposes>;
export const asFormField: AsHookCaller<FormFieldProps, FormFieldExposes, FormFieldAsHookContract> =
  asFormFieldProto as unknown as AsHookCaller<
    FormFieldProps,
    FormFieldExposes,
    FormFieldAsHookContract
  >;
export const formField: Prototype<FormFieldProps, FormFieldExposes> =
  formFieldProto as unknown as Prototype<FormFieldProps, FormFieldExposes>;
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
