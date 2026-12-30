import { definePrototype, type Prototype } from '@proto.ui/core/authoring';
import { asNavigationMenuContent } from '@proto.ui/prototypes-base/navigation-menu';
import type { NavigationMenuContentProps, NavigationMenuContentExposes } from './types';
import { NAVIGATION_CONTENT_PAINT, setupNavigationContentPaint } from './visual';
import { useAuthoringCompat } from '../dialog/authoring-compat';

const navigationMenuContent = definePrototype({
  name: 'shadcn-navigation-menu-content',
  setup(def) {
    const behavior = asNavigationMenuContent();
    useAuthoringCompat((raw) => {
      raw.context.provide(NAVIGATION_CONTENT_PAINT, { content: true });
      setupNavigationContentPaint(raw, behavior.getState!('open')!);
    });
    return (r) => r.el('div', {}, [r.slot()]);
  },
}) as unknown as Prototype<NavigationMenuContentProps, NavigationMenuContentExposes>;
navigationMenuContent.modules = asNavigationMenuContent.modules;

export default navigationMenuContent;
