import type { AsHookCaller, Prototype } from '@proto.ui/core';
import rootProto, {
  asTextareaRoot as asTextareaRootProto,
  type TextareaRootHookResult,
} from './root.proto';
import {
  setupTextareaRoot,
  type TextareaRootSetupOptions,
} from '../field/textarea-legacy.proto';
import type {
  TextareaChangeDetail,
  TextareaCompositionDetail,
  TextareaRootAsHookContract,
  TextareaRootExposes,
  TextareaRootProps,
  TextareaRootStateHandles,
  TextareaValueChangeDetail,
} from './types';

export const asTextareaRoot: AsHookCaller<
  TextareaRootProps,
  TextareaRootExposes,
  TextareaRootAsHookContract
> = asTextareaRootProto as unknown as AsHookCaller<
  TextareaRootProps,
  TextareaRootExposes,
  TextareaRootAsHookContract
>;

export const textareaRoot: Prototype<TextareaRootProps, TextareaRootExposes> =
  rootProto as Prototype<TextareaRootProps, TextareaRootExposes>;

export { setupTextareaRoot };
export default textareaRoot;
export type {
  TextareaChangeDetail,
  TextareaCompositionDetail,
  TextareaRootAsHookContract,
  TextareaRootExposes,
  TextareaRootHookResult,
  TextareaRootProps,
  TextareaRootSetupOptions,
  TextareaRootStateHandles,
  TextareaValueChangeDetail,
};
