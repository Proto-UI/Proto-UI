import { createContextKey } from '@proto.ui/core/authoring';

export type InputOtpSelectionDirection = 'forward' | 'backward' | 'none';

export type InputOtpContextData = {
  value: string;
  /** The value that a reset gives back. */
  initialValue: string;
  /** Counts the resets, so that the editor forgets what it still wanted to report. */
  resets: number;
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
  hasSelection: boolean;
  selectionStart: number;
  selectionEnd: number;
  selectionDirection: InputOtpSelectionDirection;
};

export type InputOtpContext = InputOtpContextData;

export const INPUT_OTP_AUTHORING_CONTEXT = createContextKey<InputOtpContextData>('base-input-otp');
