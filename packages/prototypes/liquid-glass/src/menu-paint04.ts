import { tw, type Definition, type ReadHandle, type ReadContext } from '@proto.ui/core/authoring';
import { MENU_TICKS, MENU_ROW_STATE } from './menu-family';
import { COMMAND_DISABLED_FOCUSABLE, COMMAND_FOCUS_INSET } from './interactive-surface';
import {
  MENU_INK_FINE,
  MENU_INSET,
  MENU_INSET_FINE,
  MENU_INSET_ICON,
  MENU_INSET_ICON_FINE,
  MENU_INSET_TICK,
  MENU_INSET_TICK_FINE,
  MENU_INSET_TICK_ICON,
  MENU_INSET_TICK_ICON_FINE,
  MENU_ROW,
  MENU_ROW_ACTIVE,
  MENU_ROW_ACTIVE_FINE,
  MENU_ROW_ACTIVE_FINE_STRONG,
  MENU_ROW_FINE,
  MENU_INK_FAINT_FINE,
} from './overlay-surface';
type Row = {
  disabled: ReadHandle<boolean>;
  hovered: ReadHandle<boolean>;
  pressed: ReadHandle<boolean>;
  focused: ReadHandle<boolean>;
  focusVisible: ReadHandle<boolean>;
};

/** Same paint and shortcut channel for ordinary, checkbox and radio rows. */
export function setupLiquidGlassMenuRow(
  def: Definition,
  states: Row,
  highlighted: (read: ReadContext) => boolean
) {
  const { inset, variant } = def.props.define({
    inset: { type: 'boolean', default: false, empty: 'fallback' },
    variant: {
      type: 'enum',
      options: ['default', 'destructive'],
      default: 'default',
      empty: 'fallback',
    },
  });
  const { fine, usual, contrast } = menuProfile(def);
  const { disabled, hovered, pressed, focused, focusVisible } = states;
  const active = (r: ReadContext) =>
    !r.get(disabled) &&
    ((r.get(hovered) && r.get(focused)) || r.get(pressed) || r.get(focusVisible) || highlighted(r));
  const destructive = (r: ReadContext) => r.get(variant) === 'destructive' && !r.get(disabled);
  def.context.provide(MENU_ROW_STATE, (r) => ({ current: active(r) }));
  def.rule({ when: () => true, style: tw(MENU_ROW) });
  def.rule({ when: fine, style: tw(MENU_ROW_FINE) });
  def.rule({ when: active, style: tw(MENU_ROW_ACTIVE) });
  menuInset(def, inset, fine);
  def.rule({ when: destructive, style: tw('text-destructive-ink') });
  def.rule({ when: (r) => destructive(r) && usual(r), style: tw('text-destructive-glass') });
  def.rule({ when: (r) => destructive(r) && active(r), style: tw('text-destructive-ink') });
  def.rule({
    when: (r) => destructive(r) && active(r) && r.get(contrast) === 'more',
    style: tw('bg-fill/50'),
  });
  def.rule({ when: (r) => destructive(r) && fine(r), style: tw('text-secondary-foreground') });
  def.rule({ when: (r) => fine(r) && usual(r), style: tw(MENU_INK_FINE) });
  def.rule({ when: (r) => fine(r) && active(r), style: tw(MENU_ROW_ACTIVE_FINE_STRONG) });
  def.rule({ when: (r) => fine(r) && active(r) && usual(r), style: tw(MENU_ROW_ACTIVE_FINE) });
  def.rule({ when: (r) => r.get(focusVisible), style: tw(COMMAND_FOCUS_INSET) });
  def.rule({ when: (r) => r.get(disabled), style: tw(COMMAND_DISABLED_FOCUSABLE) });
  def.rule({
    when: (r) => r.get(disabled) && !(fine(r) && usual(r)),
    style: tw('text-muted-foreground'),
  });
  def.rule({
    when: (r) => r.get(disabled) && fine(r) && usual(r),
    style: tw(MENU_INK_FAINT_FINE),
  });
}

export function menuProfile(def: Definition) {
  const profile = def.meta.preference('preference.controlProfile');
  const contrast = def.meta.preference('preference.contrast');
  return {
    contrast,
    fine: (r: ReadContext) => r.get(profile) === 'fine',
    usual: (r: ReadContext) => r.get(contrast) === 'no-preference',
  };
}
export function menuInset(
  def: Definition,
  inset: ReadHandle<boolean>,
  fine: (r: ReadContext) => boolean
) {
  const panel = def.context.consumeOptional(MENU_TICKS);
  const ticks = def.derive('tickColumn', (r) => {
    const ctx = r.get(panel);
    return ctx.kind === 'some' && ctx.value.rows > 0;
  });
  const plain = (r: ReadContext) => !r.get(ticks) && !r.get(inset);
  const icon = (r: ReadContext) => !r.get(ticks) && r.get(inset);
  const tick = (r: ReadContext) => r.get(ticks) && !r.get(inset);
  const both = (r: ReadContext) => r.get(ticks) && r.get(inset);
  def.rule({ when: plain, style: tw(MENU_INSET) });
  def.rule({ when: (r) => plain(r) && fine(r), style: tw(MENU_INSET_FINE) });
  def.rule({ when: icon, style: tw(MENU_INSET_ICON) });
  def.rule({ when: (r) => icon(r) && fine(r), style: tw(MENU_INSET_ICON_FINE) });
  def.rule({ when: tick, style: tw(MENU_INSET_TICK) });
  def.rule({ when: (r) => tick(r) && fine(r), style: tw(MENU_INSET_TICK_FINE) });
  def.rule({ when: both, style: tw(MENU_INSET_TICK_ICON) });
  def.rule({ when: (r) => both(r) && fine(r), style: tw(MENU_INSET_TICK_ICON_FINE) });
}
