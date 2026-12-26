import { definePrototype, tw } from '@proto.ui/core/authoring';
import { asFieldError } from '@proto.ui/prototypes-base/field/error/proto';

const fieldError = definePrototype({
  name: 'brutalist-field-error',
  setup(def) {
    const { message } = asFieldError();
    def.rule({
      when: () => true,
      style: tw(
        'block font-sans text-sm font-medium leading-normal text-destructive-ink break-words'
      ),
    });
    return (r) => r.el('div', {}, [r.get(message)]);
  },
});
export default fieldError;
