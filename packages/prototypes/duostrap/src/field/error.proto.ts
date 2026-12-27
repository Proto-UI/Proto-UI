import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldError } from '@proto.ui/prototypes-base/field/error/proto';

const fieldError = definePrototype({
  rootSurface: {
    resolution: { kind: 'materialized' },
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
  name: 'duostrap-field-error',
  setup(def) {
    const { message } = asFieldError();
    def.rule({
      when: () => true,
      style: tw('block mb-[10px] text-[14px] leading-[20px] text-destructive break-words'),
    });
    return (r) => r.el('div', {}, [r.get(message)]);
  },
});
export default fieldError;
