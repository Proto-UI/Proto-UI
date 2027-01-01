import type {
  FormRootProps,
  FormFieldProps,
  FormActionProps,
} from '@proto.ui/prototypes-base/form';
import type { ShadcnStyleProps } from '../style-scope/context';
import type { ShadcnFormActionSize, ShadcnFormActionVariant } from './action-visual';
export type { ShadcnFormActionSize, ShadcnFormActionVariant } from './action-visual';

export type ShadcnFormRootProps = FormRootProps & ShadcnStyleProps;
export type ShadcnFormFieldProps = FormFieldProps & ShadcnStyleProps;
export type ShadcnFormActionProps = FormActionProps &
  ShadcnStyleProps & {
    variant?: ShadcnFormActionVariant;
    size?: ShadcnFormActionSize;
  };
