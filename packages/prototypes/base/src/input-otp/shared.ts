import type { ContextKey } from '@proto.ui/types';
import { INPUT_OTP_AUTHORING_CONTEXT, type InputOtpContext } from './authoring-context';
import { INPUT_OTP_FAMILY, type InputOtpFamily } from './authoring';

export { INPUT_OTP_FAMILY, type InputOtpFamily };
export type { InputOtpContext } from './authoring-context';
export const INPUT_OTP_CONTEXT =
  INPUT_OTP_AUTHORING_CONTEXT as unknown as ContextKey<InputOtpContext>;
