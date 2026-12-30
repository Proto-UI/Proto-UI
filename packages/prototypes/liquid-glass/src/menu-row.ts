import {
  tw,
  type createContextKey,
  type DefHandle,
  type ObservedStateHandle,
  type RenderFn,
  type RunHandle,
  type State,
  type WhenBuilder,
} from '@proto.ui/core';
import {
  defineStyledMenuItemProps,
  type StyledMenuItemDef,
  type StyledMenuItemStates,
} from '@proto.ui/prototypes-base/menu-primitives/styled';
import { pointerForm } from './control-profile';
import { COMMAND_DISABLED_FOCUSABLE, COMMAND_FOCUS_INSET } from './interactive-surface';
import { MENU_ROW_STATE, MENU_TICKS, type MenuTicks } from './menu-family';
import { renderMenuMark } from './menu-mark';
import {
  MENU_INK_FAINT_FINE,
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
} from './overlay-surface';

type Def = DefHandle<any, any>;
type RowStates = Pick<
  StyledMenuItemStates,
  'disabled' | 'focused' | 'focusVisible' | 'hovered' | 'pressed' | 'highlighted'
>;
type Watched = Extract<State<boolean>, ObservedStateHandle<boolean, any>>;
type When = (w: WhenBuilder<any>) => ReturnType<WhenBuilder<any>['all']>;

const TICKS = MENU_TICKS as unknown as ReturnType<typeof createContextKey<MenuTicks>>;

/** Lets the rows of a menu panel tell each other whether the panel has a column for ticks. */
export function setupMenuPanel(def: Def): void {
  def.context.provide(MENU_TICKS, { rows: 0 });
}

/** The left padding of a row or label. All of them move together when the menu has a tick. */
export function setupMenuInset(def: Def): void {
  const ticks = def.state.bool('tickColumn', false);
  const follow = (run: RunHandle<any>) => {
    ticks.set((run.context.tryRead(TICKS)?.rows ?? 0) > 0, 'reason: menu ticks');
  };
  def.context.trySubscribe(TICKS, follow);
  def.lifecycle.onMounted(follow);
  // One padding at a time: a second one would win over the inset.
  for (const [tick, inset, touch, fine] of [
    [false, false, MENU_INSET, MENU_INSET_FINE],
    [false, true, MENU_INSET_ICON, MENU_INSET_ICON_FINE],
    [true, false, MENU_INSET_TICK, MENU_INSET_TICK_FINE],
    [true, true, MENU_INSET_TICK_ICON, MENU_INSET_TICK_ICON_FINE],
  ] as const) {
    const applies: When = (w) => w.all(w.state(ticks).eq(tick), w.prop('inset').eq(inset));
    def.rule({ when: applies, intent: (i) => i.feedback.style.use(tw(touch)) });
    def.rule({
      when: (w) => w.all(applies(w), w.meta('preference.controlProfile').eq('fine')),
      intent: (i) => i.feedback.style.use(tw(fine)),
    });
  }
}

/** A row that can carry a tick keeps the column open for the whole panel while it is there. */
function keepTickColumn(def: Def): void {
  const count = (by: number) => (run: RunHandle<any>) => {
    if (run.context.tryRead(TICKS)) run.context.update(TICKS, ({ rows }) => ({ rows: rows + by }));
  };
  def.lifecycle.onMounted(count(1));
  def.lifecycle.onUnmounted(count(-1));
}

/**
 * Size, ink and fill of a row, the same in every menu and in the list of a Select. Opening moves
 * the focus to a row. Like Apple, a row shows its fill only under the pointer, once the keyboard is
 * in use, or while its submenu is open. The list of a macOS pop-up button (`marksFocus`) opens with
 * its current row marked. Returns when the row is the current one.
 */
export function setupMenuRowPaint(def: Def, states: RowStates, marksFocus = false): When {
  const { disabled, focused, focusVisible, hovered, pressed, highlighted } = states;
  def.feedback.style.use(tw(MENU_ROW));
  pointerForm(def, MENU_ROW_FINE);
  const active: When = (w) => {
    const pointed = w.all(w.state(hovered).eq(true), w.state(focused).eq(true));
    const held = w.state(pressed).eq(true);
    const keyboard = w.state(focusVisible).eq(true);
    const others = [
      ...(highlighted ? [w.state(highlighted).eq(true)] : []),
      ...(marksFocus
        ? [w.all(w.meta('preference.controlProfile').eq('fine'), w.state(focused).eq(true))]
        : []),
    ];
    return w.all(w.state(disabled).eq(false), w.any(pointed, held, keyboard, ...others));
  };
  def.rule({ when: active, intent: (i) => i.feedback.style.use(tw(MENU_ROW_ACTIVE)) });
  return active;
}

