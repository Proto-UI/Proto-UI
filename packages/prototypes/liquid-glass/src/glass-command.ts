import {
  tw,
  type DefHandle,
  type ObservedStateHandle,
  type RunHandle,
  type State,
} from '@proto.ui/core';
import { FINE_SIZES } from './button-sizes';
import { pointerForm } from './control-profile';
import { HELD_GROWTH, PRESS, RELEASE } from './held-button';
import { COMMAND_DISABLED, COMMAND_DISABLED_FOCUSABLE, COMMAND_FOCUS } from './interactive-surface';
import {
  EDGE,
  FILL_DESTRUCTIVE,
  FILL_DESTRUCTIVE_STRONG,
  FILL_DISABLED,
  FILL_DISABLED_GLASS,
  FILL_FLAT,
  FILL_FLAT_DESTRUCTIVE,
  FILL_FLAT_PRESSED,
  FILL_PROMINENT,
  FILL_PROMINENT_STRONG,
  FILL_REGULAR,
  PANEL_COMMAND,
  PANEL_COMMAND_FINE,
  GLASS_COMMAND,
} from './overlay-surface';

export type CommandRole = 'regular' | 'prominent' | 'destructive';
export type CommandState = Readonly<{
  pressed: ObservedStateHandle<boolean, any>;
  disabled: State<boolean>;
  focusVisible: State<boolean>;
}>;

/** Without `pressed` the part follows the pointer itself: its Base does not track a press. */
export type GlassCommandState = Omit<CommandState, 'pressed' | 'disabled'> &
  Readonly<{
    pressed?: CommandState['pressed'];
    disabled: ObservedStateHandle<boolean, any>;
  }>;

const GLASS: Record<CommandRole, { fill: string; strong: string }> = {
  regular: { fill: FILL_REGULAR, strong: FILL_REGULAR },
  prominent: { fill: FILL_PROMINENT, strong: FILL_PROMINENT_STRONG },
  destructive: { fill: FILL_DESTRUCTIVE, strong: FILL_DESTRUCTIVE_STRONG },
};
const FLAT: Record<CommandRole, { fill: string; pressed: string; strong: string }> = {
  regular: { fill: FILL_FLAT, pressed: FILL_FLAT_PRESSED, strong: FILL_FLAT },
  prominent: { fill: FILL_PROMINENT, pressed: 'bg-primary/80', strong: FILL_PROMINENT_STRONG },
  destructive: {
    fill: FILL_FLAT_DESTRUCTIVE,
    pressed: FILL_FLAT_PRESSED,
    strong: FILL_FLAT_DESTRUCTIVE,
  },
};

/** The glass draws its own edge. Without it the shape needs a line. */
function setupEdge(def: DefHandle<any, any>) {
  def.rule({
    when: (w) =>
      w.any(
        w.meta('preference.contrast').eq('more'),
        w.meta('preference.forcedColors').eq('active')
      ),
    intent: (i) => i.feedback.style.use(tw(EDGE)),
  });
}

/** Edge for more contrast, and the choice of the role: the same for glass and flat. */
function setupRole(
  def: DefHandle<any, any>,
  prop: 'prominence' | 'variant',
  roles: readonly CommandRole[],
  paint: Record<CommandRole, { fill: string; strong: string }>
) {
  def.props.define({ [prop]: { type: 'enum', empty: 'fallback', options: [...roles] } });
  def.props.setDefaults({ [prop]: 'regular' });
  for (const role of roles) {
    def.rule({
      when: (w) => w.prop(prop).eq(role),
      intent: (i) => i.feedback.style.use(tw(paint[role].fill)),
    });
    def.rule({
      when: (w) => w.all(w.prop(prop).eq(role), w.meta('preference.contrast').eq('more')),
      intent: (i) => i.feedback.style.use(tw(paint[role].strong)),
    });
  }
  setupEdge(def);
}

type Rule = Parameters<DefHandle<any, any>['rule']>[0];
type Condition = Parameters<Rule['when']>[0];

/**
 * The glass button that opens something. It looks, grows, gives way to the finger and lights up as
 * Button does. The Base part owns the action.
 */
