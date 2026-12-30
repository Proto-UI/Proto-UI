import { createContextKey } from '@proto.ui/core/authoring';
import type { TextControlSelection } from '@proto.ui/core';

export type InputOtpContext = {
  value: string;
  length: number;
  disabled: boolean;
  controlDisabled: boolean;
  controlReadOnly: boolean;
  readOnly: boolean;
  complete: boolean;
  pattern: 'numeric' | 'alphanumeric';
  name: string;
  label: string;
  focused: boolean;
  selection: TextControlSelection | null;
};

export const INPUT_OTP_AUTHORING_CONTEXT = createContextKey<InputOtpContext>('base-input-otp');
