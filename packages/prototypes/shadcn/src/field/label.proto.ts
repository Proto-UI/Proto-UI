import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldLabel } from '@proto.ui/prototypes-base/field/label/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
const fieldLabel = definePrototype({
  name: 'shadcn-field-label',
  setup(def) {
    const { disabled } = asFieldLabel();
    const style = setupShadcnStyleSelection04(def, 'nova');
    def.rule({
      when: () => true,
      style: tw('break-words flex w-fit items-center gap-2 select-none'),
    });
    def.rule({ when: (read) => read.get(style) === 'lyra', style: tw('text-xs leading-snug') });
    def.rule({
      when: (read) => read.get(style) === 'mira',
      style: tw('text-xs font-medium leading-relaxed'),
    });
    def.rule({
      when: (read) => read.get(style) === 'sera',
      style: tw('text-xs font-semibold uppercase tracking-wide leading-relaxed'),
    });
    def.rule({
      when: (read) =>
        read.get(style) !== 'lyra' && read.get(style) !== 'mira' && read.get(style) !== 'sera',
      style: tw('text-sm font-medium leading-snug'),
    });
    def.rule({ when: (read) => read.get(disabled), style: tw('opacity-50 cursor-not-allowed') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});
export default fieldLabel;
