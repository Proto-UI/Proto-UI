import {
  defineAsHook,
  definePrototype,
  type AsHook,
  type Renderer,
} from '@proto.ui/core/authoring';
import { setupTextareaRoot, type TextareaRootSetupOptions } from './textarea-setup';
import type {
  TextareaRootProps,
  TextareaRootExposes,
  TextareaRootAsHookContract,
} from '../textarea/types';
import type { ExposeState } from '@proto.ui/core';
import type { FieldControlBindingHandles } from './types';

/** Semantic Field composition, not a design-family variant or a second editor. */
// Shared schema; Field composition rejects nonempty external relationship IDs.
export type FieldTextareaProps = TextareaRootProps;
export type FieldTextareaExposes = TextareaRootExposes & {
  invalid: ExposeState<boolean>;
  pending: ExposeState<boolean>;
};
export type FieldTextareaAsHookContract = TextareaRootAsHookContract & {
  asHooks: { 'as-optional-field-control': FieldControlBindingHandles };
};

type TextareaHookResult = ReturnType<typeof setupTextareaRoot>;

export const asFieldTextarea: AsHook<TextareaHookResult> = defineAsHook<TextareaHookResult>({
  name: 'as-field-textarea',
  setup: (def) => setupTextareaRoot(def, { fieldBinding: true }),
  projectHandle(captured) {
    return {
      stateHandles: captured.stateHandles,
      getState: captured.getState,
      getMethod: captured.getMethod,
      getAsHookHandle: captured.getAsHookHandle,
      render: (renderer: Renderer) => renderer.nativeControl(),
    } as unknown as TextareaHookResult;
  },
});

export default definePrototype({
  name: 'base-field-textarea',
  setup(def) {
    const options: TextareaRootSetupOptions = { fieldBinding: true };
    return setupTextareaRoot(def, options).render;
  },
});
