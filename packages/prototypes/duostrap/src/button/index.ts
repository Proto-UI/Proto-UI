import type { Prototype } from '@proto.ui/core';
import type { ButtonExposes } from '@proto.ui/prototypes-base/button';
import buttonProto, { type ButtonProjectionProps } from './button.proto';

const duostrapButton: Prototype<ButtonProjectionProps, ButtonExposes> = buttonProto as Prototype<
  ButtonProjectionProps,
  ButtonExposes
>;

export { duostrapButton };
export default duostrapButton;
export type { ButtonProjectionProps };
