import {
  asAccessible,
  defineAsHook,
  definePrototype,
  type AsHook,
  type TemplateNode,
} from '@proto.ui/core/authoring';
import { setupSliderValuesPart } from './values-part';
import type { SliderValuesValueHookResult } from './values-types';

export const asSliderValuesValue: AsHook<SliderValuesValueHookResult> =
  defineAsHook<SliderValuesValueHookResult>({
    name: 'as-slider-values-value',
    setup(def) {
      const part = setupSliderValuesPart(def, 'value');
      asAccessible().tree({ hidden: true });
      return { ...part.facts, valueText: part.valueText };
    },
    projectHandle(captured, setupResult) {
      const shown = captured.getState?.('valueText') as
        | {
            get(): string;
            watch?(cb: (run: { update?: () => void }, ev: { type: string }) => void): () => void;
          }
        | undefined;
      if (typeof shown?.watch === 'function') {
        shown.watch((run, ev) => {
          if (ev.type === 'next') run.update?.();
        });
      }
      return {
        ...setupResult,
        render: () => (typeof shown?.get === 'function' ? shown.get() : ''),
      } as SliderValuesValueHookResult;
    },
  });

const sliderValuesValue = definePrototype({
  name: 'base-slider-values-value',
  setup() {
    const part = asSliderValuesValue();
    return (r) => r.el('div', {}, [r.get(part.valueText)]);
  },
});

export default sliderValuesValue;
