import { definePrototype } from '@proto.ui/core/authoring';
import { asButton } from '@proto.ui/prototypes-base/button/proto';
import {
  setupDrawerTriggerCommand,
  setupDrawerCloseCommand,
} from '../../../../../packages/prototypes/base/src/drawer/command';
import { setupShadcnButtonPaint } from '../../../../../packages/prototypes/shadcn/src/button/paint04';

/** Demo composition, not a replacement for the public standalone Drawer Trigger.
 * One Button owns activation, click, focus and disabled; Drawer contributes only
 * its request and accessibility relationships on that same explicit carrier.
 */
export const drawerTriggerButton = definePrototype({
  name: 'demo-shadcn-drawer-trigger-button',
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  setup(def) {
    const button = asButton();
    setupDrawerTriggerCommand(def, button);
    setupShadcnButtonPaint(def, button);
    return (r) => r.slot();
  },
});

/** Close retains Button's click expose but can only request closed state. */
export const drawerCloseButton = definePrototype({
  name: 'demo-shadcn-drawer-close-button',
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  setup(def) {
    const button = asButton();
    setupDrawerCloseCommand(def, button);
    setupShadcnButtonPaint(def, button);
    return (r) => r.slot();
  },
});
