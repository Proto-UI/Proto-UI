import {
  asAccessible,
  defineAsHook,
  definePrototype,
  tw,
  type ActionContext,
  type Definition,
  type DismissReason,
  type KeyFacts,
  type PresenceSample,
  type ReadHandle,
} from '@proto.ui/core/authoring';
import type { AsHookCaller, Prototype } from '@proto.ui/core';
import { useTypeaheadNavigation } from '../behaviors/use-typeahead-navigation';
import type { TransitionConfig, TransitionState } from '../transition/types';
import { requestMenu, type ActionMenu, type MenuFacts } from './action-menu';
import { focused, invoke, parts, restoreTrigger, type MenuFamily } from './parts';

export function menuPresence(def: Definition, open: ReadHandle<boolean>) {
  const props = def.props.define({
    defaultOpen: { type: 'boolean', default: false, empty: 'fallback' },
    appear: { type: 'boolean', default: false, empty: 'fallback' },
    enterDuration: { type: 'number', optional: true, empty: 'fallback' },
    leaveDuration: { type: 'number', optional: true, empty: 'fallback' },
    interrupt: {
      type: 'enum',
      options: ['reverse', 'wait', 'immediate'],
      optional: true,
      empty: 'fallback',
    },
  });
  const defaults: TransitionConfig = { enterDuration: 0, leaveDuration: 0, interrupt: 'reverse' };
  const configure = (config: TransitionConfig) => {
    Object.assign(defaults, config);
  };
  const transitionState = def.state.define<TransitionState>('transitionState', {
    initialize: () => 'closed',
  });
  const isPresent = def.state.define<boolean>('isPresent', { initialize: () => false });
  const initial = def.state.define<boolean>('openFromStart', {
    initialize: (read) =>
      read.get(open) &&
      !read.get(props.appear) &&
      (read.get(props.defaultOpen) || !defaults.enterDuration),
  });
  const beforeEnter = def.expose.event<void>('beforeEnter');
  const afterEnter = def.expose.event<void>('afterEnter');
  const beforeLeave = def.expose.event<void>('beforeLeave');
  const afterLeave = def.expose.event<void>('afterLeave');
  const duration = def.derive('phaseDuration', (read) => {
    if (read.get(initial)) return -1;
    const entering = read.get(open);
    const input = read.get(entering ? props.enterDuration : props.leaveDuration);
    const fallback = entering ? defaults.enterDuration : defaults.leaveDuration;
    const ms =
      input.kind === 'present'
        ? input.value
        : typeof fallback === 'number'
          ? fallback
          : (fallback?.get() ?? 0);
    return Math.max(ms, 0);
  });
  const interrupt = def.derive('interruptMode', (read) => {
    const input = read.get(props.interrupt);
    return input.kind === 'present' ? input.value : (defaults.interrupt ?? 'reverse');
  });
  const view = def.view.presence({
    present: open,
    mode: 'transition',
    duration,
    interrupt,
    onSample: def.action('phaseChanged', (run, sample: PresenceSample) => {
      const phase = sample.phase;
      const next =
        phase === 'mounting'
          ? 'entering'
          : phase === 'present'
            ? 'entered'
            : phase === 'unmounting'
              ? 'leaving'
              : 'closed';
      const silent = run.get(initial) && (next === 'entering' || next === 'entered');
      if (next !== 'entering') run.set(initial, false);
      run.set(isPresent, next !== 'closed');
      if (run.get(transitionState) === next) return;
      run.set(transitionState, next);
      if (!silent)
        run.emit(
          next === 'entering'
            ? beforeEnter
            : next === 'entered'
              ? afterEnter
              : next === 'leaving'
                ? beforeLeave
                : afterLeave,
          undefined
        );
    }),
  });
  const controls = { ...view.controls, capturePreparation: () => null };
  def.expose.state('transitionState', transitionState);
  def.expose.state('isPresent', isPresent);
  def.expose.action(
    'enter',
    def.action('enter', () => view.controls.enter())
  );
  def.expose.action(
    'leave',
    def.action('leave', () => view.controls.leave())
  );
  def.expose.action(
    'complete',
    def.action('complete', () => view.controls.complete())
  );
  def.expose.action(
    'getPresentationOwner',
    def.action('presentationOwner', () => view.owner().ref)
  );
  def.expose.action(
    'configurePresentation',
    def.action('configurePresentation', (_run, config: TransitionConfig) => configure(config))
  );
  def.expose.action(
    'retainClosedView',
    def.action('retainClosedView', (run, keep: boolean) =>
      view.setPresent(keep || run.get(isPresent))
    )
  );
  def.expose.action(
    'capturePreparation',
    def.action('capturePreparation', controls.capturePreparation)
  );
  def.expose.value('controls', controls);
  def.lifecycle.onUnmounted(
    def.action('clearPresence', (run) => {
      run.set(initial, false);
      run.set(transitionState, 'closed');
      run.set(isPresent, false);
    })
  );
  def.rule({ when: (read) => !read.get(open) && !read.get(isPresent), style: tw('hidden') });
  return { transitionState, isPresent, controls, configure };
}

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
) {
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
  const presence = menuPresence(def, open);
  return { roving, overlay, presence };
}

