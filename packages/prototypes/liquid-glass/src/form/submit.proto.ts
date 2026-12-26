import { definePrototype } from '@proto.ui/core/authoring';
import { asFormSubmit } from '@proto.ui/prototypes-base/form/submit/proto';
import { FORM_ACTION_VARIANTS, setupContentActionVisual04 } from '../content-action';

const formSubmit = definePrototype({
  name: 'liquid-glass-form-submit',
  setup(def) {
    const inherited = asFormSubmit();
    setupContentActionVisual04(def, inherited, FORM_ACTION_VARIANTS, 'prominent');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default formSubmit;
