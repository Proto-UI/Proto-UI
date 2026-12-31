import {
  asAccessible,
  asFocusable,
  type ActionContext,
  type ContextKey,
  type Definition,
  type ReadContext,
  type ReadHandle,
  type Option,
  type PointerFacts,
  type PressCommitFacts,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { setupInteractiveCommand, type InteractiveCommand } from '../behaviors/command-substrate';
import { createBehaviorInstaller } from '../behaviors/behavior-installer';
import { useOpenState } from '../tools/use-open-state';
import { collection, collectionItem, invoke, ownId, parts, type MenuFamily } from './parts';
import type { MenuSubContext, MenuSubOpenRequest } from './extensions-types';
import type { DropdownContextValue, DropdownFocusReason } from '../dropdown/shared';
import type {
  DropdownAuthoringContextValue,
  DropdownItemAuthoringContextValue,
} from '../dropdown/authoring';

/** Where the menu stands: at the point of its request, or at its trigger. */
export type MenuPoint = { x: number; y: number; atPoint: boolean; pointVersion: number };
export type MenuFacts = DropdownContextValue & Partial<MenuPoint>;
type Request = MenuSubOpenRequest & { x?: number; y?: number; atPoint?: boolean };
export type ActionMenu = {
  family: MenuFamily;
  trigger?: ContextKey<DropdownAuthoringContextValue>;
  context: {
    consume(def: Definition): ReadHandle<Option<MenuFacts>>;
    read(run: ActionContext): MenuFacts | null;
    provide(
      def: Definition,
      facts: (read: ReadContext) => DropdownContextValue,
      point: (read: ReadContext) => MenuPoint
    ): void;
  };
  sub: ContextKey<MenuSubContext>;
  items?: ContextKey<DropdownItemAuthoringContextValue>[];
  /** 根部件标识的前缀，后面接它在部件关系中的标识。 */
  rootIdPrefix: string;
  contentId(id: string): string;
};

export function menuContext<T extends MenuFacts>(
  key: ContextKey<T>,
  project: (value: DropdownContextValue, point: MenuPoint) => T
): ActionMenu['context'] {
  return {
    consume: (def) => def.context.consumeOptional(key),
    read: (run) => run.context.tryRead(key),
    provide(def, facts, point) {
      def.context.provide(key, (read) => project(facts(read), point(read)), {
        selfRead: true,
      });
    },
  };
}

// 请求状态归属于内部钩子。旧包装层只在根捕获帧上读取 collectionCount。
function menuRequests(def: Definition) {
  const reason = def.state.define<string>('requestReason', { initialize: () => '' });
  const source = def.state.define<string>('requestFocusReason', { initialize: () => '' });
  const entry = def.state.define<string>('requestEntry', { initialize: () => '' });
  const asked = def.state.define<boolean>('requestedOpen', { initialize: () => false });
  // A request whose event is still to come.
  const unsaid = def.state.define<boolean>('unsaidRequest', { initialize: () => false });
  const live = def.state.define<boolean>('live', { initialize: () => false });
  const revision = def.state.define<number>('requestRevision', { initialize: () => 0 });
  const x = def.state.define<number>('pointX', { initialize: () => 0 });
  const y = def.state.define<number>('pointY', { initialize: () => 0 });
  const atPoint = def.state.define<boolean>('atPoint', { initialize: () => false });
  const version = def.state.define<number>('pointVersion', { initialize: () => 0 });
  const active = def.state.define<string>('activeValue', { initialize: () => '' });
  return { reason, source, entry, asked, unsaid, live, revision, x, y, atPoint, version, active };
}
const installMenuRequests = createBehaviorInstaller<{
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
}>('as-menu-requests');

export function setupMenuRoot(def: Definition, menu: ActionMenu) {
  const { family, context, trigger } = menu;
  def.anatomy.claim(family, { role: 'root' });
  const collectionCount = collection(def, family);
  const props = def.props.define({
    closeOnItemCommit: { type: 'boolean', default: true, empty: 'fallback' },
    openEntry: {
      type: 'enum',
      options: ['active-or-first', 'first', 'last', 'value-or-first'],
      default: 'active-or-first',
      empty: 'fallback',
    },
    openEntryValue: { type: 'string', default: '', empty: 'fallback' },
  });
  const state = installMenuRequests(menuRequests);
  const rootId = ownId(def, family, menu.rootIdPrefix);
  const { open, controlled, disabled } = useOpenState({
    exposeOpenMethodKey: trigger !== undefined ? 'openDropdown' : 'openContextMenu',
    requestOpen(run, next, reason) {
      request(run, { open: next, reason, focusReason: 'programmatic' });
    },
  });
  const change = def.expose.event<{
    open: boolean;
    reason: string;
    focusReason: DropdownFocusReason | null;
  }>('openChange');
  function movePoint(run: ActionContext, x: number, y: number, atPoint: boolean) {
    run.set(state.x, x);
    run.set(state.y, y);
    run.set(state.atPoint, atPoint);
    run.set(state.version, run.get(state.version) + 1);
  }
  function leavePoint(run: ActionContext) {
    if (!run.get(state.atPoint)) return;
    run.set(state.atPoint, false);
    run.set(state.version, run.get(state.version) + 1);
  }
  const facts = (read: ReadContext): DropdownContextValue => ({
    rootId: read.get(rootId),
    open: read.get(open),
    controlled: read.get(controlled).kind === 'present',
    disabled: read.get(disabled),
    activeValue: read.get(open) ? read.get(state.active) : '',
    closeOnItemCommit: read.get(props.closeOnItemCommit),
    openEntry: read.get(props.openEntry),
    openEntryValue: read.get(props.openEntryValue),
    requestReason: read.get(state.reason) === '' ? null : read.get(state.reason),
    requestFocusReason: (read.get(state.source) === ''
      ? null
      : read.get(state.source)) as DropdownFocusReason | null,
    requestEntry: (read.get(state.entry) === ''
      ? null
      : read.get(state.entry)) as MenuFacts['requestEntry'],
  });
  context.provide(def, facts, (read) => ({
    x: read.get(state.x),
    y: read.get(state.y),
    atPoint: read.get(state.atPoint),
    pointVersion: read.get(state.version),
  }));
  if (trigger !== undefined)
    def.context.provide(trigger, (read) => ({
      open: read.get(open),
      disabled: read.get(disabled),
      contentId: menu.contentId(read.get(rootId)),
      activeValue: read.get(open) ? read.get(state.active) : '',
    }));
  function request(run: ActionContext, req: Request) {
    if (!run.get(state.live) || run.get(disabled)) return false;
    const owned = run.get(controlled).kind === 'omitted';
    if (req.open && req.x !== undefined && req.y !== undefined)
      movePoint(run, req.x, req.y, req.atPoint !== false);
    else if (req.open || owned) leavePoint(run);
    run.set(state.reason, req.reason);
    run.set(state.source, req.focusReason ?? '');
    run.set(state.entry, req.open ? (req.entry ?? '') : '');
    // A listener of `open` can ask again or end the view, so its word has to come after this one.
    run.set(state.asked, req.open);
    run.set(state.unsaid, true);
    if (owned) run.set(open, req.open);
    run.set(state.revision, run.get(state.revision) + 1);
    return true;
  }
  // 先提交 open。同步监听器可能关闭菜单或卸载当前视图。
  def.observe(
    state.revision,
    def.action('notifyRequest', (run) => {
      if (!run.get(state.unsaid)) return;
      run.set(state.unsaid, false);
      const source = run.get(state.source);
      run.emit(change, {
        open: run.get(state.asked),
        reason: run.get(state.reason),
        focusReason: source === '' ? null : (source as DropdownFocusReason),
      });
    })
  );
  def.observe(
    [open, disabled],
    def.action('resetMenu', (run) => {
      if (!run.get(open)) {
        run.set(state.active, '');
        run.set(state.entry, '');
      }
      if (!run.get(open) || run.get(disabled)) leavePoint(run);
    })
  );
  def.expose.action('requestOpen', def.action('requestOpen', request));
  def.expose.action(
    'requestFromTrigger',
    def.action(
      'requestFromTrigger',
      (
        run,
        next: boolean,
        reason: string,
        focusReason: DropdownFocusReason,
        entry: '' | 'first' | 'last'
      ) => {
        request(run, { open: next, reason, focusReason, entry: entry === '' ? null : entry });
      }
    )
  );
  def.expose.action(
    'clearActive',
    def.action('clearActive', (run) => run.set(state.active, ''))
  );
  def.expose.action(
    '__activate',
    def.action('activateItem', (run, value: string) => run.set(state.active, value))
  );
  const attach = def.action('attachMenu', (run) => run.set(state.live, true));
  const detach = def.action('detachMenu', (run) => {
    run.set(state.live, false);
    run.set(state.unsaid, false);
  });
  def.lifecycle.onCreated(attach);
  def.lifecycle.onMounted(attach);
  def.lifecycle.onUnmounted(detach);
  return { collectionCount };
}

export function requestMenu(run: ActionContext, family: MenuFamily, request: Request) {
  try {
    return invoke<boolean>(parts(run, family, 'root')[0], 'requestOpen', request) === true;
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === 'ANATOMY_CLAIM_INVALID' || code === 'CONTEXT_DISCONNECTED') return false;
    throw error;
  }
}

