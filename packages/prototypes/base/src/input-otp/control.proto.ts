import type { InputOtpControlExposes } from './types';
import type { ObservedStateHandle, State } from '@proto.ui/core';
import { defineAsHook, definePrototype } from '@proto.ui/core';
import { declareTextControl } from '@proto.ui/module-text-control';
import type { InputOtpInputProps } from './types';
import { setupInputOtpInput } from './input.proto';
export const asInputOtpControl = defineAsHook<
  InputOtpInputProps,
  InputOtpControlExposes,
  {
    state: {
      disabled: State<boolean>;
      focusVisible: ObservedStateHandle<boolean, InputOtpInputProps>;
    };
    asHooks: { 'as-field-control': import('../field').FieldControlBindingHandles };
  }
>({
  name: 'as-input-otp-control',
  modules: [declareTextControl({ content: 'plain-text', lineMode: 'single', engine: 'host' })],
  setup: (def) => setupInputOtpInput(def, true),
});
export default definePrototype<InputOtpInputProps, InputOtpControlExposes>({
  rootSurface: {
    resolution: { kind: 'declared', tag: 'input' },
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
  name: 'base-input-otp-control',
  modules: asInputOtpControl.modules,
  setup: (def) => setupInputOtpInput(def, true),
});