export function setupGlassCommand(
  def: DefHandle<any, any>,
  { pressed, disabled, focusVisible }: GlassCommandState,
  prop?: 'prominence' | 'variant',
  roles: readonly CommandRole[] = ['regular', 'prominent']
): void {
  def.feedback.style.use(tw(GLASS_COMMAND, 'shrink-0'));
  pointerForm(def, FINE_SIZES.lg);
  if (prop) {
    setupRole(def, prop, roles, GLASS);
    def.props.define({
      material: { type: 'enum', empty: 'fallback', options: ['auto', 'opaque'] },
    });
    def.props.setDefaults({ material: 'auto' });
  } else {
    def.feedback.style.use(tw(FILL_REGULAR));
    setupEdge(def);
  }
  def.rule({
    when: (w) => w.state(focusVisible).eq(true),
    intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS)),
  });
  def.rule({
    when: (w) => w.state(disabled).eq(true),
    intent: (i) => i.feedback.style.use(tw(COMMAND_DISABLED_FOCUSABLE, FILL_DISABLED)),
  });
  const plain = (w: Condition) => (prop ? w.prop(prop).eq('regular') : w.t());
  // A disabled glass command keeps its glass and grays only its label.
  def.rule({
    when: (w) => w.all(w.state(disabled).eq(true), plain(w)),
    intent: (i) => i.feedback.style.use(tw(FILL_DISABLED_GLASS)),
  });

  def.feedback.material.declare({
    version: 2,
    shape: { kind: 'rounded-rect', geometry: 'style' },
    source: { kind: 'in-app-backdrop' },
    fallback: { fill: 'style', foreground: 'style' },
  });
  def.rule({
    when: (w) => (prop ? w.all(w.prop('material').eq('auto'), plain(w)) : w.t()),
    intent: (i) => i.feedback.material.use({ intent: 'liquid-glass', variant: 'regular' }),
  });
  if (prop)
    def.rule({
      when: (w) =>
        w.all(
          w.prop('material').eq('auto'),
          w.not(w.prop(prop).eq('regular')),
          w.state(disabled).eq(false)
        ),
      intent: (i) =>
        i.feedback.material.use({
          intent: 'liquid-glass',
          variant: 'regular',
          tint: 'style-fill',
        }),
    });

  // Only a key that the part asks for is live. Otherwise the answer at the press is `unknown`.
  def.meta?.subscribe(
    ['preference.reducedMotion', 'preference.contrast', 'preference.forcedColors'],
    () => {}
  );
  const move = def.feedback.motion.declareRoot();
  const rest = { grow: 0, ...RELEASE, pull: 0, light: 0 };
  move(rest);
  const hold = (run: RunHandle<any>, held: boolean) => {
    if (!held || disabled.get()) return move(rest);
    const is = (key: string, value: string) => run.meta?.get(key) === value;
    move({
      grow: is('preference.reducedMotion', 'no-preference') ? HELD_GROWTH : 0,
      ...PRESS,
      pull: 1,
      // The light makes the label paler, so it stays away when more contrast is asked for.
      light: is('preference.contrast', 'more') || is('preference.forcedColors', 'active') ? 0 : 1,
    });
  };
  if (pressed) {
    pressed.watch((run, event) => {
      if (event.type === 'next') hold(run, event.next);
    });
    return;
  }
  def.event.on('pointer.down', (run) => hold(run, true));
  for (const end of ['pointer.up', 'pointer.leave', 'pointer.cancel', 'press.cancel'] as const)
    def.event.on(end, (run) => hold(run, false));
  disabled.watch((run, event) => {
    if (event.type === 'next' && event.next) hold(run, false);
  });
}

