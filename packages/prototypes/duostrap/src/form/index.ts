import type { Prototype } from '@proto.ui/core';
import formRootProto from './root.proto';
import formFieldProto from './field.proto';
import type {
  FormActionExposes,
  FormFieldExposes,
  FormFieldProps,
  FormRootExposes,
  FormRootProps,
} from '@proto.ui/prototypes-base/form';
import formResetProto from './reset.proto';
import formSubmitProto from './submit.proto';
import type { DuostrapFormActionProps } from './action-visual';

export const formRoot = formRootProto as Prototype<FormRootProps, FormRootExposes>;
export const formField = formFieldProto as Prototype<FormFieldProps, FormFieldExposes>;
export const formSubmit: Prototype<DuostrapFormActionProps, FormActionExposes> =
  formSubmitProto as Prototype<DuostrapFormActionProps, FormActionExposes>;
export type * from '@proto.ui/prototypes-base/form';
export const formReset: Prototype<DuostrapFormActionProps, FormActionExposes> =
  formResetProto as Prototype<DuostrapFormActionProps, FormActionExposes>;
export type { DuostrapFormActionProps, DuostrapFormActionVariant } from './action-visual';
