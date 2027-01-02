import {
  asAccessible,
  defineAsHook,
  definePrototype,
  delay,
  text,
  tw,
  type ActionContext,
  type Definition,
  type DismissReason,
  type KeyFacts,
  type PresenceConfigurePatch,
  type PresenceSample,
  type TargetAlignmentStatus,
} from '@proto.ui/core/authoring';
import { createSelectAlignmentController } from './alignment-controller';
import { createSelectContentId, requestSelectOpen, SELECT_CONTEXT, SELECT_FAMILY } from './shared';
import type { TransitionState } from '../transition/types';

/**
 * Install the Base panel in a skin's defineAsHook. Its transition controller stays private to
 * the hook; placement and timing are defaults for existing inputs, overridable per instance.
 */
export function setupSelectContent(
  def: Definition,
  defaults: {
    position: 'popper' | 'item-aligned' | 'auto';
    overAnchor: boolean;
    sideOffset?: number;
    // Explicit authoring-time content policy; defaults and unsupported targets remain unchanged.
    content?: 'retain';
    enterDuration: number;
    leaveDuration: number;
  }
) {
  def.anatomy.claim(SELECT_FAMILY, { role: 'content' });
  const props = def.props.define({
    position: {
      type: 'enum',
      options: ['popper', 'item-aligned', 'auto'],
      default: defaults.position,
      empty: 'fallback',
    },
    side: {
      type: 'enum',
      options: ['top', 'right', 'bottom', 'left'],
      default: 'bottom',
      empty: 'fallback',
    },
    align: {
      type: 'enum',
      options: ['start', 'center', 'end'],
      default: 'center',
      empty: 'fallback',
    },
    sideOffset: { type: 'number', default: defaults.sideOffset ?? 4, empty: 'fallback' },
    alignOffset: { type: 'number', default: 0, empty: 'fallback' },
    avoidCollisions: { type: 'boolean', default: true, empty: 'fallback' },
    collisionPadding: { type: 'number', default: 10, empty: 'fallback' },
    overAnchor: { type: 'boolean', default: defaults.overAnchor, empty: 'fallback' },
    appear: { type: 'boolean', default: false, empty: 'fallback' },
    enterDuration: { type: 'number', default: defaults.enterDuration, empty: 'fallback' },
    leaveDuration: { type: 'number', default: defaults.leaveDuration, empty: 'fallback' },
    interrupt: {
      type: 'enum',
      options: ['reverse', 'wait', 'immediate'],
      default: 'reverse',
      empty: 'fallback',
    },
  });
  const profile = def.meta.preference('preference.controlProfile');
  const context = def.context.consumeOptional(SELECT_CONTEXT);
  const connected = def.state.define<boolean>('rootConnected', { initialize: () => true });
  def.anatomy.subscribeParts(SELECT_FAMILY, 'root', (run, roots) =>
    run.set(connected, roots.length === 1)
  );
  const contentId = def.state.define<string>('selectContentId', { initialize: () => '' });
  const orientation = def.state.define<'vertical'>('selectOrientation', {
    initialize: () => 'vertical',
  });
  const accessible = asAccessible();
  accessible.id(contentId);
  accessible.role('listbox');
  accessible.state('orientation', orientation);
  const open = def.state.define<boolean>('open', { initialize: () => false });
  const visible = def.state.define<boolean>('selectVisible', { initialize: () => false });
  const layerReady = def.state.define<boolean>('layerReady', { initialize: () => false });
  const ready = def.state.define<boolean>('selectReady', { initialize: () => false });
  const alignmentFull = def.state.define<boolean>('alignmentFull', { initialize: () => false });
  const placedBy = def.state.define<string>('placedBy', { initialize: () => 'popper' });
  const diagnostic = def.state.define<string>('alignmentDiagnostic', { initialize: () => '' });
  const transitionState = def.state.define<TransitionState>('transitionState', {
    initialize: () => 'closed',
  });
  const isPresent = def.state.define<boolean>('isPresent', { initialize: () => false });
  const mounted = def.state.define<boolean>('selectMounted', { initialize: () => false });
  const cancelled = def.state.define<boolean>('entryCancelled', { initialize: () => false });
  const restoreAfterAbort = def.state.define<boolean>('restoreAfterAbort', {
    initialize: () => false,
  });
  const automaticTarget = def.state.define<string>('automaticTarget', { initialize: () => '' });
  const entryTick = def.state.define<number>('selectEntryTick', { initialize: () => 0 });
  const beforeEnter = def.expose.event<void>('beforeEnter');
  const afterEnter = def.expose.event<void>('afterEnter');
  const beforeLeave = def.expose.event<void>('beforeLeave');
  const afterLeave = def.expose.event<void>('afterLeave');
  def.expose.state('open', open);
  def.expose.state('alignmentFull', alignmentFull);
  def.expose.state('placedBy', placedBy);
  def.expose.state('alignmentDiagnostic', diagnostic);
  def.expose.state('transitionState', transitionState);
  def.expose.state('isPresent', isPresent);

  const retryTick = def.state.define<number>('retryTick', { initialize: () => 0 });
  const retry = def.task<[], void>(
    'retryEntry',
    { policy: 'latest', lifetime: 'view' },
    async (task) => {
      const waited = await task.await(delay, 0);
      if (waited.kind === 'ok') task.set(retryTick, task.get(retryTick) + 1);
    }
  );
  const entry = def.task<[], void>(
    'selectEntry',
    { policy: 'latest', lifetime: 'view' },
    async (task) => {
      const waited = await task.await(delay, 0);
      if (waited.kind === 'ok') task.set(entryTick, task.get(entryTick) + 1);
    }
  );
  const cancelEntry = def.action('__cancelPendingEntry', (run) => {
    if (!run.get(open)) return;
    run.set(cancelled, true);
    run.cancel(entry);
    run.cancel(retry);
  });
  def.expose.action('__cancelPendingEntry', cancelEntry);
  const focusEntry = def.action('focusEntry', (run) => {
    const current = run.get(context);
    if (current.kind === 'none') return;
    const ctx = current.value;
    if (
      !ctx.open ||
      run.get(cancelled) ||
      !run.get(ready) ||
      ctx.focusHandoff > ctx.focusHandoffBaseline
    )
      return;
    const items = run.anatomy.order.partsOf(SELECT_FAMILY, 'item').where('disabled', false);
    if (items.length === 0) return;
    const selected = ctx.value === '' ? -1 : items.indexOfState('liveValue', ctx.value);
    const index =
      selected >= 0 ? selected : ctx.requestEntry === 'selected-or-last' ? items.length - 1 : 0;
    const reason = ctx.requestFocusReason;
    run.set(automaticTarget, items.at(index).id());
    if (run.get(placedBy) === 'popper') run.start(retry);
    const target = items.at(index);
    if (run.get(placedBy) === 'item-aligned') {
      if (reason === 'keyboard') target.focusSelf({ reason: 'keyboard', preventScroll: true });
      else if (reason === 'pointer') target.focusSelf({ reason: 'pointer', preventScroll: true });
      else target.focusSelf({ reason: 'programmatic', preventScroll: true });
    } else if (reason === 'keyboard')
      target.focusSelf({ reason: 'keyboard', preventScroll: false });
    else if (reason === 'pointer') target.focusSelf({ reason: 'pointer', preventScroll: false });
    else target.focusSelf({ reason: 'programmatic', preventScroll: false });
  });
  def.observe(entryTick, focusEntry);
  def.observe(
    retryTick,
    def.action('retryAutomaticFocus', (run) => {
      const target = run.get(automaticTarget);
      if (target === '' || !run.get(ready) || run.get(cancelled)) return;
      const ctx = run.get(context);
      if (
        ctx.kind === 'none' ||
        !ctx.value.open ||
        ctx.value.focusHandoff > ctx.value.focusHandoffBaseline
      )
        return;
      const items = run.anatomy.order.partsOf(SELECT_FAMILY, 'item');
      const index = items.indexOfId(target);
      if (index < 0 || items.at(index).get('focused') || items.at(index).get('disabled')) return;
      const reason = ctx.value.requestFocusReason;
      if (reason === 'keyboard')
        items.at(index).focusSelf({ reason: 'keyboard', preventScroll: false });
      else if (reason === 'pointer')
        items.at(index).focusSelf({ reason: 'pointer', preventScroll: false });
      else items.at(index).focusSelf({ reason: 'programmatic', preventScroll: false });
    })
  );
  const returnFocus = (run: ActionContext) => {
    const triggers = run.anatomy.order.partsOf(SELECT_FAMILY, 'trigger');
    if (triggers.length === 1) triggers.at(0).focusSelf({ reason: 'programmatic' });
  };
  const reportPlacement = (run: ActionContext) => {
    const consumed = run.get(context);
    if (consumed.kind === 'none') return;
    const ctx = consumed.value;
    const over = run.get(placedBy) === 'item-aligned' || run.get(props.overAnchor);
    if (ctx.overTrigger === over) return;
    const roots = run.anatomy.order.partsOf(SELECT_FAMILY, 'root');
    if (roots.length === 1) roots.at(0).call('__reportPlacement', over);
  };
  const precise = def.derive<boolean>('precise', (read) => read.get(profile) === 'fine');
  const alignment = createSelectAlignmentController(def, {
    context,
    precise,
    position: props.position,
    mounted,
    layerReady,
    alignmentFull,
    placedBy,
    diagnostic,
    applied: (run, rowId) => {
      if (run.get(cancelled)) return;
      if (rowId === '') {
        run.start(entry);
        return;
      }
      const rows = run.anatomy.order.partsOf(SELECT_FAMILY, 'item');
      const index = rows.indexOfId(rowId);
      if (index >= 0) {
        run.set(automaticTarget, rowId);
        rows.at(index).focusSelf({ reason: 'programmatic', preventScroll: true });
      }
    },
  });
  const present = (run: ActionContext) => {
    const consumed = run.get(context);
    if (consumed.kind === 'none') return;
    const ctx = consumed.value;
    const phase = run.get(alignment.phase);
    const blocked =
      phase === 'structure-invalid' ||
      phase === 'unsupported-selection' ||
      phase === 'geometry-unavailable';
    const show = ctx.open && !blocked;
    const admitted = show && (phase === 'valid' || phase === 'legacy' || phase === 'popper');
    const wasVisible = run.get(visible);
    const wasReady = run.get(ready);
    run.set(visible, show);
    run.set(ready, admitted);
    if (show) {
      run.set(isPresent, true);
      if (!admitted && !run.get(alignment.preserve)) run.set(transitionState, 'preparing');
      if (admitted && !wasReady && phase !== 'valid' && run.get(mounted) && !run.get(cancelled))
        run.start(entry);
    } else {
      run.cancel(entry);
      run.cancel(retry);
      if (wasVisible && blocked && run.get(connected) && run.get(context).kind === 'some') {
        const items = run.anatomy.order.partsOf(SELECT_FAMILY, 'item');
        const active = items.indexOfState('liveValue', ctx.activeValue);
        run.set(
          restoreAfterAbort,
          items.indexOfState('focused', true) >= 0 ||
            (active >= 0 &&
              items.at(active).get('disabled') &&
              ctx.focusHandoff === ctx.focusHandoffBaseline &&
              ctx.focusHandoff > 0)
        );
        const roots = run.anatomy.order.partsOf(SELECT_FAMILY, 'root');
        if (roots.length === 1)
          roots
            .at(0)
            .call('__retireFocusHandoff', ctx.focusHandoff, ctx.rootId, ctx.open, ctx.value);
      }
      if ((!wasReady && run.get(transitionState) === 'preparing') || blocked) {
        run.set(transitionState, 'closed');
        run.set(isPresent, false);
      }
    }
  };
  const aligned = def.action<[TargetAlignmentStatus], void>('aligned', (run, status) => {
    if (run.get(connected) && run.get(context).kind === 'some') {
      alignment.handleAlignmentStatus(run, status);
      present(run);
      reportPlacement(run);
    }
  });
  def.view.overlay({ open: visible, family: SELECT_FAMILY, trigger: 'trigger', portal: true });
  def.view.positioning({
    placement: props.side,
    align: props.align,
    sideOffset: props.sideOffset,
    alignOffset: props.alignOffset,
    avoidCollisions: props.avoidCollisions,
    collisionPadding: props.collisionPadding,
    overAnchor: props.overAnchor,
    strategy: 'fixed',
    targetAlignment: aligned,
  });
  const dismiss = def.action<[DismissReason], void>('dismiss', (run, reason) => {
    const consumed = run.get(context);
    if (consumed.kind === 'none') return;
    const ctx = consumed.value;
    if (!ctx.open || (ctx.disabled && reason === 'outside.press')) return;
    requestSelectOpen(run, false, reason, reason === 'escape' ? 'keyboard' : 'pointer', '');
  });
  def.view.boundary({
    closeOnEscape: true,
    closeOnOutsidePress: true,
    closeOnFocusOutside: false,
    onDismiss: dismiss,
  });
  def.view.focusScope({ entry: 'manual', restore: 'none' });
  const roving = def.view.focusRoving({
    navigation: 'arrow',
    orientation: 'vertical',
    entry: 'manual',
  });
  def.expose.action(
    'focusFirst',
    def.action('focusFirst', () => roving.focusFirst())
  );
  def.expose.action(
    'focusLast',
    def.action('focusLast', () => roving.focusLast())
  );
  def.expose.action(
    'focusNext',
    def.action('focusNext', () => roving.focusNext())
  );
  def.expose.action(
    'focusPrev',
    def.action('focusPrev', () => roving.focusPrev())
  );
  def.expose.action(
    'focusSelected',
    def.action('focusSelected', () => roving.focusSelected())
  );
  const query = def.state.define<string>('typeaheadQuery', { initialize: () => '' });
  const lastKey = def.state.define<number>('typeaheadTime', { initialize: () => -1000 });
  def.event.onGlobal(
    'key.down',
    def.action<[KeyFacts], void>('typeahead', (run, event) => {
      if (
        !run.get(ready) ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.key === ' ' ||
        text.utf16Length(event.key) !== 1
      )
        return;
      const items = run.anatomy.order.partsOf(SELECT_FAMILY, 'item').where('disabled', false);
      const current = items.indexOfState('focused', true);
      if (current < 0) return;
      const now = run.now();
      const previous = now - run.get(lastKey) < 500 ? run.get(query) : '';
      const key = text.fold(event.key);
      const next = previous === key ? key : previous + key;
      run.set(query, next);
      run.set(lastKey, now);
      const start = next === key ? current + 1 : current;
      const match = items.matchPrefix('liveTextValue', next, start);
      if (match < 0) return;
      if (run.get(placedBy) === 'item-aligned')
        items.at(match).focusSelf({ reason: 'keyboard', preventScroll: true });
      else items.at(match).focusSelf({ reason: 'keyboard', preventScroll: false });
    })
  );

  const initialOpen = def.state.define<boolean>('initialOpen', {
    initialize: (read) => {
      const ctx = read.get(context);
      return ctx.kind === 'some' && ctx.value.open && !read.get(props.appear);
    },
  });
  const duration = def.derive<number>('phaseDuration', (read) => {
    if (!read.get(visible) && read.get(open)) return -1;
    if (read.get(ready) && read.get(initialOpen)) return -1;
    // 零时长仍需交付阶段事件，只有跳过入场或撤销测量才直接结算。
    return read.get(ready) ? read.get(props.enterDuration) : read.get(props.leaveDuration);
  });
  const sample = def.action<[PresenceSample], void>('selectPhase', (run, event) => {
    const phase = event.phase;
    if (phase === 'absent' && run.get(visible)) return;
    if (phase === 'present' && run.get(initialOpen)) {
      run.set(initialOpen, false);
      run.set(transitionState, 'entered');
      run.set(isPresent, true);
      return;
    }
    const next =
      phase === 'mounting'
        ? 'entering'
        : phase === 'present'
          ? 'entered'
          : phase === 'unmounting'
            ? 'leaving'
            : 'closed';
    if (run.get(transitionState) === next) return;
    run.set(transitionState, next);
    run.set(isPresent, next !== 'closed');
    if (next === 'entering') run.emit(beforeEnter, undefined);
    if (next === 'entered') run.emit(afterEnter, undefined);
    if (next === 'leaving') run.emit(beforeLeave, undefined);
    if (next === 'closed') run.emit(afterLeave, undefined);
  });
  const presence = def.view.presence({
    present: ready,
    mode: 'transition',
    duration,
    interrupt: props.interrupt,
    content: defaults.content,
    onSample: sample,
  });
  def.expose.action(
    'enter',
    def.action('enter', () => presence.controls.enter())
  );
  def.expose.action(
    'leave',
    def.action('leave', () => presence.controls.leave())
  );
  def.expose.value('getPresentationOwner', () => presence.owner().ref);
  def.expose.value('configurePresentation', presence.configure);
  def.expose.value('controls', presence.controls);
  def.expose.action(
    'complete',
    def.action('complete', () => presence.controls.complete())
  );
  const configure = presence.configure;
  const sync = def.action('syncSelectContent', (run) => {
    const consumed = run.get(context);
    if (consumed.kind === 'none') return;
    const ctx = consumed.value;
    run.set(contentId, createSelectContentId(ctx.rootId));
    run.set(open, ctx.open);
    const target = run.get(automaticTarget);
    if (target !== '' && ctx.focusHandoff > ctx.focusHandoffBaseline) {
      run.set(automaticTarget, '');
      const items = run.anatomy.order.partsOf(SELECT_FAMILY, 'item');
      const index = items.indexOfId(target);
      if (
        index >= 0 &&
        (items.at(index).get('focused') ||
          (items.at(index).get('disabled') && ctx.activeValue === ctx.value))
      ) {
        const roots = run.anatomy.order.partsOf(SELECT_FAMILY, 'root');
        if (roots.length === 1)
          roots
            .at(0)
            .call('__retireFocusHandoff', ctx.focusHandoff, ctx.rootId, ctx.open, ctx.value);
      }
    }
    if (!ctx.open) {
      run.set(initialOpen, false);
      run.set(automaticTarget, '');
      run.set(cancelled, false);
      run.set(query, '');
    }
    alignment.reconcile(run, false);
    present(run);
    reportPlacement(run);
  });
  def.observe(
    visible,
    def.action('syncLayer', (run) => {
      run.set(layerReady, run.get(visible));
      if (run.get(visible)) {
        alignment.reconcile(run, false);
        present(run);
        return;
      }
      const ctx = run.get(context);
      if (ctx.kind === 'none') return;
      if (ctx.value.open) {
        if (run.get(restoreAfterAbort)) returnFocus(run);
        run.set(restoreAfterAbort, false);
        return;
      }
      if (ctx.value.requestReason === 'escape' || ctx.value.requestReason === 'item.select')
        returnFocus(run);
    })
  );
  def.observe([context, props.position, props.overAnchor, profile], sync);
  def.lifecycle.onCreated(sync);
  const changed = def.action('selectPartsChanged', (run) => {
    if (run.get(connected) && run.get(context).kind === 'some') {
      alignment.reconcile(run, true);
      present(run);
      reportPlacement(run);
    }
  });
  def.anatomy.subscribeParts(SELECT_FAMILY, 'surface', changed);
  def.anatomy.subscribeParts(SELECT_FAMILY, 'viewport', changed);
  def.anatomy.subscribeParts(SELECT_FAMILY, 'item', changed);
  def.anatomy.subscribeParts(SELECT_FAMILY, 'item-text', changed);
  def.anatomy.subscribeParts(SELECT_FAMILY, 'trigger', changed);
  def.anatomy.subscribeParts(SELECT_FAMILY, 'value', changed);
  def.lifecycle.onMounted(
    def.action('mountSelectContent', (run) => {
      run.set(mounted, true);
      alignment.updated(run);
      present(run);
      reportPlacement(run);
      if (run.get(ready) && run.get(alignment.phase) !== 'valid') run.start(entry);
    })
  );
  def.lifecycle.onUpdated(
    def.action('updateSelectContent', (run) => {
      alignment.updated(run);
      present(run);
      reportPlacement(run);
    })
  );
  def.lifecycle.onUnmounted(
    def.action('unmountSelectContent', (run) => {
      run.set(mounted, false);
      run.set(initialOpen, false);
      alignment.unmounted(run);
    })
  );
  def.rule({
    when: (read) => read.get(visible) && !read.get(ready),
    style: tw('invisible pointer-events-none'),
  });
  def.rule({ when: (read) => !read.get(visible) && !read.get(isPresent), style: tw('hidden') });
  return {
    open,
    alignmentFull,
    placedBy,
    transitionState,
    isPresent,
    // Requested input facts, not the resolved collision/alignment position.
    position: props.position,
    side: props.side,
    sideOffset: props.sideOffset,
    asTransition: { configure, controls: presence.controls, owner: presence.owner },
  };
}

