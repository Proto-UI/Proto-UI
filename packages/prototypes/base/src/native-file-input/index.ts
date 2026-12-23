import type { AsHookCaller, Prototype } from '@proto.ui/core';
import nativeFileInputProto, {
  asNativeFileInput as asNativeFileInputProto,
  type NativeFileInputHookResult,
} from './root.proto';
import type {
  NativeFileInputAsHookContract,
  NativeFileInputExposes,
  NativeFileInputProps,
} from './types';

export const asNativeFileInput: AsHookCaller<
  NativeFileInputProps,
  NativeFileInputExposes,
  NativeFileInputAsHookContract
> = asNativeFileInputProto as unknown as AsHookCaller<
  NativeFileInputProps,
  NativeFileInputExposes,
  NativeFileInputAsHookContract
>;

const nativeFileInput: Prototype<NativeFileInputProps, NativeFileInputExposes> =
  nativeFileInputProto as Prototype<NativeFileInputProps, NativeFileInputExposes>;

export { nativeFileInput };
export default nativeFileInput;
export type {
  NativeFileInputProps,
  NativeFileInputExposes,
  NativeFileInputAsHookContract,
  NativeFileInputHookResult,
};
