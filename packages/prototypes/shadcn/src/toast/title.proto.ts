import { definePrototype } from '@proto.ui/core/authoring';
import { asToastTitle } from '@proto.ui/prototypes-base/toast/title/proto';
import { setupShadcnProfilePaint04 } from '../style-scope/authoring';
import { TOAST_TITLE_RECIPES } from './visual-authoring';

const toastTitle = definePrototype({
  name: 'shadcn-toast-title',
  setup(def) {
    asToastTitle();
    setupShadcnProfilePaint04(def, TOAST_TITLE_RECIPES, 'new-york-v4');
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default toastTitle;
