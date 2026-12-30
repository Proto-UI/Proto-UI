import { projectBase, useBaseVisual, type BaseStyleHandle } from './base-projection';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import {
  asFieldRoot,
  type FieldRootProps,
  type FieldRootExposes,
} from '@proto.ui/prototypes-base/field';

export type DuostrapFieldOrientation = 'vertical' | 'horizontal';
export type DuostrapFieldRootProps = FieldRootProps & {
  orientation?: DuostrapFieldOrientation;
};

const prototype = definePrototype({
  name: 'duostrap-field-root',
  setup(def) {
    const inherited = asFieldRoot();
    const { orientation } = def.props.define({
      orientation: {
        type: 'enum',
        default: 'vertical',
        empty: 'fallback',
        options: ['vertical', 'horizontal'],
      },
    });
    def.rule({
      when: () => true,
      style: tw('min-w-0 mb-[10px] text-foreground text-[14px] leading-[20px]'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: tw('block'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('flex flex-row items-center justify-between gap-3'),
    });
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(inherited.stateHandles!.invalid).eq(true),
        intent: (i) =>
          i.feedback.style.use(tw('text-destructive') as unknown as BaseStyleHandle),
      });
      base.rule({
        when: (w) => w.state(inherited.stateHandles!.disabled).eq(true),
        intent: (i) => i.feedback.style.use(tw('opacity-65') as unknown as BaseStyleHandle),
      });
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default projectBase<DuostrapFieldRootProps, FieldRootExposes>(
  prototype,
  asFieldRoot.modules
);
