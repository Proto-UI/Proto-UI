import { useBaseVisual } from './base-projection';
import { FIELD_HORIZONTAL, FIELD_LAYOUT, FIELD_VERTICAL } from './layout';
import { tw } from '@proto.ui/core';
import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import {
  asFieldRoot,
  type FieldRootProps,
  type FieldRootExposes,
} from '@proto.ui/prototypes-base/field';

export type BrutalistFieldOrientation = 'vertical' | 'horizontal';
export type BrutalistFieldRootProps = FieldRootProps & {
  orientation?: BrutalistFieldOrientation;
};

const prototype = definePrototype({
  name: 'brutalist-field-root',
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
      style: FIELD_LAYOUT,
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: FIELD_VERTICAL,
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: FIELD_HORIZONTAL,
    });
    // Existing Base validity remains the sole owner; Labels inherit this ink.
    useBaseVisual((base) => {
      base.rule({
        when: (w) => w.state(inherited.stateHandles!.invalid).eq(true),
        intent: (i) => i.feedback.style.use(tw('text-destructive-ink')),
      });
      base.rule({
        when: (w) => w.state(inherited.stateHandles!.disabled).eq(true),
        intent: (i) => i.feedback.style.use(tw('opacity-50')),
      });
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default prototype as Prototype<BrutalistFieldRootProps, FieldRootExposes>;
