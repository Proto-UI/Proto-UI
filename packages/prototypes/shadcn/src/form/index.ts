import type { Prototype } from '@proto.ui/core';
import type { FormActionExposes } from '@proto.ui/prototypes-base/form';
import formResetProto from './reset.proto';
import formSubmitProto from './submit.proto';
import type { ShadcnFormActionProps } from './types';

export { default as formRoot } from './root.proto';
export { default as formField } from './field.proto';
export const formSubmit: Prototype<ShadcnFormActionProps, FormActionExposes> =
  formSubmitProto as Prototype<ShadcnFormActionProps, FormActionExposes>;
export type * from '@proto.ui/prototypes-base/form';
export const formReset: Prototype<ShadcnFormActionProps, FormActionExposes> =
  formResetProto as Prototype<ShadcnFormActionProps, FormActionExposes>;
export type {
  ShadcnFormRootProps,
  ShadcnFormFieldProps,
  ShadcnFormActionProps,
  ShadcnFormActionVariant,
  ShadcnFormActionSize,
} from './types';
