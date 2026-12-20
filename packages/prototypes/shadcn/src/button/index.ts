import type { Prototype } from '@proto.ui/core';
import buttonProto from './button.proto';
import type {
  ShadcnActionStyleProfile,
  ShadcnButtonExposes,
  ShadcnButtonProps,
  ShadcnButtonSize,
  ShadcnButtonStyleProfile,
  ShadcnButtonVariant,
} from './types';

const shadcnButton: Prototype<ShadcnButtonProps, ShadcnButtonExposes> = buttonProto as Prototype<
  ShadcnButtonProps,
  ShadcnButtonExposes
>;

export { shadcnButton };
export default shadcnButton;
export type {
  ShadcnButtonExposes,
  ShadcnButtonProps,
  ShadcnButtonSize,
  ShadcnButtonVariant,
  ShadcnButtonStyleProfile,
  ShadcnActionStyleProfile,
};
