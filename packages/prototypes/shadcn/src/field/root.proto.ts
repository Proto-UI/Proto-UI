import { definePrototype, tw, type Prototype } from '@proto.ui/core/authoring';
import type { FieldRootExposes } from '@proto.ui/prototypes-base/field';
import { asFieldRoot } from '@proto.ui/prototypes-base/field/root/proto';
import type { ShadcnFieldRootProps } from './types';
import { setupFieldRootVisual } from './visual';

export default definePrototype({
  name: 'shadcn-field-root',
  setup(def) {
    const { invalid, disabled } = asFieldRoot();
    const props = def.props.define({
      orientation: {
        type: 'enum',
        options: ['vertical', 'horizontal'],
        default: 'vertical',
        empty: 'fallback',
      },
    });
    setupFieldRootVisual(def, invalid);
    def.rule({ when: (read) => read.get(disabled), style: tw('opacity-50') });
    def.rule({
      when: (read) => read.get(props.orientation) === 'vertical',
      style: tw('flex-col'),
    });
    def.rule({
      when: (read) => read.get(props.orientation) === 'horizontal',
      style: tw('flex-row items-center justify-between'),
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as Prototype<ShadcnFieldRootProps, FieldRootExposes>;
