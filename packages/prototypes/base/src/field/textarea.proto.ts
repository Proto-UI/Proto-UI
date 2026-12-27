import { defineAsHook, definePrototype } from '@proto.ui/core';
import { setupTextareaRoot, textareaRootModules } from './textarea-setup';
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
export const asFieldTextarea = defineAsHook<
  FieldTextareaProps,
  FieldTextareaExposes,
  FieldTextareaAsHookContract
>({
  name: 'as-field-textarea',
  modules: textareaRootModules,
  setup: (def) => setupTextareaRoot(def, { fieldBinding: true }),
});
export default definePrototype<FieldTextareaProps, FieldTextareaExposes>({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'textarea' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-block',
        vue3: 'inline-block',
        vue2: 'inline-block',
        'web-components': 'inline-block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-field-textarea',
  modules: asFieldTextarea.modules,
  setup: (def) => setupTextareaRoot(def, { fieldBinding: true }),
});
