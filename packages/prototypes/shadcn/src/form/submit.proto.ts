import { definePrototype } from '@proto.ui/core/authoring';
import { asFormSubmit } from '@proto.ui/prototypes-base/form/submit/proto';
import { setupFormActionVisual04 } from './action-visual';

const formSubmit = definePrototype({
  name: 'shadcn-form-submit',
  setup(def) {
    const inherited = asFormSubmit();
    setupFormActionVisual04(def, inherited, 'submit');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default formSubmit;
