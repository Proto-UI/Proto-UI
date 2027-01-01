import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asSliderValuesIndicator } from '@proto.ui/prototypes-base/slider/values-indicator/proto';

export default definePrototype({
  name: 'brutalist-slider-values-indicator',
  setup(def) {
    const { orientation, direction } = asSliderValuesIndicator();
    def.rule({
      when: () => true,
      style: tw('pointer-events-none absolute rounded-sm bg-primary'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal' && read.get(direction) === 'ltr',
      style: tw(
        'top-0 h-full w-[calc(var(--pui-extent)*1%)] left-[calc(var(--pui-start-percentage)*1%)]'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal' && read.get(direction) === 'rtl',
      style: tw(
        'left-auto right-[calc(var(--pui-start-percentage)*1%)] top-0 h-full w-[calc(var(--pui-extent)*1%)]'
      ),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw(
        'left-0 top-auto bottom-[calc(var(--pui-start-percentage)*1%)] h-[calc(var(--pui-extent)*1%)] w-full'
      ),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
