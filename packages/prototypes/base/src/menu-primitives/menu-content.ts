import {
  asAccessible,
  type ActionContext,
  type Definition,
  type DismissReason,
  type FocusRoving,
  type KeyFacts,
  type OverlayViewHandle,
  type ReadHandle,
} from '@proto.ui/core/authoring';
import { createBehaviorInstaller } from '../behaviors/behavior-installer';
import { useTypeaheadNavigation } from '../behaviors/use-typeahead-navigation';
import { menuPresence, type MenuPresence } from './menu-presence';
import { requestMenu, type ActionMenu, type MenuFacts } from './action-menu';
import { focused, invoke, parts, restoreTrigger, type MenuFamily } from './parts';

// 旧包装层按 asTransition 读取本面板的过渡捕获，原生调用保留声明句柄。
const installTransition = createBehaviorInstaller<MenuPresence>(
  'asTransition',
  (captured, installed) => ({
    ...installed,
    transitionState: captured.getState?.('transitionState'),
    isPresent: captured.getState?.('isPresent'),
  })
);

export function menuPanel(
  def: Definition,
  family: MenuFamily,
  open: ReadHandle<boolean>,
  options: {
    side: 'bottom' | 'right';
    align: 'center' | 'start';
    offset: number;
    dismiss: (run: ActionContext, reason: DismissReason) => void;
    outside: boolean;
    point?: { x: ReadHandle<number>; y: ReadHandle<number>; atPoint: ReadHandle<boolean> };
  }
): { roving: FocusRoving; overlay: OverlayViewHandle; presence: MenuPresence } {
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
    loop: false,
  });
  def.expose.action(
    'focusFirst',
    def.action('focusFirst', () => roving.focusFirst({ defer: true, preventScroll: true }))
  );
  def.expose.action(
    'focusLast',
    def.action('focusLast', () => roving.focusLast({ defer: true, preventScroll: true }))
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
  const presence = installTransition((owner) => menuPresence(owner, open));
  return { roving, overlay, presence };
}

export function setupMenuContent(
  def: Definition,
  menu: ActionMenu
): { open: ReadHandle<boolean>; asTransition: MenuPresence } {
  def.anatomy.claim(menu.family, { role: 'content' });
  const parent = menu.context.consume(def);
  const open = def.state.define<boolean>('open', {
    initialize: (read) => {
      const ctx = read.get(parent);
      return ctx.kind === 'some' && ctx.value.open;
    },
  });
  def.expose.state('open', open);
  const id = def.derive('contentId', (read) => {
    const ctx = read.get(parent);
    return ctx.kind === 'some' ? menu.contentId(ctx.value.rootId) : '';
  });
  asAccessible().id(id);
  const dismiss = (run: ActionContext, reason: string) => {
    const ctx = menu.context.read(run);
    if (ctx?.open === true && !ctx.disabled)
      requestMenu(run, menu.family, {
        open: false,
        reason,
        focusReason: reason === 'outside.press' ? 'pointer' : 'keyboard',
      });
  };
  // The panel keeps its place while it leaves, though the root has given the point up by then.
  const point = {
    x: def.state.define<number>('pointX', { initialize: () => 0 }),
    y: def.state.define<number>('pointY', { initialize: () => 0 }),
    atPoint: def.state.define<boolean>('atPoint', { initialize: () => false }),
  };
  const { roving, presence } = menuPanel(def, menu.family, open, {
    side: 'bottom',
    align: menu.trigger !== undefined ? 'center' : 'start',
    offset: menu.trigger !== undefined ? 4 : 0,
    dismiss,
    outside: true,
    point: menu.trigger === undefined ? point : undefined,
  });
  const rows = (run: ActionContext) =>
    parts(run, menu.family, 'item').filter(
      (part) => (invoke<string>(part, '__subOwnerId') ?? '') === ''
    );
  const entries = (run: ActionContext) =>
    rows(run).map((part) => ({
      part,
      meta: invoke<{ value: string; textValue: string }>(part, 'getCollectionItem'),
    }));
  useTypeaheadNavigation({
    isEnabled: (run) =>
      run.get(open) && menu.context.read(run)?.disabled !== true && rows(run).some(focused),
    getEntries: entries,
    getCurrentIndex: (_run, items) => items.findIndex((item) => focused(item.part)),
    getText: ({ meta }) =>
      meta === undefined ? '' : meta.textValue === '' ? meta.value : meta.textValue,
    onMatch: (_run, item) => invoke(item.part, 'focusSelf', { reason: 'keyboard' }),
  });
  function enter(run: ActionContext, ctx: MenuFacts) {
    const entry = ctx.requestEntry ?? ctx.openEntry;
    const options = {
      reason: ctx.requestFocusReason ?? 'programmatic',
      defer: true,
      preventScroll: true,
    } as const;
    if (entry === 'last') return roving.focusLast(options);
    const value =
      entry === 'value-or-first'
        ? ctx.openEntryValue
        : entry === 'active-or-first'
          ? ctx.activeValue
          : '';
    const row = value === '' ? undefined : entries(run).find((item) => item.meta?.value === value);
    if (row !== undefined) invoke(row.part, 'focusSelf', options);
    else roving.focusFirst(options);
  }
  let version = -1;
  let handBack: MenuFacts['requestFocusReason'] = null;
  const sync = (run: ActionContext, mount = false) => {
    const ctx = menu.context.read(run);
    const wasOpen = run.get(open);
    run.set(open, ctx?.open === true);
    if (ctx === null) return;
    const changed = version !== (ctx.pointVersion ?? 0);
    version = ctx.pointVersion ?? 0;
    if (ctx.open) {
      run.set(point.x, ctx.x ?? 0);
      run.set(point.y, ctx.y ?? 0);
      run.set(point.atPoint, ctx.atPoint === true && !ctx.disabled);
      if (!ctx.disabled && (mount || !wasOpen || changed)) enter(run, ctx);
    } else if (
      wasOpen &&
      (ctx.requestReason === 'escape' ||
        (ctx.requestReason === 'item.select' && parts(run, menu.family, 'item').some(focused)))
    ) {
      handBack = ctx.requestFocusReason ?? 'programmatic';
    }
  };
  // 等面板提交关闭并停用焦点范围后，再把焦点交还给触发器。
  def.observe(
    open,
    def.action('restoreTrigger', (run) => {
      const reason = handBack;
      handBack = null;
      if (reason !== null && !run.get(open)) restoreTrigger(run, menu.family, reason);
    })
  );
  def.observe(
    parent,
    def.action('syncContent', (run) => sync(run))
  );
  def.lifecycle.onMounted(def.action('mountContent', (run) => sync(run, true)));
  def.event.onGlobal(
    'key.down',
    def.action('tab', (run, event: KeyFacts) => {
      if (event.key === 'Tab' && run.get(open) && parts(run, menu.family, 'item').some(focused))
        dismiss(run, 'tab');
    })
  );
  return { open, asTransition: presence };
}
