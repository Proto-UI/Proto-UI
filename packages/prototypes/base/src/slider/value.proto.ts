import { asAccessible, defineAsHook, definePrototype, type AsHook } from '@proto.ui/core/authoring';
import { SLIDER_FAMILY } from './authoring';
import { setupSliderFacts } from './part';
import type { SliderValueHookResult } from './types';

export const asSliderValue: AsHook<SliderValueHookResult> = defineAsHook<SliderValueHookResult>({
  name: 'as-slider-value',
  setup(def) {
    def.anatomy.claim(SLIDER_FAMILY, { role: 'value' });
    asAccessible().tree({ hidden: true });
    return setupSliderFacts(def);
  },
  projectHandle(captured, setupResult) {
    const textState = captured.getState?.('valueText') as
      | {
          get(): string;
          watch?(cb: (run: { update?: () => void }, ev: { type: string }) => void): () => void;
        }
      | undefined;
    if (typeof textState?.watch === 'function') {
      textState.watch((run, ev) => {
        if (ev.type === 'next') run.update?.();
      });
    }
    return {
      ...setupResult,
      render: () => (typeof textState?.get === 'function' ? textState.get() : ''),
    } as SliderValueHookResult;
  },
});

const sliderValue = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-slider-value',
  setup() {
    const part = asSliderValue();
    return (r) => r.get(part.valueText);
  },
});

export default sliderValue;
