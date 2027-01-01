import {
  defineAsHook,
  definePrototype,
  type ActionContext,
  type AsHook,
  type AxisSample,
} from '@proto.ui/core/authoring';
import { SLIDER_VALUES_FAMILY } from './values-authoring';
import { projectSliderValuesPart, setupSliderValuesPart } from './values-part';
import type { SliderValuesPartHookResult } from './values-types';

export const asSliderValuesTrack: AsHook<SliderValuesPartHookResult> =
  defineAsHook<SliderValuesPartHookResult>({
    name: 'as-slider-values-track',
    setup(def) {
      const part = setupSliderValuesPart(def, 'track');
      const { context, facts } = part;
      const tell = (run: ActionContext, sample: AxisSample) => {
        const roots = run.anatomy.order.partsOf(SLIDER_VALUES_FAMILY, 'root');
        if (roots.length !== 1) return;
        const upright = run.get(facts.orientation) === 'vertical';
        const position = upright ? sample.ratioY : sample.ratioX;
        const travel = upright ? sample.totalY : sample.totalX;
        if (sample.phase === 'start') roots.at(0).call('__press', position, sample.originIndex);
        else if (sample.phase === 'move') roots.at(0).call('__drag', position, travel);
        else if (sample.phase === 'end') roots.at(0).call('__release', position, travel);
        else roots.at(0).call('__abandon');
      };
      // One contact for the whole Track. It knows which Thumb it began on.
      def.view.axis({
        mode: facts.orientation,
        direction: facts.direction,
        reverse: def.derive<boolean>(
          'upward',
          (read) => read.get(facts.orientation) === 'vertical'
        ),
        disabled: def.derive<boolean>(
          'idle',
          (read) => read.get(facts.disabled) || !read.get(context).editable
        ),
        readOnly: facts.readOnly,
        // An interaction that the Root ended must not go on with the pointer that is still down.
        epoch: def.derive<number>('session', (read) => read.get(context).session),
        family: SLIDER_VALUES_FAMILY,
        inputRole: 'track',
        geometryRole: 'track',
        originRole: 'thumb',
        onSample: def.action<[AxisSample], void>('onAxis', tell),
      });
      return facts;
    },
    projectHandle: (captured) => projectSliderValuesPart(captured),
  });

const sliderValuesTrack = definePrototype({
  name: 'base-slider-values-track',
  setup() {
    asSliderValuesTrack();
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default sliderValuesTrack;
