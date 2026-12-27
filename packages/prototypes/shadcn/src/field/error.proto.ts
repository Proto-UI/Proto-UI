import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldError } from '@proto.ui/prototypes-base/field/error/proto';
import { setupShadcnStyleSelection04 } from '../style-scope/authoring';
const fieldError = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'shadcn-field-error',
  setup(def) {
    const { message } = asFieldError();
    const style = setupShadcnStyleSelection04(def, 'nova');
    def.rule({
      when: () => true,
      style: tw('break-words block font-normal leading-normal text-destructive'),
    });
    def.rule({ when: (read) => read.get(style) === 'mira', style: tw('text-xs leading-relaxed') });
    def.rule({ when: (read) => read.get(style) === 'lyra', style: tw('text-xs') });
    def.rule({
      when: (read) => read.get(style) !== 'mira' && read.get(style) !== 'lyra',
      style: tw('text-sm'),
    });
    return (r) => r.get(message);
  },
});
export default fieldError;
