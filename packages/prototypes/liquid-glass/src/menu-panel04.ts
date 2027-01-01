import { tw, type Definition, type ReadHandle, type ReadContext } from '@proto.ui/core/authoring';
import { asHeldMenu } from './held-panel.proto';
import { MENU_TICKS } from './menu-family';
import { menuProfile } from './menu-paint04';
import { EDGE, MENU, MENU_FINE } from './overlay-surface';

/** The same actual backdrop material, pointer shape and tick column for menus and submenus. */
export function setupLiquidGlassMenuPanel(def: Definition, open: ReadHandle<boolean>) {
  asHeldMenu();
  def.context.provide(MENU_TICKS, () => ({ rows: 0 }));
  const { material } = def.props.define({
    material: { type: 'enum', options: ['auto', 'opaque'], default: 'auto', empty: 'fallback' },
  });
  const { fine, contrast } = menuProfile(def);
  const forced = def.meta.preference('preference.forcedColors');
  def.rule({
    when: () => true,
    style: tw(
      MENU,
      'z-50 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-x-hidden overflow-y-auto outline-none'
    ),
  });
  def.rule({ when: fine, style: tw(MENU_FINE) });
  def.rule({
    when: (r) => r.get(contrast) === 'more' || r.get(forced) === 'active',
    style: tw(EDGE),
  });
  def.view.material({ source: { kind: 'in-app-backdrop' } });
  const glass = (r: ReadContext) => r.get(material) === 'auto' && r.get(open);
  def.rule({ when: (r) => glass(r) && !fine(r), material: { intent: 'liquid-glass' } });
  def.rule({
    when: (r) => glass(r) && fine(r),
    material: { intent: 'liquid-glass', variant: 'frosted' },
  });
}
