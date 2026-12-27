import {
  createAnatomyFamily,
  createContextKey,
  defineAsHook,
  definePrototype,
  tw,
  type DefHandle,
  type RunHandle,
  type NativeLinkNavigate,
  type AnatomyPartView,
} from '@proto.ui/core';
import {
  asAccessible,
  asBoundary,
  asCollection,
  asCollectionItem,
  asFocusable,
  asFocusRoving,
  asOverlay,
  asNativeLink,
  asTrigger,
} from '@proto.ui/hooks';
import { asTransition } from '../tools';
import { declareNativeLink } from '@proto.ui/module-native-link';
import { useTypeaheadNavigation } from '../behaviors';
import { createMenuExtensions } from './extensions';
import { trackMenuItemPointer } from './extensions-item-helpers';
import type * as T from './types';
type Context = { id: string; value: string; current: string; disabled: boolean };
let nextId = 0;
export function createMenuFamily(slug: string, navigation: boolean) {
  const family = createAnatomyFamily('base-' + slug, {
    roles: {
      root: { cardinality: { min: 1, max: 1 } },
      trigger: { cardinality: { min: 1, max: '*' } },
      content: { cardinality: { min: 0, max: '*' } },
      item: { cardinality: { min: 0, max: '*' } },
      group: { cardinality: { min: 0, max: '*' } },
      label: { cardinality: { min: 0, max: '*' } },
      separator: { cardinality: { min: 0, max: '*' } },
      radioGroup: { cardinality: { min: 0, max: '*' } },
      sub: { cardinality: { min: 0, max: '*' } },
      subTrigger: { cardinality: { min: 0, max: '*' } },
      subContent: { cardinality: { min: 0, max: '*' } },
    },
    relations: [
      { kind: 'contains', parent: 'root', child: 'trigger' },
      { kind: 'contains', parent: 'root', child: 'content' },
      { kind: 'contains', parent: 'content', child: 'item' },
      { kind: 'contains', parent: 'content', child: 'group' },
      { kind: 'contains', parent: 'group', child: 'label' },
      { kind: 'contains', parent: 'content', child: 'separator' },
      { kind: 'contains', parent: 'content', child: 'radioGroup' },
      { kind: 'contains', parent: 'content', child: 'sub' },
      { kind: 'contains', parent: 'sub', child: 'subContent' },
    ],
  });
  const context = createContextKey<Context>('base-' + slug),
    contentContext = createContextKey<{ value: string; open: boolean }>(
      'base-' + slug + '-content'
    );
  const invoke = (run: RunHandle<any>, method: string, ...args: unknown[]): any => {
    try {
      const fn = run.anatomy.partsOf(family, 'root')[0]?.getExpose(method);
      return typeof fn === 'function' ? fn(...args) : false;
    } catch (e) {
      if (
        ['CONTEXT_DISCONNECTED', 'ANATOMY_CLAIM_INVALID'].includes(
          (e as { code?: string }).code ?? ''
        )
      )
        return false;
      throw e;
    }
  };
  const extensions = createMenuExtensions({
    slug,
    family,
    parentContext: context,
    panelContext: contentContext,
    isParentOpen: (ctx, panel) => !ctx.disabled && !!panel?.open,
    isParentDisabled: (ctx) => ctx.disabled,
    requestParentClose: (run) => {
      invoke(run, 'close');
    },
    useParentCollection: false,
    focusableWhenDisabled: false,
    parentHandlesSubmenuArrowRight: !navigation,
    parentHandlesSubmenuArrowLeft: !navigation,
  });
  const readTrigger = (part: AnatomyPartView) => {
    const raw = part.getExpose('__collectionItem');
    const data = typeof raw === 'function' ? raw() : raw;
    return data && typeof data === 'object' && typeof (data as any).id === 'string'
      ? { part, data: data as { id: string; value: string; disabled: boolean } }
      : null;
  };
  const triggers = (run: RunHandle<any>) =>
    run.anatomy.order.partsOf(family, 'trigger').flatMap((part) => {
      const entry = readTrigger(part);
      return entry ? [entry] : [];
    });
  const contentId = (id: string, value: string) => id + '-content-' + encodeURIComponent(value);
  function rootSetup(def: DefHandle<T.MenuRootProps, T.MenuRootExposes>) {
    def.anatomy.claim(family, { role: 'root' });
    asCollection().configure({ family, itemRole: 'trigger' });
    const roving = asFocusRoving<T.MenuRootProps>();
    roving.configure({
      navigation: 'arrow',
      orientation: 'horizontal',
      loop: true,
      entry: 'first',
    });
    def.props.define({
      value: { type: 'string', empty: 'fallback' },
      defaultValue: { type: 'string', empty: 'fallback' },
      disabled: { type: 'boolean', empty: 'fallback' },
      loop: { type: 'boolean', empty: 'fallback' },
      a11yLabel: { type: 'string', empty: 'fallback' },
    });
    def.props.setDefaults({ defaultValue: '', disabled: false, loop: true, a11yLabel: '' });
    const value = def.state.string('value', ''),
      disabled = def.state.bool('disabled', false),
      label = def.state.string('label', '');
    def.expose.state('value', value);
    def.expose.event('valueChange', { payload: 'json' });
    const a11y = asAccessible();
    a11y.role(navigation ? 'navigation' : 'menubar');
    a11y.name(label);
    a11y.state('disabled', disabled);
    const id = 'pui-' + slug + '-' + ++nextId;
    let current = '';
    let runNow: RunHandle<T.MenuRootProps> | null = null;
    let viewEpoch = 0;
    let published: Context = { id, value: '', current, disabled: false };
    def.context.provide(context, published);
    const publish = (run: RunHandle<T.MenuRootProps>) => {
      const enabled = triggers(run).filter((t) => !t.data.disabled);
      if (!enabled.some((t) => t.data.id === current))
        current =
          enabled.find((t) => t.data.value === value.get())?.data.id ?? enabled[0]?.data.id ?? '';
      const next = { id, value: value.get(), current, disabled: disabled.get() };
      if (JSON.stringify(next) === JSON.stringify(published)) return;
      published = next;
      run.context.update(context, next);
    };
    let requestRevision = 0;
    const request = (next: string, reason = 'programmatic') => {
      const run = runNow;
      if (!run || disabled.get() || next === value.get()) return false;
      const epoch = viewEpoch;
      const matches = triggers(run).filter((t) => t.data.value === next);
      if (next && (matches.length !== 1 || matches[0].data.disabled)) return false;
      // Record the actual intent before notifying synchronous owner callbacks.
      // Rejected controlled requests still count; distinct later requests remain valid.
      const revision = ++requestRevision;
      if (!run.props.isProvided('value')) value.set(next, 'reason: menu active value request');
      if (runNow !== run || viewEpoch !== epoch || requestRevision !== revision) return true;
      publish(run);
      if (runNow !== run || viewEpoch !== epoch || requestRevision !== revision) return true;
      run.expose.emit('valueChange', { value: next, reason });
      return true;
    };
    def.expose.method('requestValue', request);
    def.expose.method('close', () => {
      request('', 'dismiss');
    });
    def.expose.method('__current', (id) => {
      if (runNow) {
        current = id;
        publish(runNow);
      }
    });
    def.expose.method('__refresh', () => {
      const run = runNow;
      if (!run) return;
      publish(run);
      if (runNow !== run) return;
      for (const part of run.anatomy.partsOf(family, 'content')) {
        const syncAnchor = part.getExpose('__syncAnchor');
        if (typeof syncAnchor === 'function') syncAnchor();
      }
    });
    def.expose.method('__navigate', (direction) => {
      const run = runNow;
      if (!run || disabled.get()) return;
      const epoch = viewEpoch;
      const enabled = triggers(run).filter((t) => !t.data.disabled);
      if (!enabled.length) return;
      // Content navigation starts from its open owner, not an earlier stale
      // roving member left by initial registration or a rejected request.
      const openIndex = enabled.findIndex((t) => t.data.value === value.get());
      const index = openIndex >= 0 ? openIndex : enabled.findIndex((t) => t.data.id === current);
      let i = index + direction;
      i =
        run.props.get().loop === false
          ? Math.max(0, Math.min(enabled.length - 1, i))
          : (i + enabled.length) % enabled.length;
      const next = enabled[i];
      const focus = next.part.getExpose('focusSelf');
      const beforeFocus = requestRevision;
      if (typeof focus === 'function') focus({ reason: 'keyboard' });
      // Applied focus can synchronously request this switch or let the owner
      // choose another value/focus. Do not repeat that intent or overwrite the
      // newer current member; this guard is local to this navigation call.
      if (runNow !== run || viewEpoch !== epoch || requestRevision !== beforeFocus) return;
      current = next.data.id;
      publish(run);
      if (runNow !== run || viewEpoch !== epoch) return;
      if (value.get()) request(next.data.value, 'horizontal-navigation');
    });
    const sync = (run: RunHandle<T.MenuRootProps>, initial = false) => {
      runNow = run;
      const p = run.props.get();
      if (initial || run.props.isProvided('value'))
        value.set(
          run.props.isProvided('value') ? (p.value ?? '') : (p.defaultValue ?? ''),
          'reason: menu root owner value'
        );
      disabled.set(!!p.disabled, 'reason: menu root disabled');
      label.set(p.a11yLabel ?? '', 'reason: menu root label');
      roving.setLoop(p.loop !== false);
      publish(run);
    };
    def.lifecycle.onCreated((run) => sync(run, true));
    def.lifecycle.onMounted((run) => sync(run));
    def.lifecycle.onUnmounted(() => {
      viewEpoch++;
      requestRevision++;
      runNow = null;
    });
    def.lifecycle.onBeforeDispose(() => {
      viewEpoch++;
      requestRevision++;
      runNow = null;
    });
    def.props.watchAll((run) => sync(run));
    def.anatomy.subscribeParts(family, 'trigger', publish);
  }
  function triggerSetup(def: DefHandle<T.MenuTriggerProps, T.MenuTriggerExposes>) {
    const id = 'pui-' + slug + '-trigger-' + ++nextId;
    asCollectionItem().configure({
      family,
      role: 'trigger',
      getMeta: (run) => ({
        id,
        value: run.props.get().value,
        disabled: !!run.props.get().disabled,
      }),
    });
    asTrigger();
    def.props.define({
      value: { type: 'string', empty: 'fallback' },
      disabled: { type: 'boolean', empty: 'fallback' },
    });
    def.props.setDefaults({ value: '', disabled: false });
    const focus = asFocusable<T.MenuTriggerProps>();
    focus.configure({ disabled: false });
    const expanded = def.state.bool('expanded', false),
      disabled = def.state.bool('disabled', false),
      controls = def.state.string('controls', ''),
      hasPopup = def.state.string('hasPopup', navigation ? 'true' : 'menu');
    const a11y = asAccessible();
    a11y.role(navigation ? 'button' : 'menuitem');
    a11y.nameFromContent();
    a11y.state('expanded', expanded);
    a11y.state('disabled', disabled);
    a11y.state('hasPopup', hasPopup);
    a11y.relation('controls', { target: controls });
    def.expose.state('expanded', expanded);
    def.expose.state('disabled', disabled);
    def.expose.state('focused', focus.focused);
    def.expose.state('focusVisible', focus.focusVisible);
    def.expose.method('focusSelf', (options) => {
      if (!disabled.get()) focus.focusSelf(options);
    });
    let mounted = false,
      viewEpoch = 0,
      focusEpoch = 0,
      entryRevision = 0;
    if (!navigation) {
      // The source view observes focus while the destination is still mounting.
      // An initially unfocused press must also yield to later author focus.
      // Boundary owns observation cleanup; no DOM or global host listener here.
      const entryBoundary = asBoundary();
      entryBoundary.observe('focus.move');
      entryBoundary.subscribeOutside((event) => {
        if (event.observation === 'focus.move') focusEpoch++;
      });
    }
    const sync = (run: RunHandle<T.MenuTriggerProps>, ctx: Context) => {
      disabled.set(ctx.disabled || !!run.props.get().disabled, 'reason: menu trigger disabled');
      expanded.set(
        ctx.value === run.props.get().value && !!ctx.value,
        'reason: menu trigger expanded'
      );
      controls.set(contentId(ctx.id, run.props.get().value), 'reason: menu trigger relationship');
      focus.setDisabled(disabled.get());
      focus.setNavParticipation(ctx.current === id && !disabled.get() ? 'auto' : 'none');
      focus.setRovingStatus({ active: ctx.current === id });
    };
    def.context.subscribe(context, sync);
    def.lifecycle.onMounted((run) => {
      mounted = true;
      sync(run, run.context.read(context));
      invoke(run, '__refresh');
    });
    def.lifecycle.onUnmounted(() => {
      mounted = false;
      viewEpoch++;
    });
    def.props.watchAll((run) => {
      sync(run, run.context.read(context));
      invoke(run, '__refresh');
    });
    focus.focused.watch((run, event) => {
      if (event.type === 'next') focusEpoch++;
      if (event.type === 'next' && event.next && !disabled.get()) {
        invoke(run, '__current', id);
        const ctx = run.context.read(context);
        if (!navigation && ctx.value && ctx.value !== run.props.get().value)
          invoke(run, 'requestValue', run.props.get().value, 'focus-switch');
      }
    });
    const enterContent = (
      run: RunHandle<T.MenuTriggerProps>,
      last = false,
      requireSourceFocus = true,
      reason = 'keyboard'
    ) => {
      // Capture the initiating Trigger's admitted view, not the portaled Content.
      // Reconciliation checks this same identity; it must never recapture a
      // withdrawn source or cancel Focus ownership after valid entry delivery.
      const sourceOperation = navigation ? null : run.lifecycle.captureViewOperation();
      const epoch = viewEpoch;
      const revision = ++entryRevision;
      const sourceFocusEpoch = focusEpoch;
      const value = run.props.get().value;
      let prepared: { part: AnatomyPartView; token: number } | undefined;
      if (!navigation) {
        for (const part of run.anatomy.partsOf(family, 'content')) {
          const prepare = part.getExpose('__prepareEntry');
          const token = typeof prepare === 'function' ? prepare(value) : null;
          if (typeof token === 'number') {
            prepared = { part, token };
            break;
          }
        }
      }
      invoke(run, 'requestValue', value, reason);
      if (!mounted || viewEpoch !== epoch) return;
      const panels = run.anatomy.partsOf(family, 'content');
      const panel = panels.find((p) => {
        const state = p.getExpose('open') as { get?(): boolean } | undefined;
        return state?.get?.();
      });
      if (!navigation) {
        const request = prepared?.part.getExpose('__requestEntry');
        if (prepared && typeof request === 'function')
          request(
            last,
            () =>
              sourceOperation?.isCurrent() === true &&
              mounted &&
              viewEpoch === epoch &&
              entryRevision === revision &&
              focusEpoch === sourceFocusEpoch &&
              (!requireSourceFocus || focus.focused.get()) &&
              expanded.get() &&
              !disabled.get(),
            prepared.token
          );
        return;
      }
      if (!expanded.get()) return;
      const fn = panel?.getExpose(last ? 'focusLast' : 'focusFirst');
      if (typeof fn === 'function') fn();
    };
    def.event.on('press.commit', (run) => {
      if (disabled.get()) return;
      const epoch = viewEpoch;
      const wasOpen = expanded.get();
      // Prepare the entry intent before opening can invoke author callbacks.
      // Preserve the press's existing externally visible request reason.
      if (!navigation && !wasOpen) {
        enterContent(run, false, false, 'trigger');
        return;
      }
      invoke(run, 'requestValue', wasOpen ? '' : run.props.get().value, 'trigger');
      if (!mounted || viewEpoch !== epoch) return;
    });
    def.event.on('pointer.enter', (run) => {
      const ctx = run.context.read(context);
      if (!disabled.get() && ctx.value)
        invoke(run, 'requestValue', run.props.get().value, 'pointer-switch');
    });
    def.event.on('pointer.move', (run, event) => {
      const ctx = run.context.read(context);
      if (disabled.get() || !ctx.value || ctx.value !== run.props.get().value) return;
      if (event.pointerType !== 'mouse' || event.pointerButtons !== 'none') return;
      focus.focusSelf({ reason: 'pointer', preventScroll: true });
    });
    def.event.onGlobal('key.down', (run, event) => {
      if (!focus.focused.get() || disabled.get()) return;
      if (event.key === ' ')
        event.control.requestDefaultActionPrevention({
          reason: slug + '.space',
          source: 'base-' + slug + '-trigger',
        });
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.control.requestDefaultActionPrevention({
          reason: slug + '.open-menu',
          source: 'base-' + slug + '-trigger',
        });
        enterContent(run, event.key === 'ArrowUp');
      }
    });
  }
  function contentSetup(def: DefHandle<T.MenuContentProps, T.MenuContentExposes>) {
    def.anatomy.claim(family, { role: 'content' });
    def.props.define({
      value: { type: 'string', empty: 'fallback' },
      sideOffset: { type: 'number', empty: 'fallback' },
      a11yLabel: { type: 'string', empty: 'fallback' },
    });
    def.props.setDefaults({ value: '', sideOffset: 4, a11yLabel: '' });
    const open = def.state.bool('open', false),
      id = def.state.string('id', ''),
      label = def.state.string('label', '');
    def.expose.state('open', open);
    const a11y = asAccessible();
    a11y.id(id);
    a11y.role(navigation ? 'region' : 'menu');
    a11y.name(label);
    def.context.provide(contentContext, { value: '', open: false });
    const roving = asFocusRoving<T.MenuContentProps>();
    roving.configure({
      navigation: navigation ? 'none' : 'arrow',
      orientation: 'vertical',
      entry: 'first',
      loop: true,
    });
    // An anchored Menubar entry must not scroll the document while its portal
    // and fixed position settle. Navigation Menu retains its existing policy.
    const entryOptions = navigation ? { defer: true } : { defer: true, preventScroll: true };
    def.expose.method('focusFirst', () => roving.focusFirst(entryOptions));
    def.expose.method('focusLast', () => roving.focusLast(entryOptions));
    const overlay = asOverlay<T.MenuContentProps>();
    overlay.configure({
      closeOnEscape: true,
      closeOnOutsidePress: false,
      closeOnFocusOutside: false,
      restore: 'none',
      entry: 'manual',
      anchored: true,
      placement: 'bottom',
      align: 'start',
      sideOffset: 4,
      collisionPadding: 8,
      strategy: 'fixed',
      avoidCollisions: true,
      collisionBoundary: 'clippingAncestors',
      portal: true,
      modal: false,
      layerRole: slug + '-content',
    });
    const transition = asTransition();
    transition.configure({ enterDuration: 0, leaveDuration: 0 });
    const boundary = asBoundary();
    boundary.observe('pointer.press');
    let runNow: RunHandle<T.MenuContentProps> | null = null;
    let contentValue = '';
    let entryEpoch = 0;
    let cancelEntry: (() => void) | null = null;
    const retireEntry = () => {
      entryEpoch++;
      cancelEntry?.();
      cancelEntry = null;
    };
    if (!navigation) {
      def.expose.method('__prepareEntry' as any, (value: string) => {
        if (value !== contentValue) return null;
        retireEntry();
        return entryEpoch;
      });
      def.expose.method(
        '__requestEntry' as any,
        (last: boolean, current: () => boolean, epoch: number) => {
          if (entryEpoch !== epoch) return;
          if (!open.get() || typeof current !== 'function' || !current()) return;
          cancelEntry = overlay.afterViewReconciled(() => {
            if (entryEpoch !== epoch) return;
            cancelEntry = null;
            if (!open.get() || !current()) return;
            // The consumer still owns first/last policy. Overlay has only finished
            // its resource pass; Focus continues to own renderer target readiness.
            if (last) roving.focusLast(entryOptions);
            else roving.focusFirst(entryOptions);
          });
        }
      );
    }
    const focusTrigger = (run: RunHandle<T.MenuContentProps>) => {
      const trigger = triggers(run).find((t) => t.data.value === run.props.get().value)?.part;
      const fn = trigger?.getExpose('focusSelf');
      if (typeof fn === 'function') fn({ reason: 'keyboard' });
    };
    const entries = (run: RunHandle<T.MenuContentProps>) =>
      run.anatomy.order.partsOf(family, 'item').flatMap((part) => {
        const raw = part.getExpose('__menuItem');
        const meta = typeof raw === 'function' ? raw() : raw;
        return meta && typeof meta === 'object' && (meta as any).menuValue === run.props.get().value
          ? [
              {
                part,
                meta: meta as {
                  disabled: boolean;
                  text: string;
                  inSub?: boolean;
                  isSubTrigger?: boolean;
                },
              },
            ]
          : [];
      });
    const isFocused = (part: { getExpose(key: string): unknown }) =>
      !!(part.getExpose('focused') as { get?(): boolean } | undefined)?.get?.();
    useTypeaheadNavigation({
      isEnabled: (run) =>
        !navigation && open.get() && entries(run).some((e) => !e.meta.inSub && isFocused(e.part)),
      getEntries: (run) => entries(run).filter((e) => !e.meta.inSub && !e.meta.disabled),
      getCurrentIndex: (_run, all) => all.findIndex((e) => isFocused(e.part)),
      getText: (e) => e.meta.text,
      onMatch: (_run, e) => {
        const fn = e.part.getExpose('focusSelf');
        if (typeof fn === 'function') fn({ reason: 'keyboard' });
      },
    });
    const sync = (run: RunHandle<T.MenuContentProps>, ctx: Context) => {
      contentValue = run.props.get().value ?? '';
      const next = !!ctx.value && ctx.value === run.props.get().value;
      if (!next) retireEntry();
      id.set(contentId(ctx.id, run.props.get().value), 'reason: menu content id');
      label.set(run.props.get().a11yLabel || run.props.get().value, 'reason: menu panel name');
      open.set(next, 'reason: menu panel open');
      run.context.update(contentContext, { value: run.props.get().value, open: next });
      if (next) overlay.openOverlay('owner');
      else overlay.close('owner');
    };
    const syncTriggerAnchor = (
      run: RunHandle<T.MenuContentProps>,
      parts: readonly AnatomyPartView[]
    ) => {
      const value = run.props.get().value;
      const trigger = parts.find((part) => readTrigger(part)?.data.value === value) ?? null;
      if (trigger) overlay.registerAnchorPart(trigger);
      else overlay.registerAnchor(null);
    };
    const anchor = (run: RunHandle<T.MenuContentProps>) => {
      syncTriggerAnchor(run, run.anatomy.order.partsOf(family, 'trigger'));
      overlay.updatePosition({ sideOffset: run.props.get().sideOffset });
    };
    def.expose.method('__syncAnchor' as any, () => {
      if (runNow) syncTriggerAnchor(runNow, runNow.anatomy.order.partsOf(family, 'trigger'));
    });
    def.context.subscribe(context, sync);
    def.lifecycle.onCreated((run) => sync(run, run.context.read(context)));
    // C-LIFECYCLE-0002-I: bind presence after onCreated has synced initial open
    // from menu context so initially open transitions do not receive a spurious
    // initial leave() before opening.
    overlay.bindPresence({
      enter: transition.controls.enter,
      leave: transition.controls.leave,
      present: transition.isPresent,
    });
    def.anatomy.subscribeParts(family, 'trigger', (run, parts) => {
      syncTriggerAnchor(run, parts);
    });
    def.lifecycle.onMounted((run) => {
      runNow = run;
      anchor(run);
      sync(run, run.context.read(context));
    });
    def.lifecycle.onUnmounted(() => {
      retireEntry();
      runNow = null;
    });
    def.props.watch(['value', 'sideOffset', 'a11yLabel'], (run) => {
      anchor(run);
      sync(run, run.context.read(context));
    });
    overlay.open.watch((_run, event) => {
      const run = runNow;
      if (event.type !== 'next' || event.next || event.reason !== 'escape' || !run || !open.get())
        return;
      invoke(run, 'close');
      if (runNow !== run) return;
      let latest: Context | null = null;
      try {
        latest = run.context.read(context);
      } catch (error) {
        if ((error as { code?: string })?.code !== 'CONTEXT_DISCONNECTED') throw error;
      }
      if (!latest) return;
      if (latest.value === run.props.get().value) overlay.openOverlay('controlled.sync');
      else focusTrigger(run);
    });
    boundary.subscribeOutside(() => {
      if (runNow && open.get()) invoke(runNow, 'close');
    });
    def.event.onGlobal('key.down', (run, event) => {
      const focusedEntry = entries(run).find((e) => isFocused(e.part));
      if (!open.get() || !focusedEntry) return;
      if (!navigation && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
        if (event.key === 'ArrowRight' && focusedEntry.meta.isSubTrigger) {
          if (focusedEntry.meta.disabled) return;
          // Enter here so the same key cannot also switch panels after focus moves.
          const enterSubmenu = focusedEntry.part.getExpose('__enterSubmenu');
          if (typeof enterSubmenu === 'function') {
            event.control.requestDefaultActionPrevention({
              reason: slug + '.sub-trigger-open',
              source: 'base-' + slug + '-sub-trigger',
            });
            enterSubmenu();
          }
          return;
        }
        if (event.key === 'ArrowLeft' && focusedEntry.meta.inSub) {
          // Close the owning submenu here so child-before-parent listener order
          // cannot cascade into a top-level panel switch on the same keypress.
          const ownerGetter = focusedEntry.part.getExpose('__subOwnerId');
          const ownerSubId = typeof ownerGetter === 'function' ? ownerGetter() : '';
          const ownerSubContent = ownerSubId
            ? run.anatomy.partsOf(family, 'subContent').find((part) => {
                const getId = part.getExpose('__subId');
                return typeof getId === 'function' && getId() === ownerSubId;
              })
            : undefined;
          const ownerOpen = (
            ownerSubContent?.getExpose('open') as { get?(): boolean } | undefined
          )?.get?.();
          const closeFromArrowLeft = ownerSubContent?.getExpose('__closeFromArrowLeft');
          if (ownerOpen && typeof closeFromArrowLeft === 'function') {
            event.control.requestDefaultActionPrevention({
              reason: slug + '.sub-content-close',
              source: 'base-' + slug + '-sub-content',
            });
            closeFromArrowLeft();
          }
          return;
        }
        event.control.requestDefaultActionPrevention({
          reason: slug + '.adjacent-menu',
          source: 'base-' + slug + '-content',
        });
        invoke(run, '__navigate', event.key === 'ArrowLeft' ? -1 : 1);
      } else if (event.key === 'Tab' && !navigation) invoke(run, 'close');
    });
    def.rule({
      when: (w) => w.state(transition.isPresent).eq(false),
      intent: (i) => i.feedback.style.use(tw('hidden')),
    });
  }
  function itemSetup(def: DefHandle<T.MenuItemProps, T.MenuItemExposes>, link = false) {
    def.anatomy.claim(family, { role: 'item' });
    if (!link) asTrigger();
    def.props.define({
      value: { type: 'string', empty: 'fallback' },
      textValue: { type: 'string', empty: 'fallback' },
      disabled: { type: 'boolean', empty: 'fallback' },
      closeOnSelect: { type: 'boolean', empty: 'fallback' },
    });
    def.props.setDefaults({ value: '', textValue: '', disabled: false, closeOnSelect: true });
    const focus = asFocusable<T.MenuItemProps>();
    focus.configure({ disabled: false });
    const disabled = def.state.bool('disabled', false);
    const a11y = asAccessible();
    a11y.role(link ? 'link' : navigation ? 'button' : 'menuitem');
    a11y.nameFromContent();
    a11y.state('disabled', disabled);
    def.expose.state('disabled', disabled);
    def.expose.state('focused', focus.focused);
    def.expose.state('focusVisible', focus.focusVisible);
    const pointer = trackMenuItemPointer(def);
    def.expose.method('focusSelf', (options) => {
      if (!disabled.get()) focus.focusSelf(options);
    });
    def.expose.event('select', { payload: 'json' });
    let currentRun: RunHandle<T.MenuItemProps> | null = null;
    const readSub = (run: RunHandle<T.MenuItemProps>) => {
      try {
        return run.context.tryRead(extensions.subContext);
      } catch (e) {
        if ((e as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return null;
        throw e;
      }
    };
    const isLevelOpen = (run: RunHandle<T.MenuItemProps>) => {
      const sub = readSub(run);
      return sub ? sub.open && sub.parentOpen : run.context.read(contentContext).open;
    };
    def.expose.method('__menuItem' as any, () => {
      const sub = currentRun ? readSub(currentRun) : null;
      return {
        menuValue: currentRun?.context.read(contentContext).value ?? '',
        disabled: disabled.get(),
        text: currentRun?.props.get().textValue || currentRun?.props.get().value || '',
        inSub: !!sub?.subId,
        isSubTrigger: false,
      };
    });
    def.expose.method('__subOwnerId' as any, () =>
      currentRun ? (readSub(currentRun)?.subId ?? '') : ''
    );
    const sync = (run: RunHandle<T.MenuItemProps>) => {
      currentRun = run;
      const sub = readSub(run);
      disabled.set(
        !!run.props.get().disabled || run.context.read(context).disabled || !!sub?.disabled,
        'reason: menu item disabled'
      );
      focus.setDisabled(disabled.get());
      focus.setNavParticipation(isLevelOpen(run) ? 'auto' : 'none');
      pointer.sync(isLevelOpen(run) && !disabled.get());
    };
    def.context.subscribe(context, (run) => sync(run));
    def.context.subscribe(contentContext, (run) => sync(run));
    def.context.trySubscribe(extensions.subContext, (run) => sync(run));
    def.lifecycle.onCreated(sync);
    def.lifecycle.onMounted(sync);
    def.lifecycle.onUnmounted(() => {
      currentRun = null;
    });
    def.props.watchAll(sync);
    def.event.onGlobal('key.down', (_run, event) => {
      if (!link && event.key === ' ' && focus.focused.get() && !disabled.get())
        event.control.requestDefaultActionPrevention({
          reason: slug + '.item-space',
          source: 'base-' + slug + '-item',
        });
    });
    const commit = (run: RunHandle<T.MenuItemProps>, native?: NativeLinkNavigate) => {
      if (disabled.get() || !isLevelOpen(run) || (link && !native)) return;
      run.expose.emit('select', {
        value: run.props.get().value ?? '',
        menuValue: run.context.read(contentContext).value,
      });
      if (native) run.expose.emit('navigate', native);
      // New-tab/window intent must keep the current page's navigation panel intact.
      if (
        run.props.get().closeOnSelect !== false &&
        (!native || (!native.modified && native.target !== '_blank'))
      )
        invoke(run, 'close');
    };
    if (!link) def.event.on('press.commit', (run) => commit(run));
    def.event.on('pointer.move', (run, event) => {
      if (disabled.get() || !isLevelOpen(run)) return;
      if (event.pointerType !== 'mouse' || event.pointerButtons !== 'none') return;
      focus.focusSelf({ reason: 'pointer', preventScroll: true });
    });
    return { disabled, commit };
  }

  function linkSetup(def: DefHandle<T.MenuLinkProps, T.MenuLinkExposes>) {
    const item = itemSetup(def as any, true);
    const nativeLink = asNativeLink<T.MenuLinkProps>();
    def.props.define({
      href: { type: 'string', empty: 'fallback' },
      rel: { type: 'string', empty: 'fallback' },
      current: { type: 'boolean', empty: 'fallback' },
      target: { type: 'enum', empty: 'fallback', options: ['_self', '_blank'] },
    });
    def.props.setDefaults({ href: '', rel: '', current: false, target: '_self' });
    const current = def.state.string('current', '');
    asAccessible().state('current', current);
    const sync = (run: RunHandle<T.MenuLinkProps>) => {
      const props = run.props.get();
      current.set(props.current ? 'page' : '', 'reason: navigation current page');
      nativeLink.sync({
        href: props.href,
        target: props.target,
        rel: props.rel,
        disabled: item.disabled.get(),
      });
    };
    def.lifecycle.onCreated(sync);
    def.lifecycle.onMounted(sync);
    def.props.watchAll(sync);
    def.context.subscribe(context, sync);
    def.expose.event('navigate', { payload: 'json' });
    nativeLink.on('navigate', (run, event) => item.commit(run, event));
  }
  const rootHook = defineAsHook<T.MenuRootProps, T.MenuRootExposes, T.MenuRootAsHookContract>({
    name: `as-${slug}-root`,
    setup: rootSetup,
  });
  const triggerHook = defineAsHook<
    T.MenuTriggerProps,
    T.MenuTriggerExposes,
    T.MenuTriggerAsHookContract
  >({ name: `as-${slug}-trigger`, setup: triggerSetup });
  const contentHook = defineAsHook<
    T.MenuContentProps,
    T.MenuContentExposes,
    T.MenuContentAsHookContract
  >({ name: `as-${slug}-content`, setup: contentSetup });
  const itemHook = defineAsHook<T.MenuItemProps, T.MenuItemExposes, T.MenuItemAsHookContract>({
    name: `as-${slug}-item`,
    setup: (def) => {
      itemSetup(def);
    },
  });
  const linkHook = defineAsHook<T.MenuLinkProps, T.MenuLinkExposes, T.MenuLinkAsHookContract>({
    name: `as-${slug}-link`,
    modules: [declareNativeLink()],
    setup: linkSetup,
  });
  return {
    family,
    context,
    groupScopeFamily: extensions.groupScopeFamily,
    radioGroupFamily: extensions.radioGroupFamily,
    subFamily: extensions.subFamily,
    rootHook,
    triggerHook,
    contentHook,
    itemHook,
    linkHook,
    groupHook: extensions.groupHook,
    labelHook: extensions.labelHook,
    separatorHook: extensions.separatorHook,
    checkboxItemHook: extensions.checkboxItemHook,
    radioGroupHook: extensions.radioGroupHook,
    radioItemHook: extensions.radioItemHook,
    subHook: extensions.subHook,
    subTriggerHook: extensions.subTriggerHook,
    subContentHook: extensions.subContentHook,
    root: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-root`,
      setup: rootSetup,
    }),
    trigger: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-trigger`,
      setup: triggerSetup,
    }),
    content: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-content`,
      setup: contentSetup,
    }),
    item: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'host' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'block',
            'vue3': 'block',
            'vue2': 'block',
            'web-components': 'block',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-item`,
      setup: (def: DefHandle<T.MenuItemProps, T.MenuItemExposes>) => {
        itemSetup(def);
      },
    }),
    link: definePrototype({
      rootSurface: {
        'resolution': { 'kind': 'declared', 'tag': 'a' },
        'layout': {
          'kind': 'explicit',
          'targets': {
            'react': 'inline',
            'vue3': 'inline',
            'vue2': 'inline',
            'web-components': 'inline',
            'gpui': 'box',
            'flutter': 'box',
          },
        },
      },
      name: `base-${slug}-link`,
      modules: linkHook.modules,
      setup: linkSetup,
    }),
    group: extensions.group,
    label: extensions.label,
    separator: extensions.separator,
    checkboxItem: extensions.checkboxItem,
    radioGroup: extensions.radioGroup,
    radioItem: extensions.radioItem,
    sub: extensions.sub,
    subTrigger: extensions.subTrigger,
    subContent: extensions.subContent,
  };
}
