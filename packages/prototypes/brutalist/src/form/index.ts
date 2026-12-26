import type { Prototype } from '@proto.ui/core';
import type { FormActionExposes, FormActionProps } from '@proto.ui/prototypes-base/form';
import formResetProto from './reset.proto';
import formSubmitProto from './submit.proto';

export { default as formRoot } from './root.proto';
export { default as formField } from './field.proto';
export const formSubmit: Prototype<FormActionProps, FormActionExposes> =
  formSubmitProto as Prototype<FormActionProps, FormActionExposes>;
export type * from '@proto.ui/prototypes-base/form';
export const formReset: Prototype<FormActionProps, FormActionExposes> = formResetProto as Prototype<
  FormActionProps,
  FormActionExposes
>;
