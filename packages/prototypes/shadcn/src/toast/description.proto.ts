import { definePrototype } from '@proto.ui/core/authoring';
import { asToastDescription } from '@proto.ui/prototypes-base/toast/description/proto';
import { setupShadcnProfilePaint04 } from '../style-scope/authoring';
import { TOAST_DESCRIPTION_RECIPES } from './visual-authoring';

const toastDescription = definePrototype({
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
  name: 'shadcn-toast-description',
  setup(def) {
    asToastDescription();
    setupShadcnProfilePaint04(def, TOAST_DESCRIPTION_RECIPES, 'new-york-v4');
    return (r) => r.slot();
  },
});

export default toastDescription;