/** 面板内的操作沿用 Base 的 pressed 和 disabled 状态，面板继续独立处理整体微膨。 */
export function setupPanelCommand(
  def: DefHandle<any, any>,
  { pressed, disabled, focusVisible }: Required<GlassCommandState>,
  {
    prop,
    roles = ['regular', 'prominent'],
    alert = false,
  }: {
    prop?: 'prominence' | 'variant';
    roles?: readonly CommandRole[];
    alert?: boolean;
  }
): void {
  // 白色面板上的透明玻璃没有提亮空间。中性着色给光斑留出可见的亮度差。
  def.feedback.style.use(tw(PANEL_COMMAND, 'bg-border text-foreground'));
  pointerForm(def, PANEL_COMMAND_FINE);
  if (prop) {
    def.props.define({ [prop]: { type: 'enum', empty: 'fallback', options: [...roles] } });
    def.props.setDefaults({ [prop]: alert ? 'prominent' : 'regular' });
    for (const role of roles) {
      if (role === 'regular') continue;
      const when = (w: Condition) => {
        const selected = w.prop(prop).eq(role);
        return alert && role === 'prominent'
          ? w.all(selected, w.meta('preference.controlProfile').eq('fine'))
          : selected;
      };
      const fill = role === 'prominent' ? 'bg-primary text-black' : 'bg-destructive text-black';
      def.rule({ when, intent: (i) => i.feedback.style.use(tw(fill)) });
      def.rule({
        when: (w) => w.all(when(w), w.meta('preference.contrast').eq('more')),
        intent: (i) => i.feedback.style.use(tw(GLASS[role].strong)),
      });
    }
  }
  setupEdge(def);
  def.rule({
    when: (w) => w.state(focusVisible).eq(true),
    intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS)),
  });
  def.rule({
    when: (w) => w.state(disabled).eq(true),
    intent: (i) =>
      i.feedback.style.use(
        tw(alert ? COMMAND_DISABLED : COMMAND_DISABLED_FOCUSABLE, FILL_DISABLED)
      ),
  });
  def.feedback.material.declare({
    version: 2,
    shape: { kind: 'rounded-rect', geometry: 'style' },
    source: { kind: 'in-app-backdrop' },
    fallback: { fill: 'style', foreground: 'style' },
  });
  for (const down of [false, true]) {
    def.rule({
      when: (w) => w.all(w.state(disabled).eq(false), w.state(pressed).eq(down)),
      intent: (i) =>
        i.feedback.material.use({
          intent: 'liquid-glass',
          variant: 'regular',
          tint: 'style-fill',
          deformation: { kind: 'press', phase: down ? 'pressed' : 'rest', contact: 'pointer' },
        }),
    });
  }

  const move = def.feedback.motion.declareRoot();
  let refresh = () => {};
  def.meta?.subscribe(
    ['preference.reducedMotion', 'preference.contrast', 'preference.forcedColors'],
    () => refresh()
  );
  def.lifecycle.onCreated((run) => {
    refresh = () => {
      const enabled = !disabled.get();
      const held = enabled && pressed.get();
      const lit =
        enabled &&
        run.meta?.get('preference.contrast') !== 'more' &&
        run.meta?.get('preference.forcedColors') !== 'active';
      move({
        grow:
          held && run.meta?.get('preference.reducedMotion') === 'no-preference' ? HELD_GROWTH : 0,
        ...(held ? PRESS : RELEASE),
        pull: held ? 1 : 0,
        light: lit && held ? 0.7 : 0,
        hoverLight: lit ? 0.4 : 0,
      });
    };
    refresh();
  });
  def.lifecycle.onMounted(() => refresh());
  for (const state of [pressed, disabled]) {
    state.watch((_run, event) => {
      if (event.type === 'next') refresh();
    });
  }
}

/** Popover 仍使用平面按钮。 */
export function setupFlatCommand(
  def: DefHandle<any, any>,
  { pressed, disabled, focusVisible }: CommandState,
  prop: 'prominence' | 'variant',
  roles: readonly CommandRole[] = ['regular', 'prominent']
): void {
  def.feedback.style.use(tw(PANEL_COMMAND));
  pointerForm(def, PANEL_COMMAND_FINE);
  setupRole(def, prop, roles, FLAT);
  for (const role of roles)
    def.rule({
      when: (w) =>
        w.all(w.prop(prop).eq(role), w.state(pressed).eq(true), w.state(disabled).eq(false)),
      intent: (i) => i.feedback.style.use(tw(FLAT[role].pressed)),
    });
  def.rule({
    when: (w) => w.state(focusVisible).eq(true),
    intent: (i) => i.feedback.style.use(tw(COMMAND_FOCUS)),
  });
  def.rule({
    when: (w) => w.state(disabled).eq(true),
    intent: (i) => i.feedback.style.use(tw(COMMAND_DISABLED_FOCUSABLE, FILL_DISABLED)),
  });
}
