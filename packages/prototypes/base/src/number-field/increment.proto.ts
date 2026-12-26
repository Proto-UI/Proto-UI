import { defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { setupNumberFieldStep, type NumberFieldStepHookResult } from './authoring';
export type { NumberFieldStepHookResult } from './authoring';

export const asNumberFieldIncrement: AsHook<NumberFieldStepHookResult> =
  defineAsHook<NumberFieldStepHookResult>({
    name: 'as-number-field-increment',
    setup(def) {
      return setupNumberFieldStep(def, 'increment');
    },
    projectHandle(_captured, result) {
      return { ...result, render: (renderer: { slot(): unknown }) => renderer.slot() };
    },
  });

const numberFieldIncrement = definePrototype({
  name: 'base-number-field-increment',
  setup() {
    asNumberFieldIncrement();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export default numberFieldIncrement;
