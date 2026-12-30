import { tw, type Definition } from '@proto.ui/core/authoring';
import { MENU_ROW_STATE } from './menu-family';
import { MENU_INK_FAINT_FINE } from './overlay-surface';
import { TYPE_FINE_BODY, TYPE_SUBHEAD } from './type-scale';

/** The keys at the end of a menu row. On the current row they have the ink of its label. */
export function setupMenuShortcut(def: Definition): void {
  const row = def.context.consume(MENU_ROW_STATE);
  const current = def.derive('current', (read) => read.get(row).current);
  const profile = def.meta.preference('preference.controlProfile');
  const contrast = def.meta.preference('preference.contrast');
  def.rule({
    when: () => true,
    style: tw('ml-auto font-sans whitespace-nowrap text-muted-foreground', TYPE_SUBHEAD),
  });
  // Apple keeps the modifier and the key apart.
  def.rule({
    when: (read) => read.get(profile) === 'fine',
    style: tw(TYPE_FINE_BODY, 'pl-6 tracking-widest'),
  });
  def.rule({
    when: (read) => read.get(profile) === 'fine' && read.get(contrast) === 'no-preference',
    style: tw(MENU_INK_FAINT_FINE),
  });
  def.rule({ when: (read) => read.get(current), style: tw('text-inherit') });
}
