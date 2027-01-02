import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldRoot } from '@proto.ui/prototypes-base/field/root/proto';
import type { FieldRootProps } from '@proto.ui/prototypes-base/field';

export type DuostrapFieldOrientation = 'vertical' | 'horizontal';
export type DuostrapFieldRootProps = FieldRootProps & {
  orientation?: DuostrapFieldOrientation;
};

export default definePrototype({
  name: 'duostrap-field-root',
  setup(def) {
    const { invalid, disabled } = asFieldRoot();
    const { orientation } = def.props.define({
      orientation: {
        type: 'enum',
        options: ['vertical', 'horizontal'],
        default: 'vertical',
        empty: 'fallback',
      },
    });
    def.rule({
      when: () => true,
      style: tw('min-w-0 mb-[10px] text-foreground text-[14px] leading-[20px]'),
    });
    def.rule({ when: (read) => read.get(orientation) === 'vertical', style: tw('block') });
    def.rule({
      when: (read) => read.get(orientation) === 'horizontal',
      style: tw('flex flex-row items-center justify-between gap-3'),
    });
    def.rule({ when: (read) => read.get(invalid), style: tw('text-destructive') });
    def.rule({ when: (read) => read.get(disabled), style: tw('opacity-65') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
