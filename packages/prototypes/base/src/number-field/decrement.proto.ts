import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { setupNumberFieldStep, type NumberFieldStepHookResult } from './authoring';
export type { NumberFieldStepHookResult } from './authoring';

export const asNumberFieldDecrement: AsHook<NumberFieldStepHookResult> =
  defineAsHook<NumberFieldStepHookResult>({
    name: 'as-number-field-decrement',
    setup(def) {
      return setupNumberFieldStep(def, 'decrement');
    },
    projectHandle(_captured, result) {
      return { ...result, render: (renderer: { slot(): unknown }) => renderer.slot() };
    },
  });

const numberFieldDecrement = definePrototype({
  name: 'base-number-field-decrement',
  setup() {
    asNumberFieldDecrement();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export default numberFieldDecrement;
