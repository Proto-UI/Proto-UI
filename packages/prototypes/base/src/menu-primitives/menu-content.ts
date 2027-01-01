import {
  asAccessible,
  type ActionContext,
  type Definition,
  type DismissReason,
  type FocusRoving,
  type KeyFacts,
  type OverlayViewHandle,
  type PropHandle,
  type ReadHandle,
  type StateHandle,
} from '@proto.ui/core/authoring';
import type { OverlayPresence, OverlayTiming } from '../behaviors/overlay-presence';
import { menuPresence } from './menu-presence';
import type { ActionMenu, MenuFacts } from './action-menu';
import { menuEntry, type MenuEntry } from './menu-entry';
import { menuTypeahead } from './menu-typeahead';
import { closeMenu, type ActionMenuFamily, type MenuFamily } from './rows';

export function menuPanel(
  def: Definition,
  family: MenuFamily,
  open: StateHandle<boolean>,
  options: {
    side: 'bottom' | 'right';
    align: 'center' | 'start' | 'end';
    offset: number;
    dismiss: (run: ActionContext, reason: DismissReason) => void;
    outside: boolean;
    loop: boolean;
    /** The rows of the panel. */
    rows: ActionMenuFamily;
    level: ReadHandle<string>;
    skipDisabled: boolean;
    timing?: OverlayTiming;
    point?: { x: ReadHandle<number>; y: ReadHandle<number>; atPoint: ReadHandle<boolean> };
  }
): {
  roving: FocusRoving;
  overlay: OverlayViewHandle;
  presence: OverlayPresence;
  entry: MenuEntry;
  /** Authored anchor side, before collision resolution. */
  side: PropHandle<'top' | 'right' | 'bottom' | 'left'>;
} {
  const props = def.props.define({
    side: {
      type: 'enum',
      options: ['top', 'right', 'bottom', 'left'],
      default: options.side,
      empty: 'fallback',
    },
    align: {
      type: 'enum',
      options: ['start', 'center', 'end'],
      default: options.align,
      empty: 'fallback',
    },
    sideOffset: { type: 'number', default: options.offset, empty: 'fallback' },
    alignOffset: { type: 'number', default: 0, empty: 'fallback' },
    avoidCollisions: { type: 'boolean', default: true, empty: 'fallback' },
    collisionPadding: { type: 'number', default: 0, empty: 'fallback' },
    excludeAnchorTranslation: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const a11y = asAccessible();
  a11y.role('menu');
  a11y.state(
    'orientation',
    def.derive<'vertical'>('orientation', () => 'vertical')
  );
  const roving = def.view.focusRoving({
    navigation: 'arrow',
    orientation: 'vertical',
    entry: 'first',
    loop: options.loop,
  });
  const entry = menuEntry(def, options.rows, {
    open,
    level: options.level,
    skipDisabled: options.skipDisabled,
  });
  def.expose.action(
    'focusFirst',
    def.action('focusFirst', (run) => entry.ask(run, false, '', 'programmatic'))
  );
  def.expose.action(
    'focusLast',
    def.action('focusLast', (run) => entry.ask(run, true, '', 'programmatic'))
  );
  def.expose.action(
    'focusNext',
    def.action('focusNext', () => roving.focusNext())
  );
  def.expose.action(
    'focusPrev',
    def.action('focusPrev', () => roving.focusPrev())
  );
  const overlay = def.view.overlay({
    open,
    portal: true,
    boundaryStack: options.outside,
    family,
    trigger: 'trigger',
  });
  def.view.positioning({
    placement: props.side,
    align: props.align,
    sideOffset: props.sideOffset,
    alignOffset: props.alignOffset,
    avoidCollisions: props.avoidCollisions,
    collisionPadding: props.collisionPadding,
    excludeAnchorTranslation: props.excludeAnchorTranslation,
    strategy: 'fixed',
    ...options.point,
  });
  def.view.boundary({
    closeOnEscape: true,
    closeOnOutsidePress: options.outside,
    onDismiss: def.action('dismiss', options.dismiss),
  });
  def.view.focusScope({ entry: 'manual', restore: 'none' });
  const presence = menuPresence(def, open, options.timing);
  return { roving, overlay, presence, entry, side: props.side };
}

/** Default positioning of the existing panel, overridable by each instance. */
export type MenuPanelDefaults = {
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
};

export function setupMenuContent(
  def: Definition,
  menu: ActionMenu,
  timing?: OverlayTiming,
  defaults?: MenuPanelDefaults
): OverlayPresence & {
  open: StateHandle<boolean>;
  side: PropHandle<'top' | 'right' | 'bottom' | 'left'>;
} {
  const { family, opensAt } = menu;
  def.anatomy.claim(family, { role: 'content' });
  const parent = def.context.consumeOptional(menu.context);
  const open = def.state.define<boolean>('open', {
    initialize: (read) => {
      const ctx = read.get(parent);
      return ctx.kind === 'some' && ctx.value.open;
    },
  });
  def.expose.state('open', open);
  const id = def.derive('contentId', (read) => {
    const ctx = read.get(parent);
    return ctx.kind === 'some' ? ctx.value.contentId : '';
  });
  asAccessible().id(id);
  const close = closeMenu(family);
  const dismiss = (run: ActionContext, reason: string) => {
    const ctx = run.get(parent);
    if (ctx.kind === 'some' && ctx.value.open && !ctx.value.disabled)
      close(run, reason, reason === 'outside.press' ? 'pointer' : 'keyboard');
  };
  // The panel keeps its place while it leaves, though the root has given the point up by then.
  const point = {
    x: def.state.define<number>('pointX', { initialize: () => 0 }),
    y: def.state.define<number>('pointY', { initialize: () => 0 }),
    atPoint: def.state.define<boolean>('atPoint', { initialize: () => false }),
  };
  const level = def.derive<string>('panelLevel', () => '');
  const { presence, entry, side } = menuPanel(def, family, open, {
    side: 'bottom',
    align: defaults?.align ?? (opensAt === 'trigger' ? 'center' : 'start'),
    offset: defaults?.sideOffset ?? (opensAt === 'trigger' ? 4 : 0),
    dismiss,
    outside: true,
    loop: false,
    rows: family,
    level,
    skipDisabled: false,
    timing,
    point: opensAt === 'point' ? point : undefined,
  });
  const enabledOpen = def.derive('typeaheadOpen', (read) => {
    const ctx = read.get(parent);
    return read.get(open) && ctx.kind === 'some' && !ctx.value.disabled;
  });
  menuTypeahead(def, family, { open: enabledOpen, level, skipDisabled: false });
  const enter = (run: ActionContext, ctx: MenuFacts) => {
    const kind = ctx.requestEntry === '' ? ctx.openEntry : ctx.requestEntry;
    const value =
      kind === 'value-or-first'
        ? ctx.openEntryValue
        : kind === 'active-or-first'
          ? ctx.activeValue
          : '';
    entry.ask(run, kind === 'last', value, ctx.requestFocusReason);
  };
  const version = def.state.define<number>('enteredVersion', { initialize: () => -1 });
  // Where the focus goes back to the trigger from, or empty when it stays.
  const handBack = def.state.define<string>('handBack', { initialize: () => '' });
  const sync = (run: ActionContext, mount: boolean = false) => {
    const consumed = run.get(parent);
    const wasOpen = run.get(open);
    if (consumed.kind === 'none') {
      run.set(open, false);
      return;
    }
    const ctx = consumed.value;
    run.set(open, ctx.open);
    const changed = run.get(version) !== ctx.pointVersion;
    run.set(version, ctx.pointVersion);
    if (ctx.open) {
      run.set(point.x, ctx.x);
      run.set(point.y, ctx.y);
      run.set(point.atPoint, ctx.atPoint && !ctx.disabled);
      if (!ctx.disabled && (mount || !wasOpen || changed)) enter(run, ctx);
    } else {
      entry.cancel(run);
      if (
        wasOpen &&
        (ctx.requestReason === 'escape' ||
          (ctx.requestReason === 'item.select' &&
            run.anatomy.order.partsOf(family, 'item').indexOfState('focused', true) >= 0))
      )
        run.set(handBack, ctx.requestFocusReason === '' ? 'programmatic' : ctx.requestFocusReason);
    }
  };
  // 等面板提交关闭并停用焦点范围后，再把焦点交还给触发器。
  def.observe(
    open,
    def.action('restoreTrigger', (run) => {
      const reason = run.get(handBack);
      if (reason === '') return;
      run.set(handBack, '');
      if (run.get(open) || run.get(parent).kind === 'none') return;
      const triggers = run.anatomy.order.partsOf(family, 'trigger');
      if (triggers.length === 0) return;
      if (reason === 'keyboard') triggers.at(0).focusSelf({ reason: 'keyboard' });
      else if (reason === 'pointer') triggers.at(0).focusSelf({ reason: 'pointer' });
      else triggers.at(0).focusSelf({ reason: 'programmatic' });
    })
  );
  def.observe(
    parent,
    def.action('syncContent', (run) => sync(run))
  );
  def.lifecycle.onMounted(def.action('mountContent', (run) => sync(run, true)));
  def.event.onGlobal(
    'key.down',
    def.action<[KeyFacts], void>('tab', (run, event) => {
      if (event.key !== 'Tab' || !run.get(open) || run.get(parent).kind === 'none') return;
      if (run.anatomy.order.partsOf(family, 'item').indexOfState('focused', true) >= 0)
        dismiss(run, 'tab');
    })
  );
  return { open, ...presence, side };
}