function setupMenuContent(def: Definition, menu: ActionMenu) {
  def.anatomy.claim(menu.family, { role: 'content' });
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
    return ctx.kind === 'some' ? menu.contentId(ctx.value.rootId) : '';
  });
  asAccessible().id(id);
  const dismiss = (run: ActionContext, reason: string) => {
    const ctx = run.context.tryRead(menu.context);
    if (ctx?.open && !ctx.disabled)
      requestMenu(run, menu.family, {
        open: false,
        reason,
        focusReason: reason === 'outside.press' ? 'pointer' : 'keyboard',
      });
  };
  const { roving, overlay, presence } = menuPanel(def, menu.family, open, {
    side: 'bottom',
    align: menu.trigger ? 'center' : 'start',
    offset: menu.trigger ? 4 : 0,
    dismiss,
    outside: true,
  });
  const rows = (run: ActionContext) =>
    parts(run, menu.family, 'item').filter((part) => !invoke<string>(part, '__subOwnerId'));
  const entries = (run: ActionContext) =>
    rows(run).map((part) => ({
      part,
      meta: invoke<{ value: string; textValue: string }>(part, 'getCollectionItem'),
    }));
  useTypeaheadNavigation({
    isEnabled: (run) =>
      run.get(open) && !run.context.tryRead(menu.context)?.disabled && rows(run).some(focused),
    getEntries: entries,
    getCurrentIndex: (_run, items) => items.findIndex((item) => focused(item.part)),
    getText: (item) => item.meta?.textValue || item.meta?.value || '',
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
    const row = value && entries(run).find((item) => item.meta?.value === value);
    if (row) invoke(row.part, 'focusSelf', options);
    else roving.focusFirst(options);
  }
  let version = -1;
  const sync = (run: ActionContext, mount = false) => {
    const ctx = run.context.tryRead(menu.context);
    const wasOpen = run.get(open);
    run.set(open, !!ctx?.open);
    if (!ctx) return;
    const changed = version !== (ctx.inputAnchorVersion ?? 0);
    version = ctx.inputAnchorVersion ?? 0;
    if (ctx.open) {
      if (!menu.trigger)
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
  if (!menu.trigger) {
    def.observe(
      presence.isPresent,
      def.action('releaseInput', (run) => {
        if (!run.get(presence.isPresent) && !run.get(open)) overlay.registerInputAnchor(null);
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
    projectHandle(captured, installed) {
      return {
        ...installed,
        asTransition: {
          ...installed.asTransition,
          transitionState: captured.getState('transitionState'),
          isPresent: captured.getState('isPresent'),
        },
      };
    },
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
