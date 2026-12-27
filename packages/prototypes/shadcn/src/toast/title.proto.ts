import { definePrototype } from '@proto.ui/core/authoring';
import { asToastTitle } from '@proto.ui/prototypes-base/toast/title/proto';
import { setupShadcnProfilePaint04 } from '../style-scope/authoring';
import { TOAST_TITLE_RECIPES } from './visual-authoring';

const toastTitle = definePrototype({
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
  name: 'shadcn-toast-title',
  setup(def) {
    asToastTitle();
    setupShadcnProfilePaint04(def, TOAST_TITLE_RECIPES, 'new-york-v4');
    return (r) => r.slot();
  },
});

export default toastTitle;
