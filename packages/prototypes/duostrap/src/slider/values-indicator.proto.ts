import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValuesIndicator } from '@proto.ui/prototypes-base/slider/values-indicator/proto';

export default definePrototype({
  name: 'duostrap-slider-values-indicator',
  setup(def) {
    const { orientation, direction } = asSliderValuesIndicator();
    def.rule({
      when: () => true,
      style: tw(
        'pointer-events-none absolute left-[calc(var(--pui-start-percentage)*1%)] top-0 h-full w-[calc(var(--pui-extent)*1%)] rounded-[4px] bg-[linear-gradient(#149bdf,#0480be)] shadow-[inset_0_-1px_0_rgb(0_0_0/15%)]'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw(
        'left-0 top-auto bottom-[calc(var(--pui-start-percentage)*1%)] h-[calc(var(--pui-extent)*1%)] w-full'
      ),
    });
    def.rule({
      when: (read) => read.get(direction) === 'rtl' && read.get(orientation) === 'horizontal',
      style: tw('left-auto right-[calc(var(--pui-start-percentage)*1%)]'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
