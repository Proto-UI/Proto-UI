import {
  tw,
  type AnatomyPartView,
  type DefHandle,
  type RenderFn,
  type RunHandle,
} from '@proto.ui/core';
import {
  asAccessible,
  asFocusable,
  asFocusRoving,
  asFocusScope,
  asOverlay,
  asTrigger,
} from '@proto.ui/hooks';
import { useTypeaheadNavigation } from '../behaviors';
import { asTransition } from '../tools';
import {
  bindMouseMoveFocus,
  claimMenuItemPart,
  exposeMenuItemMeta,
  type MenuExtensionsEnv,
  trackMenuItemPointer,
} from './extensions-item-helpers';
import type {
  MenuExtensionFocusReason,
  MenuSubContentExposes,
  MenuSubContentProps,
  MenuSubContext,
  MenuSubExposes,
  MenuSubOpenRequest,
  MenuSubProps,
  MenuSubTriggerExposes,
  MenuSubTriggerProps,
} from './extensions-types';

export function setupMenuSub<ParentCtx extends Record<string, any>>(
  def: DefHandle<MenuSubProps, MenuSubExposes>,
  env: MenuExtensionsEnv<ParentCtx>
): RenderFn {
  const {
    slug,
    family,
    parentContext,
    panelContext,
    subFamily,
    subContext,
    isParentOpen,
    isParentDisabled,
    nextSubSequence,
    readParent,
    readPanel,
  } = env;

  const subId = `pui-${slug}-sub-${nextSubSequence()}`;
  def.anatomy.claim(family, { role: 'sub' });
  def.anatomy.claim(subFamily, { role: 'root' });
  def.props.define({
    open: { type: 'boolean', empty: 'fallback' },
    defaultOpen: { type: 'boolean', empty: 'fallback' },
    disabled: { type: 'boolean', empty: 'fallback' },
  });
  def.props.setDefaults({ defaultOpen: false, disabled: false });
  const open = def.state.bool('open', false);
  def.expose.state('open', open);
  def.expose.event('openChange', { payload: 'json' });

  let parentSubId = '';
  let lastReason: string | null = null;
  let lastFocusReason: MenuExtensionFocusReason | null = null;
  let lastEntry: 'first' | 'last' | null = null;
  let entrySeq = 0;
  let currentRun: RunHandle<MenuSubProps> | null = null;
  let published: MenuSubContext = {
    subId,
    parentSubId: '',
    open: false,
    controlled: false,
    disabled: false,
    parentOpen: false,
    requestReason: null,
    requestFocusReason: null,
    requestEntry: null,
    entrySeq: 0,
  };
  def.context.provide(subContext, published);

  (def.expose.method as (name: string, fn: () => string) => void)('__subId', () => subId);
  (def.expose.method as (name: string, fn: () => string) => void)(
    '__parentSubId',
    () => parentSubId
  );

  const effectiveParent = (run: RunHandle<MenuSubProps>) => {
    const parentCtx = readParent(run);
    const panelCtx = readPanel(run);
    const ancestorSub = run.context.tryReadAncestor(subContext);
    parentSubId = ancestorSub?.subId ?? '';
    const baseOpen = parentCtx ? isParentOpen(parentCtx, panelCtx) : false;
    const baseDisabled = parentCtx ? isParentDisabled(parentCtx) : false;
    const parentOpen = ancestorSub
      ? baseOpen && ancestorSub.open && ancestorSub.parentOpen
      : baseOpen;
    const parentDisabled = baseDisabled || !!ancestorSub?.disabled;
    return { parentOpen, parentDisabled };
  };

  const publish = (run: RunHandle<MenuSubProps>) => {
    const p = run.props.get();
    const { parentOpen, parentDisabled } = effectiveParent(run);
    const isDisabled = !!p.disabled || parentDisabled;
    const controlled = run.props.isProvided('open');
    if (!parentOpen && open.get() && !controlled) {
      open.set(false, 'reason: menu submenu parent closed');
      lastReason = 'parent.close';
      lastFocusReason = null;
      lastEntry = null;
    }
    const next: MenuSubContext = {
      subId,
      parentSubId,
      open: open.get(),
      controlled,
      disabled: isDisabled,
      parentOpen,
      requestReason: lastReason,
      requestFocusReason: lastFocusReason,
      requestEntry: lastEntry,
      entrySeq,
    };
    if (JSON.stringify(next) === JSON.stringify(published)) return;
    published = next;
    run.context.update(subContext, next);
  };

  const closeSiblingSubs = (run: RunHandle<MenuSubProps>) => {
    for (const part of run.anatomy.partsOf(family, 'sub')) {
      const getId = part.getExpose('__subId');
      const getParentId = part.getExpose('__parentSubId');
      const otherId = typeof getId === 'function' ? getId() : '';
      const otherParentId = typeof getParentId === 'function' ? getParentId() : '';
      if (!otherId || otherId === subId || otherParentId !== parentSubId) continue;
      const otherOpen = (part.getExpose('open') as { get?(): boolean } | undefined)?.get?.();
      if (otherOpen) {
        const closeFn = part.getExpose('close');
        if (typeof closeFn === 'function') closeFn('sibling.open');
      }
    }
  };

  const requestOpen = (req: MenuSubOpenRequest): boolean => {
    const run = currentRun;
    if (!run) return false;
    const p = run.props.get();
    const { parentOpen, parentDisabled } = effectiveParent(run);
    const isDisabled = !!p.disabled || parentDisabled;
    if (req.open && (isDisabled || !parentOpen)) return false;
    const alreadyOpen = open.get();
    if (req.open === alreadyOpen && !req.entry) return false;
    lastReason = req.reason;
    lastFocusReason = req.focusReason;
    lastEntry = req.open ? (req.entry ?? null) : null;
    if (req.open && req.entry) entrySeq += 1;
    if (req.open) closeSiblingSubs(run);
    if (!run.props.isProvided('open')) {
      open.set(req.open, `reason: menu submenu ${req.reason}`);
    }
    publish(run);
    if (req.open !== alreadyOpen) {
      run.expose.emit('openChange', {
        open: req.open,
        reason: req.reason,
        focusReason: req.focusReason,
      });
    }
    return true;
  };

  def.expose.method('requestOpen', requestOpen);
  def.expose.method('openSub', (reason = 'programmatic') => {
    requestOpen({ open: true, reason, focusReason: 'programmatic', entry: 'first' });
  });
  def.expose.method('close', (reason = 'programmatic') => {
    requestOpen({ open: false, reason, focusReason: 'programmatic', entry: null });
  });
  def.expose.method('toggle', (reason = 'programmatic') => {
    requestOpen({
      open: !open.get(),
      reason,
      focusReason: 'programmatic',
      entry: !open.get() ? 'first' : null,
    });
  });

  const sync = (run: RunHandle<MenuSubProps>, initial = false) => {
    currentRun = run;
    const p = run.props.get();
    if (initial || run.props.isProvided('open')) {
      open.set(
        run.props.isProvided('open') ? !!p.open : !!p.defaultOpen,
        'reason: menu submenu owner open'
      );
    }
    publish(run);
  };

  def.context.subscribe(parentContext, (run) => sync(run));
  if (panelContext) def.context.trySubscribe(panelContext, (run) => sync(run));
  def.context.trySubscribeAncestor(subContext, (run) => sync(run));
  def.lifecycle.onCreated((run) => sync(run, true));
  def.lifecycle.onMounted((run) => sync(run));
  def.lifecycle.onUnmounted(() => {
    currentRun = null;
  });
  def.props.watchAll((run) => sync(run));
  return (renderer) => [renderer.r.slot()];
}