export function setupMenuItem(
  def: Definition,
  menu: ActionMenu
): InteractiveCommand & { active: StateHandle<boolean> } {
  const command = setupInteractiveCommand(def, { focusableWhenDisabled: true });
  const focus = asFocusable();
  const props = def.props.define({
    value: { type: 'string', default: '', empty: 'fallback' },
    textValue: { type: 'string', default: '', empty: 'fallback' },
    closeOnCommit: { type: 'boolean', optional: true, empty: 'fallback' },
  });
  const parent = menu.context.consume(def);
  const sub = def.context.consumeOptional(menu.sub);
  const active = def.state.define<boolean>('active', { initialize: () => false });
  const open = def.derive('levelOpen', (read) => {
    const ctx = read.get(parent),
      level = read.get(sub);
    return (
      ctx.kind === 'some' &&
      (level.kind === 'some' ? level.value.open && level.value.parentOpen : ctx.value.open)
    );
  });
  focus.configure({ disabled: false, participates: open });

  collectionItem(def, menu.family, 'item', (run) => ({
    value: run.get(props.value),
    textValue: run.get(props.textValue),
    disabled: run.get(command.disabledInput),
  }));
  const a11y = asAccessible();
  a11y.role('menuitem');
  a11y.nameFromContent();
  a11y.state('disabled', command.disabled);
  def.expose.state('active', active);
  const select = def.expose.event<{ value: string; reason: DropdownFocusReason }>('select');
  def.expose.query('__subOwnerId', (read) => {
    const level = read.get(sub);
    return level.kind === 'some' ? level.value.subId : '';
  });
  const items = menu.items ?? [];
  for (let index = 0; index < items.length; index++)
    def.context.provide(items[index], (read) => ({
      active: read.get(active),
      disabled: read.get(command.disabled),
    }));
  const sync = def.action('syncItem', (run) => {
    const ctx = menu.context.read(run),
      level = run.context.tryRead(menu.sub),
      value = run.get(props.value);
    run.set(
      command.disabled,
      run.get(command.disabledInput) || ctx?.disabled === true || level?.disabled === true
    );
    run.set(
      active,
      run.get(open) && (run.get(focus.focused) || (value !== '' && value === ctx?.activeValue))
    );
  });
  def.observe([parent, sub, props.value, command.disabledInput, focus.focused], sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUpdated(sync);
  const activate = (run: ActionContext) =>
    invoke(parts(run, menu.family, 'root')[0], '__activate', run.get(props.value));
  def.observe(
    focus.focused,
    def.action('focusItem', (run) => {
      if (run.get(focus.focused) && run.get(open)) activate(run);
    })
  );
  def.event.on(
    'pointer.move',
    def.action('pointItem', (run, event: PointerFacts) => {
      if (
        run.get(open) &&
        !run.get(command.disabled) &&
        event.pointerType === 'mouse' &&
        event.pointerButtons === 'none'
      )
        run.focusSelf({ reason: 'pointer', preventScroll: true });
    })
  );
  const commit = (run: ActionContext, event?: PressCommitFacts) => {
    const ctx = menu.context.read(run);
    if (ctx === null || !run.get(open) || run.get(command.disabled)) return;
    const reason: DropdownFocusReason = (event?.key ?? '') !== '' ? 'keyboard' : 'pointer';
    if (run.get(props.value) !== '') activate(run);
    run.emit<{ value: string; reason: DropdownFocusReason }>(select, {
      value: run.get(props.value),
      reason,
    });
    const close = run.get(props.closeOnCommit);
    if (close.kind === 'present' ? close.value : ctx.closeOnItemCommit) {
      const roots = run.anatomy.order.partsOf(menu.family, 'root');
      if (roots.length > 0)
        roots.at(0).call('requestFromTrigger', false, 'item.select', reason, '');
    }
  };
  def.event.on('press.commit', def.action<[PressCommitFacts], void>('selectItem', commit));
  a11y.action(
    'activate',
    def.action('activateItem', (run) => commit(run))
  );
  return { ...command, active };
}
