import {
  asAccessible,
  type ActionContext,
  type ContextKey,
  type Definition,
  type PointerFacts,
  type Presence,
  type PressCommitFacts,
  type PropHandle,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { setupInteractiveCommand, type InteractiveCommand } from '../behaviors/command-substrate';
import {
  closeMenu,
  collectionRow,
  describeRow,
  ownId,
  rowCollection,
  type ActionMenuFamily,
} from './parts';
import type { MenuSubContext } from './extensions-types';

export type MenuFocusReason = 'programmatic' | 'keyboard' | 'pointer';
export type MenuOpenEntry = 'active-or-first' | 'first' | 'last' | 'value-or-first';

/** What a menu tells its parts. A request that names no reason, no focus or no row is empty there. */
export type MenuFacts = {
  rootId: string;
  contentId: string;
  open: boolean;
  controlled: boolean;
  disabled: boolean;
  activeValue: string;
  closeOnItemCommit: boolean;
  openEntry: MenuOpenEntry;
  openEntryValue: string;
  requestReason: string;
  requestFocusReason: string;
  requestEntry: string;
  /** Where the menu stands: at the point of its request, or at its trigger. */
  x: number;
  y: number;
  atPoint: boolean;
  /** Counts the requests that move the menu. */
  pointVersion: number;
};

export type MenuOpenRequest = Readonly<{
  open: boolean;
  reason: string;
  focusReason: MenuFocusReason | null;
  entry?: 'first' | 'last' | null;
}>;

export type MenuPointRequest = MenuOpenRequest &
  Readonly<{
    /** Opens the menu at `x` and `y`, a point of the viewport, instead of at its trigger. */
    atPoint?: boolean;
    x?: number;
    y?: number;
  }>;

/** A request as the menu reads it. A caller can leave the later fields out. */
type AskedMenu = {
  open: boolean;
  reason: string;
  focusReason: string;
  entry: string;
  atPoint: boolean;
  x: number;
  y: number;
};

export type ActionMenu = {
  family: ActionMenuFamily;
  context: ContextKey<MenuFacts>;
  sub: ContextKey<MenuSubContext>;
  /** Tells the parts of a row about it. */
  item?: ContextKey<{ active: boolean; disabled: boolean }>;
  /** A menu that opens at a point has no side of its own. */
  opensAt: 'trigger' | 'point';
  openMethod: 'openDropdown' | 'openContextMenu';
  /** 根部件标识的前缀，后面接它在部件关系中的标识。 */
  rootIdPrefix: string;
  contentId(id: string): string;
};

type MenuState = {
  open: StateHandle<boolean>;
  openInput: PropHandle<Presence<boolean>>;
  reason: StateHandle<string>;
  source: StateHandle<string>;
  entry: StateHandle<string>;
  asked: StateHandle<boolean>;
  unsaid: StateHandle<boolean>;
  live: StateHandle<boolean>;
  revision: StateHandle<number>;
  x: StateHandle<number>;
  y: StateHandle<number>;
  atPoint: StateHandle<boolean>;
  version: StateHandle<number>;
  active: StateHandle<string>;
};

/** Whether a menu is open, and its requests. A styled library does not get the requests. */
function menuState(def: Definition): MenuState {
  const props = def.props.define({
    open: { type: 'boolean', optional: true, empty: 'fallback' },
    defaultOpen: { type: 'boolean', default: false, empty: 'fallback' },
  });
  const open = def.state.define<boolean>('open', {
    initialize: (read) => {
      const controlled = read.get(props.open);
      return controlled.kind === 'present' ? controlled.value : read.get(props.defaultOpen);
    },
  });
  def.observe(
    props.open,
    def.action('syncControlledOpen', (run) => {
      const controlled = run.get(props.open);
      if (controlled.kind === 'present') run.set(open, controlled.value);
    })
  );
  return {
    open,
    openInput: props.open,
    reason: def.state.define<string>('__authoring_requestReason', { initialize: () => '' }),
    source: def.state.define<string>('__authoring_requestFocusReason', { initialize: () => '' }),
    entry: def.state.define<string>('__authoring_requestEntry', { initialize: () => '' }),
    asked: def.state.define<boolean>('__authoring_requestedOpen', { initialize: () => false }),
    // A request whose event is still to come.
    unsaid: def.state.define<boolean>('__authoring_unsaidRequest', { initialize: () => false }),
    live: def.state.define<boolean>('__authoring_live', { initialize: () => false }),
    revision: def.state.define<number>('__authoring_requestRevision', { initialize: () => 0 }),
    x: def.state.define<number>('__authoring_pointX', { initialize: () => 0 }),
    y: def.state.define<number>('__authoring_pointY', { initialize: () => 0 }),
    atPoint: def.state.define<boolean>('__authoring_atPoint', { initialize: () => false }),
    version: def.state.define<number>('__authoring_pointVersion', { initialize: () => 0 }),
    active: def.state.define<string>('__authoring_activeValue', { initialize: () => '' }),
  };
}

export function setupMenuRoot(
  def: Definition,
  menu: ActionMenu
): { collectionCount: StateHandle<number>; open: StateHandle<boolean> } {
  const { family, context, openMethod, contentId } = menu;
  def.anatomy.claim(family, { role: 'root' });
  const collectionCount = rowCollection(def, family);
  const props = def.props.define({
    disabled: { type: 'boolean', default: false, empty: 'fallback' },
    closeOnItemCommit: { type: 'boolean', default: true, empty: 'fallback' },
    openEntry: {
      type: 'enum',
      options: ['active-or-first', 'first', 'last', 'value-or-first'],
      default: 'active-or-first',
      empty: 'fallback',
    },
    openEntryValue: { type: 'string', default: '', empty: 'fallback' },
  });
  const state = menuState(def);
  const { open, openInput } = state;
  const rootId = ownId(def, family, menu.rootIdPrefix);
  const change = def.expose.event<{
    open: boolean;
    reason: string;
    focusReason: MenuFocusReason;
  }>('openChange');
  def.context.provide(
    context,
    (read) => ({
      rootId: read.get(rootId),
      contentId: contentId(read.get(rootId)),
      open: read.get(open),
      controlled: read.get(openInput).kind === 'present',
      disabled: read.get(props.disabled),
      activeValue: read.get(open) ? read.get(state.active) : '',
      closeOnItemCommit: read.get(props.closeOnItemCommit),
      openEntry: read.get(props.openEntry),
      openEntryValue: read.get(props.openEntryValue),
      requestReason: read.get(state.reason),
      requestFocusReason: read.get(state.source),
      requestEntry: read.get(state.entry),
      x: read.get(state.x),
      y: read.get(state.y),
      atPoint: read.get(state.atPoint),
      pointVersion: read.get(state.version),
    }),
    { selfRead: true }
  );
  const leavePoint = (run: ActionContext) => {
    if (!run.get(state.atPoint)) return;
    run.set(state.atPoint, false);
    run.set(state.version, run.get(state.version) + 1);
  };
  const refuses = (run: ActionContext): boolean => !run.get(state.live) || run.get(props.disabled);
  const request = (
    run: ActionContext,
    next: boolean,
    reason: string,
    source: string,
    entry: string
  ): void => {
    if (refuses(run)) return;
    const owned = run.get(openInput).kind === 'omitted';
    if (next || owned) leavePoint(run);
    run.set(state.reason, reason);
    run.set(state.source, source);
    run.set(state.entry, next ? entry : '');
    // A listener of `open` can ask again or end the view, so its word has to come after this one.
    run.set(state.asked, next);
    run.set(state.unsaid, true);
    if (owned) run.set(open, next);
    run.set(state.revision, run.get(state.revision) + 1);
  };
  const requestAt = (
    run: ActionContext,
    reason: string,
    source: string,
    entry: string,
    x: number,
    y: number,
    atPoint: boolean
  ): void => {
    if (refuses(run)) return;
    // The point has to stand before `open` goes out.
    run.set(state.x, x);
    run.set(state.y, y);
    const owned = run.get(openInput).kind === 'omitted';
    run.set(state.atPoint, atPoint);
    run.set(state.version, run.get(state.version) + 1);
    run.set(state.reason, reason);
    run.set(state.source, source);
    run.set(state.entry, entry);
    run.set(state.asked, true);
    run.set(state.unsaid, true);
    if (owned) run.set(open, true);
    run.set(state.revision, run.get(state.revision) + 1);
  };
  // 先提交 open。同步监听器可能关闭菜单或卸载当前视图。
  def.observe(
    state.revision,
    def.action('notifyRequest', (run) => {
      if (!run.get(state.unsaid)) return;
      run.set(state.unsaid, false);
      run.emit(change, {
        open: run.get(state.asked),
        reason: run.get(state.reason),
        focusReason: run.get(state.source) as MenuFocusReason,
      });
    })
  );
  def.observe(
    [open, props.disabled],
    def.action('resetMenu', (run) => {
      if (!run.get(open)) {
        run.set(state.active, '');
        run.set(state.entry, '');
      }
      if (!run.get(open) || run.get(props.disabled)) leavePoint(run);
    })
  );
  def.expose.state('open', open);
  def.expose.action(
    openMethod,
    def.action<[reason?: string], void>('openNow', (run, reason = 'programmatic') => {
      request(run, true, reason, 'programmatic', '');
    })
  );
  def.expose.action(
    'close',
    def.action<[reason?: string], void>('close', (run, reason = 'programmatic') => {
      request(run, false, reason, 'programmatic', '');
    })
  );
  def.expose.action(
    'toggle',
    def.action<[reason?: string], void>('toggle', (run, reason = 'programmatic') => {
      request(run, !run.get(open), reason, 'programmatic', '');
    })
  );
  def.expose.action(
    'requestOpen',
    def.action<[AskedMenu], boolean>('requestOpen', (run, asked) => {
      if (refuses(run)) return false;
      const source =
        asked.focusReason === 'keyboard' || asked.focusReason === 'pointer'
          ? asked.focusReason
          : 'programmatic';
      const entry = asked.entry === 'first' || asked.entry === 'last' ? asked.entry : '';
      if (asked.open && asked.atPoint === true)
        requestAt(run, asked.reason, source, entry, asked.x, asked.y, true);
      else request(run, asked.open, asked.reason, source, entry);
      return true;
    })
  );
  def.expose.action(
    'requestFromTrigger',
    def.action<[boolean, string, string, string], void>(
      'requestFromTrigger',
      (run, next, reason, source, entry) => {
        request(run, next, reason, source, entry);
      }
    )
  );
  def.expose.action('__requestAt', def.action('requestAt', requestAt));
  def.expose.action(
    'clearActive',
    def.action('clearActive', (run) => run.set(state.active, ''))
  );
  def.expose.action(
    '__activate',
    def.action('activateRow', (run, value: string) => run.set(state.active, value))
  );
  const attach = def.action('attachMenu', (run) => run.set(state.live, true));
  def.lifecycle.onCreated(attach);
  def.lifecycle.onMounted(attach);
  def.lifecycle.onUnmounted(
    def.action('detachMenu', (run) => {
      run.set(state.live, false);
      run.set(state.unsaid, false);
    })
  );
  return { collectionCount, open };
}

export function setupMenuItem(
  def: Definition,
  menu: ActionMenu
): InteractiveCommand & { active: StateHandle<boolean> } {
  const { family, context, item } = menu;
  def.anatomy.claim(family, { role: 'item' });
  const props = def.props.define({
    value: { type: 'string', default: '', empty: 'fallback' },
    textValue: { type: 'string', default: '', empty: 'fallback' },
    closeOnCommit: { type: 'boolean', optional: true, empty: 'fallback' },
  });
  const parent = def.context.consumeOptional(context);
  const sub = def.context.consumeOptional(menu.sub);
  const active = def.state.define<boolean>('active', { initialize: () => false });
  const inside = def.derive<boolean>('insideMenu', (read) => read.get(parent).kind === 'some');
  const open = def.derive<boolean>('levelOpen', (read) => {
    const ctx = read.get(parent);
    const level = read.get(sub);
    if (ctx.kind === 'none') return false;
    return level.kind === 'some' ? level.value.open && level.value.parentOpen : ctx.value.open;
  });
  const command = setupInteractiveCommand(def, { focusableWhenDisabled: true, participates: open });
  const row = {
    value: props.value,
    textValue: props.textValue,
    disabled: command.disabledInput,
  };
  collectionRow(def, family, inside, row);
  describeRow(def, {
    ...row,
    level: def.derive<string>('ownLevel', (read) => {
      const level = read.get(sub);
      return level.kind === 'some' ? level.value.subId : '';
    }),
  });
  const a11y = asAccessible();
  a11y.role('menuitem');
  a11y.nameFromContent();
  a11y.state('disabled', command.disabled);
  def.expose.state('active', active);
  const select = def.expose.event<{ value: string; reason: MenuFocusReason }>('select');
  if (item !== undefined)
    def.context.provide(item, (read) => ({
      active: read.get(active),
      disabled: read.get(command.disabled),
    }));
  const sync = def.action('syncItem', (run) => {
    const ctx = run.get(parent);
    const level = run.get(sub);
    const value = run.get(props.value);
    run.set(
      command.disabled,
      run.get(command.disabledInput) ||
        (ctx.kind === 'some' && ctx.value.disabled) ||
        (level.kind === 'some' && level.value.disabled)
    );
    run.set(
      active,
      run.get(open) &&
        (run.get(command.focused) ||
          (value !== '' && ctx.kind === 'some' && value === ctx.value.activeValue))
    );
  });
  def.observe([parent, sub, props.value, command.disabledInput, command.focused], sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  const activate = (run: ActionContext) => {
    const roots = run.anatomy.order.partsOf(family, 'root');
    if (roots.length > 0) roots.at(0).call('__activate', run.get(props.value));
  };
  def.observe(
    command.focused,
    def.action('focusItem', (run) => {
      if (run.get(command.focused) && run.get(open)) activate(run);
    })
  );
  def.event.on(
    'pointer.move',
    def.action<[PointerFacts], void>('pointItem', (run, event) => {
      if (
        run.get(open) &&
        !run.get(command.disabled) &&
        event.pointerType === 'mouse' &&
        event.pointerButtons === 'none'
      )
        run.focusSelf({ reason: 'pointer', preventScroll: true });
    })
  );
  const closes = closeMenu(family);
  const commit = (run: ActionContext, reason: MenuFocusReason) => {
    const ctx = run.get(parent);
    if (ctx.kind === 'none' || !run.get(open) || run.get(command.disabled)) return;
    const menuCloses = ctx.value.closeOnItemCommit;
    if (run.get(props.value) !== '') activate(run);
    run.emit(select, { value: run.get(props.value), reason });
    const close = run.get(props.closeOnCommit);
    if (close.kind === 'present' ? close.value : menuCloses) closes(run, 'item.select', reason);
  };
  def.event.on(
    'press.commit',
    def.action<[PressCommitFacts], void>('selectItem', (run, event) =>
      commit(run, event.key === '' ? 'pointer' : 'keyboard')
    )
  );
  a11y.action(
    'activate',
    def.action('activateItem', (run) => commit(run, 'pointer'))
  );
  return { ...command, active };
}