export function setupMenuSubTrigger<ParentCtx extends Record<string, any>>(
  def: DefHandle<MenuSubTriggerProps, MenuSubTriggerExposes>,
  env: MenuExtensionsEnv<ParentCtx>
): void {
  const {
    slug,
    parentContext,
    panelContext,
    subFamily,
    subContext,
    focusableWhenDisabled,
    parentHandlesSubmenuArrowRight,
    readSub,
    requestSubOpen,
  } = env;

  claimMenuItemPart(def, env);
  def.anatomy.claim(subFamily, { role: 'trigger' });
  asTrigger();
  def.props.define({
    value: { type: 'string', empty: 'fallback' },
    textValue: { type: 'string', empty: 'fallback' },
    disabled: { type: 'boolean', empty: 'fallback' },
  });
  def.props.setDefaults({ value: '', textValue: '', disabled: false });
  const focus = asFocusable<MenuSubTriggerProps>();
  focus.configure({ disabled: false });
  const expanded = def.state.bool('expanded', false);
  const disabled = def.state.bool('disabled', false);
  const hasPopup = def.state.string('hasPopup', 'menu');
  const controls = def.state.string('controls', '');
  const accessible = asAccessible();
  accessible.role('menuitem');
  accessible.nameFromContent();
  accessible.state('disabled', disabled);
  accessible.state('expanded', expanded);
  accessible.state('hasPopup', hasPopup);
  accessible.relation('controls', { target: controls });
  def.expose.state('expanded', expanded);
  def.expose.state('disabled', disabled);
  def.expose.state('focused', focus.focused);
  def.expose.state('focusVisible', focus.focusVisible);
  const pointer = trackMenuItemPointer(def);
  def.expose.method('focusSelf', (options) => {
    if (focusableWhenDisabled || !disabled.get()) focus.focusSelf(options);
  });

  let currentRun: RunHandle<MenuSubTriggerProps> | null = null;
  exposeMenuItemMeta(def, env, {
    getRun: () => currentRun,
    isDisabled: () => disabled.get(),
    isSubTrigger: true,
  });
  if (parentHandlesSubmenuArrowRight) {
    (def.expose.method as (name: string, fn: () => void) => void)('__enterSubmenu', () => {
      if (currentRun && focus.focused.get() && !disabled.get())
        requestSubOpen(currentRun, true, 'arrow-right', 'keyboard', 'first');
    });
  }

  const sync = (run: RunHandle<MenuSubTriggerProps>) => {
    currentRun = run;
    const p = run.props.get();
    const subCtx = readSub(run);
    const isDisabled = !!p.disabled || !!subCtx?.disabled;
    disabled.set(isDisabled, 'reason: menu sub trigger disabled');
    expanded.set(!!(subCtx?.open && subCtx.parentOpen), 'reason: menu sub trigger expanded');
    controls.set(subCtx ? `${subCtx.subId}-content` : '', 'reason: menu sub trigger controls');
    focus.setDisabled(focusableWhenDisabled ? false : isDisabled);
    focus.setNavParticipation(subCtx?.parentOpen ? 'auto' : 'none');
    pointer.sync(!!subCtx?.parentOpen && !isDisabled);
  };

  def.context.subscribe(parentContext, sync);
  if (panelContext) def.context.trySubscribe(panelContext, sync);
  def.context.trySubscribe(subContext, sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(sync);
  def.lifecycle.onUnmounted(() => {
    currentRun = null;
  });
  def.props.watchAll(sync);

  def.event.on('press.commit', (run, ev) => {
    if (disabled.get()) return;
    const reason: MenuExtensionFocusReason = ev?.key ? 'keyboard' : 'pointer';
    requestSubOpen(run, true, 'trigger', reason, 'first');
  });
  def.event.on('pointer.enter', (run) => {
    if (disabled.get()) return;
    const subCtx = readSub(run);
    if (!subCtx?.parentOpen) return;
    requestSubOpen(run, true, 'pointer', 'pointer', null);
  });
  bindMouseMoveFocus(def, focus, (run) => !disabled.get() && !!readSub(run)?.parentOpen);
  def.event.onGlobal('key.down', (run, event) => {
    if (!focus.focused.get() || disabled.get()) return;
    if (event.key === ' ') {
      event.control.requestDefaultActionPrevention({
        reason: `${slug}.sub-trigger-space`,
        source: `base-${slug}-sub-trigger`,
      });
    }
    if (event.key === 'ArrowRight' && !parentHandlesSubmenuArrowRight) {
      event.control.requestDefaultActionPrevention({
        reason: `${slug}.sub-trigger-open`,
        source: `base-${slug}-sub-trigger`,
      });
      requestSubOpen(run, true, 'arrow-right', 'keyboard', 'first');
    }
  });
}

export function setupMenuSubContent<ParentCtx extends Record<string, any>>(
  def: DefHandle<MenuSubContentProps, MenuSubContentExposes>,
  env: MenuExtensionsEnv<ParentCtx>
): void {
  const {
    slug,
    family,
    subFamily,
    subContext,
    parentHandlesSubmenuArrowLeft,
    readSub,
    requestSubOpen,
  } = env;

  def.anatomy.claim(family, { role: 'subContent' });
  def.anatomy.claim(subFamily, { role: 'content' });
  def.props.define({
    side: { type: 'enum', empty: 'fallback', options: ['top', 'right', 'bottom', 'left'] },
    align: { type: 'enum', empty: 'fallback', options: ['start', 'center', 'end'] },
    sideOffset: { type: 'number', empty: 'fallback' },
    alignOffset: { type: 'number', empty: 'fallback' },
    avoidCollisions: { type: 'boolean', empty: 'fallback' },
    collisionPadding: { type: 'number', empty: 'fallback' },
  });
  def.props.setDefaults({
    side: 'right',
    align: 'start',
    sideOffset: 4,
    alignOffset: 0,
    avoidCollisions: true,
    collisionPadding: 0,
  });
  const contentId = def.state.string('subContentId', '');
  const orientation = def.state.string('subOrientation', 'vertical');
  const open = def.state.bool('open', false);
  const accessible = asAccessible();
  accessible.id(contentId);
  accessible.role('menu');
  accessible.state('orientation', orientation);
  def.expose.state('open', open);

  const focusScope = asFocusScope<MenuSubContentProps>();
  focusScope.configure({ entry: 'manual', restore: 'none' });
  const focusRoving = asFocusRoving<MenuSubContentProps>();
  focusRoving.configure({
    navigation: 'arrow',
    orientation: 'vertical',
    entry: 'manual',
    loop: true,
  });
  def.expose.method('focusFirst', () =>
    focusRoving.focusFirst({ defer: true, preventScroll: true })
  );
  def.expose.method('focusLast', () => focusRoving.focusLast({ defer: true, preventScroll: true }));
  def.expose.method('focusNext', () => focusRoving.focusNext());
  def.expose.method('focusPrev', () => focusRoving.focusPrev());

  const overlay = asOverlay<MenuSubContentProps>();
  overlay.configure({
    closeOnEscape: true,
    closeOnOutsidePress: false,
    closeOnFocusOutside: false,
    // A SubContent never samples pointer presses of its own. Entering the
    // Boundary stack without observing would make it the outside-press owner
    // and silently swallow every genuine outside press while a Submenu is
    // open, so the parent menu could not dismiss. The parent Content boundary
    // already classifies portaled SubContent presses as inside through linked
    // proto parents, so it stays the owner and its close cascades here.
    boundaryStack: false,
    restore: 'none',
    entry: 'manual',
    placement: 'right',
    align: 'start',
    sideOffset: 4,
    alignOffset: 0,
    anchored: true,
    strategy: 'fixed',
    avoidCollisions: true,
    collisionBoundary: 'clippingAncestors',
    collisionPadding: 0,
    portal: true,
    modal: false,
    layerRole: `${slug}-sub-content`,
  });
  const transition = asTransition();
  transition.configure({ enterDuration: 0, leaveDuration: 0 });

  let logicalRun: RunHandle<MenuSubContentProps> | null = null;
  let mountedRun: RunHandle<MenuSubContentProps> | null = null;
  let currentSub: MenuSubContext | null = null;
  let lastHandledEntrySeq = 0;
  let cancelEntryReconcile: (() => void) | null = null;
  const retireEntryReconcile = () => {
    cancelEntryReconcile?.();
    cancelEntryReconcile = null;
  };

  (def.expose.method as (name: string, fn: () => string) => void)(
    '__subId',
    () => currentSub?.subId ?? ''
  );
  (def.expose.method as (name: string, fn: () => boolean) => void)('__closeFromArrowLeft', () => {
    const run = mountedRun;
    if (!run || !open.get()) return false;
    return requestSubOpen(run, false, 'arrow-left', 'keyboard');
  });

  const isDescendantSub = (
    run: RunHandle<MenuSubContentProps>,
    candidateSubId: string,
    ancestorSubId: string
  ): boolean => {
    if (!candidateSubId || !ancestorSubId) return false;
    if (candidateSubId === ancestorSubId) return true;
    const parentById = new Map<string, string>();
    for (const part of run.anatomy.partsOf(family, 'sub')) {
      const getId = part.getExpose('__subId');
      const getParentId = part.getExpose('__parentSubId');
      const id = typeof getId === 'function' ? getId() : '';
      if (id) parentById.set(id, typeof getParentId === 'function' ? getParentId() : '');
    }
    const seen = new Set<string>();
    let cursor = candidateSubId;
    while (cursor && !seen.has(cursor)) {
      if (cursor === ancestorSubId) return true;
      seen.add(cursor);
      cursor = parentById.get(cursor) ?? '';
    }
    return false;
  };

  const getOwnedItems = (run: RunHandle<MenuSubContentProps>) => {
    const subId = currentSub?.subId ?? '';
    if (!subId) return [];
    return run.anatomy.order.partsOf(family, 'item').flatMap((part) => {
      const ownerGetter = part.getExpose('__subOwnerId');
      const ownerId = typeof ownerGetter === 'function' ? ownerGetter() : '';
      if (ownerId !== subId) return [];
      const focusedState = part.getExpose('focused') as { get?(): boolean } | undefined;
      const disabledState = part.getExpose('disabled') as { get?(): boolean } | undefined;
      const menuMetaGetter = part.getExpose('__menuItem');
      const menuMeta = typeof menuMetaGetter === 'function' ? menuMetaGetter() : null;
      const colGetter = part.getExpose('getCollectionItem');
      const colMeta = typeof colGetter === 'function' ? colGetter() : null;
      const text = String(
        (menuMeta as { text?: string } | null)?.text ||
          (colMeta as { textValue?: string; value?: string } | null)?.textValue ||
          (colMeta as { value?: string } | null)?.value ||
          ''
      );
      const focusSelf = part.getExpose('focusSelf') as
        | ((options?: { reason?: MenuExtensionFocusReason }) => void)
        | null;
      return [
        {
          part,
          focused: !!focusedState?.get?.(),
          disabled: !!disabledState?.get?.(),
          text,
          focusSelf,
        },
      ];
    });
  };

  useTypeaheadNavigation({
    isEnabled: (run) => open.get() && getOwnedItems(run).some((entry) => entry.focused),
    getEntries: (run) => getOwnedItems(run).filter((entry) => !entry.disabled && !!entry.focusSelf),
    getCurrentIndex: (_run, entries) => entries.findIndex((entry) => entry.focused),
    getText: (entry) => entry.text,
    onMatch: (_run, entry) => entry.focusSelf?.({ reason: 'keyboard' }),
  });

  const focusSubTrigger = (run: RunHandle<MenuSubContentProps>) => {
    const trigger = run.anatomy.partsOf(subFamily, 'trigger')[0];
    const focusSelf = trigger?.getExpose('focusSelf');
    if (typeof focusSelf === 'function') focusSelf({ reason: 'keyboard' });
  };

  const syncPosition = (run: RunHandle<MenuSubContentProps>) => {
    const p = run.props.get();
    overlay.updatePosition({
      placement: p.side ?? 'right',
      align: p.align ?? 'start',
      sideOffset: p.sideOffset ?? 4,
      alignOffset: p.alignOffset ?? 0,
      avoidCollisions: p.avoidCollisions !== false,
      collisionPadding: p.collisionPadding ?? 0,
      strategy: 'fixed',
      collisionBoundary: 'clippingAncestors',
    });
  };

  const updateOpen = (run: RunHandle<MenuSubContentProps>, ctx: MenuSubContext | null) => {
    const wasOpen = open.get();
    currentSub = ctx;
    contentId.set(ctx ? `${ctx.subId}-content` : '', 'reason: menu sub content id');
    const nextOpen = !!(ctx?.open && ctx.parentOpen && !ctx.disabled);
    open.set(nextOpen, 'reason: menu sub content open');
    if (nextOpen) {
      overlay.openOverlay('submenu.open');
      if (!wasOpen) {
        focusScope.activate({ reason: ctx?.requestFocusReason ?? 'programmatic' });
      }
      if (ctx && ctx.requestEntry && ctx.entrySeq !== lastHandledEntrySeq) {
        lastHandledEntrySeq = ctx.entrySeq;
        const entrySeq = ctx.entrySeq;
        const entryLast = ctx.requestEntry === 'last';
        const entryReason = ctx.requestFocusReason ?? 'keyboard';
        const requestEntryFocus = () => {
          const options = { defer: true, preventScroll: true, reason: entryReason };
          if (entryLast) focusRoving.focusLast(options);
          else focusRoving.focusFirst(options);
        };
        requestEntryFocus();
        // The portaled sub content can be relocated while the overlay finishes its
        // resource pass, which drops the focus applied above. Re-request entry focus
        // after that reconciliation, unless keyboard navigation already moved focus
        // inside this sub content.
        retireEntryReconcile();
        try {
          cancelEntryReconcile = overlay.afterViewReconciled(() => {
            cancelEntryReconcile = null;
            if (!open.get() || currentSub?.entrySeq !== entrySeq) return;
            if (getOwnedItems(run).some((entry) => entry.focused)) return;
            requestEntryFocus();
          });
        } catch {
          // Overlay cannot schedule the reconciliation callback from this scope; the
          // immediate deferred request above already stands.
        }
      }
      return;
    }
    retireEntryReconcile();
    if (wasOpen) focusScope.deactivate({ reason: ctx?.requestFocusReason ?? 'programmatic' });
    overlay.close('submenu.close');
    if (wasOpen && (ctx?.requestReason === 'escape' || ctx?.requestReason === 'arrow-left')) {
      focusSubTrigger(run);
    }
  };

  def.context.trySubscribe(subContext, (run, next) => updateOpen(run, next));
  def.lifecycle.onCreated((run) => {
    logicalRun = run;
    syncPosition(run);
    updateOpen(run, readSub(run));
  });
  // C-LIFECYCLE-0002-I: bind presence after onCreated has synced initial open
  // from submenu context so initially open transitions do not receive a
  // spurious initial leave() before opening.
  overlay.bindPresence({
    enter: transition.controls.enter,
    leave: transition.controls.leave,
    present: transition.isPresent,
  });
  const syncTriggerAnchor = (trigger: AnatomyPartView | null) => {
    if (trigger) overlay.registerAnchorPart(trigger);
    else overlay.registerAnchor(null);
  };
  def.anatomy.subscribeParts(subFamily, 'trigger', (_run, parts) => {
    syncTriggerAnchor(parts[0] ?? null);
  });
  def.lifecycle.onMounted((run) => {
    logicalRun = run;
    mountedRun = run;
    syncTriggerAnchor(run.anatomy.partsOf(subFamily, 'trigger')[0] ?? null);
    syncPosition(run);
    updateOpen(run, readSub(run));
  });
  def.lifecycle.onUnmounted(() => {
    mountedRun = null;
    retireEntryReconcile();
  });
  def.lifecycle.onBeforeDispose(() => {
    logicalRun = null;
    mountedRun = null;
    currentSub = null;
    retireEntryReconcile();
  });
  def.props.watch(
    ['side', 'align', 'sideOffset', 'alignOffset', 'avoidCollisions', 'collisionPadding'],
    syncPosition
  );

  overlay.open.watch((_run, event) => {
    if (event.type !== 'next' || event.next || event.reason !== 'escape') return;
    const run = logicalRun;
    const expectedSubId = currentSub?.subId;
    if (!run || !expectedSubId || !open.get() || overlay.isOpen()) return;
    const ctx = readSub(run);
    if (!ctx?.open || ctx.subId !== expectedSubId) return;
    requestSubOpen(run, false, 'escape', 'keyboard');
    if (logicalRun !== run) return;
    const latest = readSub(run);
    if (latest?.subId === expectedSubId && latest.open && open.get())
      overlay.openOverlay('controlled.sync');
  });

  if (!parentHandlesSubmenuArrowLeft) {
    def.event.onGlobal('key.down', (run, event) => {
      if (mountedRun !== run || !open.get() || event.key !== 'ArrowLeft') return;
      // Only the outermost open submenu handles ArrowLeft and delegates to the
      // focused item's owning subContent so bottom-up listener registration
      // cannot cascade-close ancestor submenus on the same keypress.
      if (currentSub?.parentSubId) return;
      const focusedPart = run.anatomy.order.partsOf(family, 'item').find((part) => {
        const focusedState = part.getExpose('focused') as { get?(): boolean } | undefined;
        return !!focusedState?.get?.();
      });
      if (!focusedPart) return;
      const ownerGetter = focusedPart.getExpose('__subOwnerId');
      const ownerSubId = typeof ownerGetter === 'function' ? ownerGetter() : '';
      if (!ownerSubId || !isDescendantSub(run, ownerSubId, currentSub?.subId ?? '')) return;
      const ownerSubContent = run.anatomy.partsOf(family, 'subContent').find((part) => {
        const getId = part.getExpose('__subId');
        return typeof getId === 'function' && getId() === ownerSubId;
      });
      const ownerOpen = (
        ownerSubContent?.getExpose('open') as { get?(): boolean } | undefined
      )?.get?.();
      const closeFromArrowLeft = ownerSubContent?.getExpose('__closeFromArrowLeft');
      if (!ownerOpen || typeof closeFromArrowLeft !== 'function') return;
      event.control.requestDefaultActionPrevention({
        reason: `${slug}.sub-content-close`,
        source: `base-${slug}-sub-content`,
      });
      closeFromArrowLeft();
    });
  }

  def.rule({
    when: (w) => w.state(transition.isPresent).eq(false),
    intent: (i) => i.feedback.style.use(tw('hidden')),
  });
}
