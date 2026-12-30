import { type Prototype, useBaseVisual } from './base-projection';
import { tw } from '@proto.ui/core';
import { definePrototype, tw as authoringTw } from '@proto.ui/core/authoring';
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
      style: authoringTw('flex w-full min-w-0 font-sans font-medium text-foreground'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical',
      style: authoringTw('flex-col gap-2'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: authoringTw('flex-row items-center justify-between gap-3'),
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