/** What wins over a family colour of the row: macOS inks and blue, the focus ring, disabled. */
export function finishMenuRowPaint(
  def: Def,
  { disabled, focusVisible }: RowStates,
  active: When,
  disabledStyle = COMMAND_DISABLED_FOCUSABLE
): void {
  const fine = (...more: Array<(w: WhenBuilder<any>) => any>): When => {
    return (w) =>
      w.all(w.meta('preference.controlProfile').eq('fine'), ...more.map((part) => part(w)));
  };
  // Apple's faint inks and its blue reach only 2:1 to 3:1. A page that asks for contrast, or a
  // host that cannot tell, keeps the strong ones.
  const usual = (w: WhenBuilder<any>) => w.meta('preference.contrast').eq('no-preference');
  const use = (when: When, style: string) =>
    def.rule({ when, intent: (i) => i.feedback.style.use(tw(style)) });
  use(fine(usual), MENU_INK_FINE);
  use(fine(active), MENU_ROW_ACTIVE_FINE_STRONG);
  use(fine(active, usual), MENU_ROW_ACTIVE_FINE);
  use((w) => w.state(focusVisible).eq(true) as any, COMMAND_FOCUS_INSET);
  const off = (w: WhenBuilder<any>) => w.state(disabled).eq(true);
  use(off as When, disabledStyle);
  // Only one of the two inks: a rule on a single state would win over the other.
  use((w) => w.all(off(w), w.not(fine(usual)(w))), 'text-muted-foreground');
  use(fine(usual, off), MENU_INK_FAINT_FINE);
}

/** Tells a shortcut in the row, which is a part of its own, when the row is the current one. */
function tellShortcut(def: Def, states: RowStates): void {
  const { disabled, focused, focusVisible, hovered, pressed, highlighted } = states;
  def.context.provide(MENU_ROW_STATE, { current: false });
  const tell = (run: RunHandle<any>) => {
    const current =
      !disabled.get() &&
      ((hovered.get() && focused.get()) ||
        pressed.get() ||
        focusVisible.get() ||
        highlighted?.get() === true);
    run.context.update(MENU_ROW_STATE, (last) => (last.current === current ? last : { current }));
  };
  for (const state of [disabled, focused, focusVisible, hovered, pressed, highlighted])
    (state as Watched | undefined)?.watch((run, event) => {
      if (event.type === 'next') tell(run);
    });
  def.lifecycle.onMounted(tell);
}

/**
 * Props and looks of a row, the same in every menu of the family. `inset` makes room for an icon.
 * A tick needs none: it has a column of its own, which moves every row of the panel.
 */
export function setupMenuRow(
  def: StyledMenuItemDef,
  states: StyledMenuItemStates
): RenderFn | void {
  defineStyledMenuItemProps(def, false);
  const active = setupMenuRowPaint(def, states);
  setupMenuInset(def);
  if (states.checked) keepTickColumn(def);
  tellShortcut(def, states);
  const { rule }: Def = def;
  def.rule({
    when: (w) => w.all(w.state(states.disabled).eq(false), w.prop('variant').eq('destructive')),
    intent: (i) => i.feedback.style.use(tw('text-destructive-ink')),
  });
  // Apple's normal red reaches only about 3.6:1 on the glass. It needs a host that
  // can say that nobody asked for more contrast; all others keep the strong red.
  def.rule({
    when: (w) =>
      w.all(
        w.state(states.disabled).eq(false),
        w.prop('variant').eq('destructive'),
        w.meta('preference.contrast').eq('no-preference')
      ),
    intent: (i) => i.feedback.style.use(tw('text-destructive-glass')),
  });
  // The fill takes contrast away, so the strong red comes back on it. That is our
  // choice for contrast; how Apple draws this row is not measured yet.
  rule({
    when: (w) => w.all(w.prop('variant').eq('destructive'), active(w)),
    intent: (i) => i.feedback.style.use(tw('text-destructive-ink')),
  });
  // Half the fill lets the strong red reach 4.5:1 for people who ask for contrast.
  rule({
    when: (w) =>
      w.all(
        w.prop('variant').eq('destructive'),
        active(w),
        w.meta('preference.contrast').eq('more')
      ),
    intent: (i) => i.feedback.style.use(tw('bg-fill/50')),
  });
  // A macOS menu has no red row, and the current row is blue.
  def.rule({
    when: (w) =>
      w.all(
        w.state(states.disabled).eq(false),
        w.prop('variant').eq('destructive'),
        w.meta('preference.controlProfile').eq('fine')
      ),
    intent: (i) => i.feedback.style.use(tw('text-secondary-foreground')),
  });
  finishMenuRowPaint(def, states, active);
  return states.checked ? renderMenuMark(def, states.checked, states.indeterminate) : undefined;
}
