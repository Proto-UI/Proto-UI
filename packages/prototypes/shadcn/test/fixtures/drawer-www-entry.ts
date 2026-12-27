import {
  drawerTriggerButton,
  drawerCloseButton,
} from '../../../../../apps/www/src/content/docs/drawer-command-buttons.shared';
/** Diagnostic fixture: the public demo tree and renderer, without panel size overrides. */
import * as drawer from '@proto.ui/prototypes-shadcn/drawer';
import { shadcnButton } from '@proto.ui/prototypes-shadcn/button';
import { styleScope } from '@proto.ui/prototypes-shadcn/style-scope';
import minusIcon from '../../../lucide/src/icons/minus';
import plusIcon from '../../../lucide/src/icons/plus';
import { registerPrototype } from '../../../../../apps/www/src/components/PrototypePreviewer/registry';
import { renderDemo } from '../../../../../apps/www/src/components/PrototypePreviewer/demo-renderer';
import type { DemoSpec } from '../../../../../apps/www/src/components/PrototypePreviewer/demo-types';
export async function createPublicDrawerEntryFixture(
  fixedControl: boolean,
  demo: DemoSpec,
  includeStyleScope = true
) {
  // The ordinary public demo explicitly owns this dependency. False is only the
  // fresh-page missing-dependency countercontrol; the real renderer still rejects it.
  if (includeStyleScope) registerPrototype('shadcn-style-scope', styleScope);
  // Demo commands compose Button and Drawer on one carrier; ordinary Buttons
  // remain registered for the goal controls and Submit action.
  registerPrototype('shadcn-button', shadcnButton as any);
  registerPrototype(drawerTriggerButton.name, drawerTriggerButton);
  registerPrototype(drawerCloseButton.name, drawerCloseButton);
  registerPrototype(minusIcon.name, minusIcon as any);
  registerPrototype(plusIcon.name, plusIcon as any);
  for (const value of Object.values(drawer)) {
    if (value && typeof value === 'object' && 'name' in value)
      registerPrototype(value.name as string, value as any);
  }
  const host = document.createElement('div');
  document.body.append(host);
  const rendered = await renderDemo({ host, runtime: 'wc', demo });
  const content = host.querySelector('wc-shadcn-drawer-content') as HTMLElement;
  if (fixedControl) {
    content.style.height = '200px';
    content.style.width = '320px';
  }
  return {
    open() {
      // The explicit command Button owns activation; the ref anchor is neutral.
      const actions = host.querySelectorAll<HTMLElement>(
        '[data-demo-ref="trigger"] [data-demo-ref="trigger-action"]'
      );
      if (actions.length !== 1)
        throw new Error('Public Drawer requires one physical trigger action');
      actions[0]!.click();
    },
    async dispose() {
      await rendered.destroy();
      host.remove();
    },
  };
}
