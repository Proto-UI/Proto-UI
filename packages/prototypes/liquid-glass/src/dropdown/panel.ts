import { tw, type Definition } from '@proto.ui/core/authoring';
import { asHeldMenu } from '../held-panel.proto';
import { MENU_TICKS } from '../menu-family';
import { EDGE, MENU, MENU_FINE } from '../overlay-surface';

export function setupMenuSurface(def: Definition) {
  asHeldMenu();
  def.context.provide(MENU_TICKS, () => ({ rows: 0 }));
  const profile = def.meta.preference('preference.controlProfile');
  const contrast = def.meta.preference('preference.contrast');
  const forcedColors = def.meta.preference('preference.forcedColors');
  def.rule({
    when: () => true,
    style: tw(
      MENU,
      'z-50 max-w-[var(--proto-ui-available-width)] max-h-[var(--proto-ui-available-height)] overflow-x-hidden overflow-y-auto outline-none'
    ),
  });
  def.rule({ when: (read) => read.get(profile) === 'fine', style: tw(MENU_FINE) });
  def.rule({
    when: (read) => read.get(contrast) === 'more' || read.get(forcedColors) === 'active',
    style: tw(EDGE),
  });
  def.view.material({ source: { kind: 'in-app-backdrop' } });
}
