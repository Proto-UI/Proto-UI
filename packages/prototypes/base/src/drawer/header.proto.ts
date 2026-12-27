import {
  defineAsHook,
  definePrototype,
  type AsHook,
  type Definition,
} from '@proto.ui/core/authoring';
import { DRAWER_PRESENTATION_CONTEXT } from './presentation-context';
import { DRAWER_CONTEXT, DRAWER_FAMILY } from './authoring';

export const asDrawerHeader: AsHook<void> = defineAsHook({
  name: 'as-drawer-header',
  setup(def) {
    def.anatomy.claim(DRAWER_FAMILY, { role: 'header' });
  },
});

// 嵌套 Drawer 尚未接纳 Content 时，不能借用外层 Drawer 的方向。
export function drawerHeaderSide(def: Definition) {
  const root = def.context.consumeOptional(DRAWER_CONTEXT);
  const presentation = def.context.consumeOptional(DRAWER_PRESENTATION_CONTEXT);
  return def.derive<string>('headerSide', (read) => {
    const owner = read.get(root);
    const current = read.get(presentation);
    if (owner.kind === 'none' || current.kind === 'none') return '';
    return owner.value.rootId === current.value.rootId ? current.value.side : '';
  });
}

const drawerHeader = definePrototype({
  rootSurface: { resolution: { kind: 'host' }, layout: { kind: 'neutral' } },
  name: 'base-drawer-header',
  setup() {
    asDrawerHeader();
    return (r) => r.slot();
  },
});

export default drawerHeader;
