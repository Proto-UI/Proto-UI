import { asFieldRoot } from '@proto.ui/prototypes-base/field/root/proto';
import type { Prototype } from '@proto.ui/core/authoring';
import { definePrototype, tw } from '@proto.ui/core/authoring';
import { ROW } from '../content-surface';
import { FIELDSET_ROWS } from '../fieldset/rows-context';
import { type FieldRootProps, type FieldRootExposes } from '@proto.ui/prototypes-base/field';

export type LiquidGlassFieldOrientation = 'vertical' | 'horizontal';
export type LiquidGlassFieldRootProps = FieldRootProps & {
  orientation?: LiquidGlassFieldOrientation;
};

const prototype = definePrototype({
  name: 'liquid-glass-field-root',
  setup(def) {
    const { invalid } = asFieldRoot();
    const { orientation } = def.props.define({
      orientation: {
        type: 'enum',
        default: 'vertical',
        empty: 'fallback',
        options: ['vertical', 'horizontal'],
      },
    });
    const row = def.context.consumeOptional(FIELDSET_ROWS);
    def.rule({
      when: () => true,
      style: tw('flex w-full min-w-0 text-foreground'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'vertical' && read.get(row).kind === 'none',
      style: tw('flex-col gap-2'),
    });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal' && read.get(row).kind === 'none',
      style: tw('flex-row items-center justify-between gap-3'),
    });
    def.rule({ when: (r) => r.get(invalid), style: tw('text-destructive-ink') });
    def.rule({
      when: (read) => read.get(row).kind === 'some',
      style: tw(ROW),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default prototype as Prototype<LiquidGlassFieldRootProps, FieldRootExposes>;