function setupContentHook(def: Definition, content?: 'retain') {
  return setupSelectContent(def, {
    position: 'popper',
    overAnchor: false,
    enterDuration: 0,
    leaveDuration: 0,
    content,
  });
}

function projectSelectContentHandle(
  captured: { getState?(name: string): unknown },
  result: ReturnType<typeof setupSelectContent>,
  setPropDefaults: (defaults: Record<string, string | number | boolean>) => void
) {
  return {
    ...result,
    asTransition: {
      ...result.asTransition,
      configure(config: PresenceConfigurePatch & { appear?: boolean }) {
        const { appear, enterDuration, leaveDuration, interrupt, ...presentation } = config;
        setPropDefaults({
          ...(typeof appear === 'boolean' ? { appear } : {}),
          ...(typeof enterDuration === 'number' ? { enterDuration } : {}),
          ...(typeof leaveDuration === 'number' ? { leaveDuration } : {}),
          ...(typeof interrupt === 'string' ? { interrupt } : {}),
        });
        result.asTransition.configure(presentation);
      },
      presentationOwner: result.asTransition.owner().ref,
      transitionState: captured.getState?.('transitionState'),
      isPresent: captured.getState?.('isPresent'),
    },
  };
}

export const asSelectContent = defineAsHook({
  name: 'as-select-content',
  setup: (def) => setupContentHook(def),
  projectHandle: projectSelectContentHandle,
});

const asWebRetainedSelectContent = defineAsHook({
  name: 'as-web-retained-select-content',
  setup: (def) => setupContentHook(def, 'retain'),
  projectHandle: projectSelectContentHandle,
});

function setupContentTemplate(def: Definition, asContent: typeof asSelectContent) {
  asContent();
  def.rule({ when: () => true, style: tw('absolute z-40') });
  // A root without a style is the element of the host. The items stay in place on first opening.
  return (r: import('@proto.ui/core/authoring').Renderer) => r.el('div', {}, [r.slot()]);
}

export default definePrototype({
  name: 'base-select-content',
  setup: (def) => setupContentTemplate(def, asSelectContent),
});

// Explicit four-Web entry: native backends still use the original default.
export const webRetainedSelectContent = definePrototype({
  name: 'base-select-content-web-retained',
  setup: (def) => setupContentTemplate(def, asWebRetainedSelectContent),
});
