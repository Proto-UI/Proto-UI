import type { AsHookCaller, Prototype } from '@proto.ui/core';
import rootProto, {
  asInputRoot as asInputRootProto,
  asInputEditor as asInputEditorProto,
  type InputRootHookResult,
} from './root.proto';
import type {
  InputRootAsHookContract,
  InputRootExposes,
  InputRootProps,
  InputRootStateHandles,
  InputChangeDetail,
  InputCompositionDetail,
  InputValueChangeDetail,
} from './types';
export const asInputRoot: AsHookCaller<InputRootProps, InputRootExposes, InputRootAsHookContract> =
  asInputRootProto as unknown as AsHookCaller<
    InputRootProps,
    InputRootExposes,
    InputRootAsHookContract
  >;
export const asInputEditor: AsHookCaller<
  InputRootProps,
  InputRootExposes,
  InputRootAsHookContract
> = asInputEditorProto as unknown as AsHookCaller<
  InputRootProps,
  InputRootExposes,
  InputRootAsHookContract
>;
export const inputRoot: Prototype<InputRootProps, InputRootExposes> = rootProto as Prototype<
  InputRootProps,
  InputRootExposes
>;
export default inputRoot;
export type {
  InputRootProps,
  InputRootExposes,
  InputRootStateHandles,
  InputRootAsHookContract,
  InputChangeDetail,
  InputCompositionDetail,
  InputValueChangeDetail,
  InputRootHookResult,
};
