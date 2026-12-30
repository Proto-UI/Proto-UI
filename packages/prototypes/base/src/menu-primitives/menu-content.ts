import {
  asAccessible,
  defineAsHook,
  definePrototype,
  tw,
  type ActionContext,
  type Definition,
  type DismissReason,
  type FocusRoving,
  type KeyFacts,
  type OverlayViewHandle,
  type ReadHandle,
} from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { useTypeaheadNavigation } from '../behaviors/use-typeahead-navigation';
import { menuPresence, type MenuPresence } from './menu-presence';
import { requestMenu, type ActionMenu, type MenuFacts } from './action-menu';
import { focused, invoke, parts, restoreTrigger, type MenuFamily } from './parts';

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
  });
  def.view.boundary({
    closeOnEscape: true,
    closeOnOutsidePress: options.outside,
    onDismiss: def.action('dismiss', options.dismiss),
  });
  def.view.focusScope({ entry: 'manual', restore: 'none' });
  const presence = defineAsHook<MenuPresence>({
    name: 'asTransition',
    setup: (owner) => menuPresence(owner, open),
    projectHandle(captured, installed) {
      return {
        ...installed,
        transitionState: captured.getState?.('transitionState'),
        isPresent: captured.getState?.('isPresent'),
      };
    },
  })();
  return { roving, overlay, presence };
}

function setupMenuContent(def: Definition, menu: ActionMenu) {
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
  const { roving, overlay, presence } = menuPanel(def, menu.family, open, {
    side: 'bottom',
    align: menu.trigger !== undefined ? 'center' : 'start',
    offset: menu.trigger !== undefined ? 4 : 0,
    dismiss,
    outside: true,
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
  const sync = (run: ActionContext, mount = false) => {
    const ctx = menu.context.read(run);
    const wasOpen = run.get(open);
    run.set(open, ctx?.open === true);
    if (ctx === null) return;
    const changed = version !== (ctx.inputAnchorVersion ?? 0);
    version = ctx.inputAnchorVersion ?? 0;
    if (ctx.open) {
      if (menu.trigger === undefined)
        overlay.registerInputAnchor(
          ctx.disabled
            ? null
            : (invoke<object>(parts(run, menu.family, 'root')[0], '__getInputAnchor') ?? null)
        );
      if (!ctx.disabled && (mount || !wasOpen || changed)) enter(run, ctx);
    } else if (
      wasOpen &&
      (ctx.requestReason === 'escape' ||
        (ctx.requestReason === 'item.select' && parts(run, menu.family, 'item').some(focused)))
    ) {
      restoreTrigger(run, menu.family, ctx.requestFocusReason ?? 'programmatic');
    }
  };
  def.observe(
    parent,
    def.action('syncContent', (run) => sync(run))
  );
  def.lifecycle.onMounted(def.action('mountContent', (run) => sync(run, true)));
  if (menu.trigger === undefined) {
    def.observe(
      presence.presentHandle,
      def.action('releaseInput', (run) => {
        if (!run.get(presence.presentHandle) && !run.get(open)) overlay.registerInputAnchor(null);
      })
    );
    def.lifecycle.onUnmounted(
      def.action('unmountContent', () => overlay.registerInputAnchor(null))
    );
  }
  def.event.onGlobal(
    'key.down',
    def.action('tab', (run, event: KeyFacts) => {
      if (event.key === 'Tab' && run.get(open) && parts(run, menu.family, 'item').some(focused))
        dismiss(run, 'tab');
    })
  );
  return { open, asTransition: presence };
}

export function contentPart<P extends object, E, C, H>(slug: string, menu: ActionMenu) {
  const hook = defineAsHook({
    name: `as-${slug}-content`,
    setup: (def) => setupMenuContent(def, menu),
  });
  const prototype = definePrototype({
    name: `base-${slug}-content`,
    setup() {
      hook();
      return (r) => r.el('div', { style: tw('absolute z-40') }, [r.slot()]);
    },
  });
  return {
    hook: hook as unknown as AsHookCaller<P, E, C, H>,
    prototype: prototype as Prototype<P, E>,
  };
}
