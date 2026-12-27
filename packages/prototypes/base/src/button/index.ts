import type { Prototype } from '@proto.ui/core';
import buttonProto, { asButton } from './button.proto';
import type { ButtonExposes, ButtonProps } from './types';

const button: Prototype<ButtonProps, ButtonExposes> = buttonProto as Prototype<
  ButtonProps,
  ButtonExposes
>;

export { asButton, button };
export default button;
export { asFocusRetainedVisibility } from './focus-retained-visibility.proto';
export type { FocusRetainedVisibilityProps } from './focus-retained-visibility.proto';
export type { ButtonProps, ButtonExposes, ButtonStateHandles, ButtonAsHookContract } from './types';

export type { ButtonDisabledOwner } from './button.proto';
