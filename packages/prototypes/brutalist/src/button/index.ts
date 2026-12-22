import type { Prototype } from '@proto.ui/core';
import buttonProto from './button.proto';
import type {
  BrutalistButtonColor,
  BrutalistButtonExposes,
  BrutalistButtonProps,
  BrutalistButtonSize,
  BrutalistButtonVariant,
} from './types';

const brutalistButton: Prototype<BrutalistButtonProps, BrutalistButtonExposes> =
  buttonProto as Prototype<BrutalistButtonProps, BrutalistButtonExposes>;

export { brutalistButton };
export default brutalistButton;
export type {
  BrutalistButtonColor,
  BrutalistButtonExposes,
  BrutalistButtonProps,
  BrutalistButtonSize,
  BrutalistButtonVariant,
};
