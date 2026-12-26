import type { Prototype } from '@proto.ui/core';
import type { FormActionExposes } from '@proto.ui/prototypes-base/form';
import formResetProto from './reset.proto';
import formSubmitProto from './submit.proto';
import type { DuostrapFormActionProps } from './action-visual';

export { default as formRoot } from './root.proto';
export { default as formField } from './field.proto';
export const formSubmit: Prototype<DuostrapFormActionProps, FormActionExposes> =
  formSubmitProto as Prototype<DuostrapFormActionProps, FormActionExposes>;
export type * from '@proto.ui/prototypes-base/form';
export const formReset: Prototype<DuostrapFormActionProps, FormActionExposes> =
  formResetProto as Prototype<DuostrapFormActionProps, FormActionExposes>;
export type { DuostrapFormActionProps, DuostrapFormActionVariant } from './action-visual';
