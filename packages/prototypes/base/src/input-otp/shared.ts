import { createContextKey, type RunHandle, type TextControlSelection } from '@proto.ui/core';
import { INPUT_OTP_FAMILY, type InputOtpFamily } from './authoring';

export { INPUT_OTP_FAMILY, type InputOtpFamily };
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
export const INPUT_OTP_CONTEXT = createContextKey<InputOtpContext>('base-input-otp');
export function otpMethod(run: RunHandle<any>, key: string, ...args: unknown[]) {
  try {
    const fn = run.anatomy.partsOf(INPUT_OTP_FAMILY, 'root')[0]?.getExpose(key);
    return typeof fn === 'function' ? fn(...args) : false;
  } catch (error) {
    if ((error as { code?: string })?.code === 'ANATOMY_CLAIM_INVALID') return false;
    throw error;
  }
}
export function normalizeOtp(value: unknown, length: number, pattern: string) {
  return typeof value === 'string'
    ? value.replace(pattern === 'numeric' ? /[^0-9]/g : /[^0-9a-z]/gi, '').slice(0, length)
    : '';
}
