import type { Prototype } from '@proto.ui/core';
import type { ButtonExposes } from '@proto.ui/prototypes-base/button';
import buttonProto, {
  type ButtonProjectionProps,
  type LiquidGlassButtonSize,
  type LiquidGlassButtonVariant,
} from './button.proto';

const liquidGlassButton: Prototype<ButtonProjectionProps, ButtonExposes> = buttonProto as Prototype<
  ButtonProjectionProps,
  ButtonExposes
>;

export { liquidGlassButton };
export default liquidGlassButton;
export type { ButtonProjectionProps, LiquidGlassButtonSize, LiquidGlassButtonVariant };
