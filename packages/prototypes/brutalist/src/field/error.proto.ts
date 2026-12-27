import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldError } from '@proto.ui/prototypes-base/field/error/proto';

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
  name: 'brutalist-field-error',
  setup(def) {
    const { message } = asFieldError();
    def.rule({
      when: () => true,
      style: tw(
        'block font-sans text-sm font-medium leading-normal text-destructive-ink break-words'
      ),
    });
    return (r) => r.get(message);
  },
});
export default fieldError;
