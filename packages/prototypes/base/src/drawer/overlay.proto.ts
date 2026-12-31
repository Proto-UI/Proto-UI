import {
  defineAsHook,
  definePrototype,
  tw,
  type AsHook,
  type Definition,
} from '@proto.ui/core/authoring';
import { setupModalMask, type ModalMask } from '../behaviors/modal-mask';
import { DRAWER_CONTEXT, DRAWER_FAMILY } from './authoring';
import { drawerPresenceTiming, type DrawerTiming } from './timing';

export type DrawerMask = ModalMask;

/** What covers the page behind a Drawer. A library that draws it differently gives its timing. */
export function setupDrawerMask(def: Definition, timing: DrawerTiming): DrawerMask {
  def.anatomy.claim(DRAWER_FAMILY, { role: 'mask' });
  const drawer = def.context.consumeOptional(DRAWER_CONTEXT);
  const open = def.derive<boolean>('open', (read) => {
    const facts = read.get(drawer);
    return facts.kind === 'some' && facts.value.open && facts.value.contentAdmitted;
  });
  return setupModalMask(def, open, 'drawer-mask', drawerPresenceTiming(def, drawer, timing));
}

export const asDrawerMask: AsHook<DrawerMask> = defineAsHook<DrawerMask>({
  name: 'as-drawer-mask',
  setup: (def) => setupDrawerMask(def, { enterDuration: 300, leaveDuration: 200 }),
});

const drawerMask = definePrototype({
  name: 'base-drawer-mask',
  setup(def) {
    asDrawerMask();
    def.rule({ when: () => true, style: tw('fixed inset-0') });
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export default drawerMask;
