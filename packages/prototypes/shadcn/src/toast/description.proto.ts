import { definePrototype } from '@proto.ui/core/authoring';
import { asToastDescription } from '@proto.ui/prototypes-base/toast/description/proto';
import { setupShadcnProfilePaint04 } from '../style-scope/authoring';
import { TOAST_DESCRIPTION_RECIPES } from './visual-authoring';

const toastDescription = definePrototype({
  name: 'shadcn-toast-description',
  setup(def) {
    asToastDescription();
    setupShadcnProfilePaint04(def, TOAST_DESCRIPTION_RECIPES, 'new-york-v4');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toastDescription;
