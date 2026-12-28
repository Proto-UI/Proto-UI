import { tw, type AnatomyPartView, type DefHandle, type RunHandle } from '@proto.ui/core';
import { asAccessible, asBoundary, asOverlay, asScrollSurface } from '@proto.ui/hooks';
import { asTransition } from '../tools';
import type { SearchContext, SearchFamilyEnv, SearchItem } from './family';
import { searchIncludes } from './membership';
import type * as T from './types';

export function setupSearchContent(
  def: DefHandle<T.SearchContentProps, T.SearchContentExposes>,
  env: SearchFamilyEnv
) {
  const { slug, inline, isCombobox, family, context, invoke } = env;

  def.anatomy.claim(family, { role: 'content' });
  const scroll = asScrollSurface<T.SearchContentProps>();
  scroll.configure({ axes: 'vertical', projection: 'system' });
  const a11y = asAccessible();
  const id = def.state.string('id', ''),
    open = def.state.bool('open', inline),
    label = def.state.string('label', ''),
    multiSelectable = def.state.bool('multiSelectable', false);
  a11y.id(id);
  a11y.role('listbox');
  a11y.name(label);
  if (isCombobox) {
    a11y.state('multiSelectable', multiSelectable, { when: multiSelectable });
  }
  def.expose.state('open', open);
  def.props.define({
    side: { type: 'enum', empty: 'fallback', options: ['top', 'right', 'bottom', 'left'] },
    align: { type: 'enum', empty: 'fallback', options: ['start', 'center', 'end'] },
    sideOffset: { type: 'number', empty: 'fallback' },
    collisionPadding: { type: 'number', empty: 'fallback' },
  });
  def.props.setDefaults({ side: 'bottom', align: 'start', sideOffset: 4, collisionPadding: 8 });
  const transition = asTransition();
  transition.configure({ enterDuration: 0, leaveDuration: 0 });
  const overlay = inline ? null : asOverlay<T.SearchContentProps>();
  overlay?.configure({
    closeOnEscape: false,
    closeOnOutsidePress: false,
    closeOnFocusOutside: false,
    restore: 'none',
    entry: 'manual',
    anchored: true,
    strategy: 'fixed',
    placement: 'bottom',
    align: 'start',
    sideOffset: 4,
    collisionPadding: 8,
    avoidCollisions: true,
    collisionBoundary: 'clippingAncestors',
    portal: true,
    modal: false,
    layerRole: slug + '-content',
  });
  const boundary = asBoundary();
  if (!inline) boundary.observe('pointer.press');
  let runNow: RunHandle<T.SearchContentProps> | null = null;
  let viewEpoch = 0;
  def.expose.method('__revealActive', (targetId) => {
    const run = runNow;
    const epoch = viewEpoch;
    if (!run) return;
    const current = () => {
      if (runNow !== run || viewEpoch !== epoch) return false;
      let ctx: SearchContext;
      try {
        ctx = run.context.read(context);
      } catch (error) {
        if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return false;
        throw error;
      }
      return (
        ctx.open &&
        !ctx.disabled &&
        !ctx.readOnly &&
        ctx.active === targetId &&
        searchIncludes(ctx.visible, targetId) &&
        runNow === run &&
        viewEpoch === epoch
      );
    };
    if (!current()) return;
    let items: readonly import('@proto.ui/core').AnatomyPartView[];
    try {
      items = run.anatomy.order.partsOf(family, 'item');
    } catch (error) {
      if ((error as { code?: string })?.code === 'ANATOMY_CLAIM_INVALID') return;
      throw error;
    }
    const part = items.find((part) => {
      const raw = part.getExpose('__collectionItem');
      const item = typeof raw === 'function' ? raw() : raw;
      return !!item && (item as SearchItem).id === targetId && !(item as SearchItem).disabled;
    });
    if (part && current()) scroll.request({ kind: 'reveal', axis: 'vertical', family, part });
  });
  const sync = (run: RunHandle<T.SearchContentProps>, ctx: SearchContext) => {
    id.set(ctx.id + '-content', 'reason: search list id');
    label.set(ctx.label, 'reason: search list name');
    open.set(ctx.open, 'reason: search list open');
    multiSelectable.set(ctx.multiple, 'reason: search list multiselectable');
    if (inline) transition.controls.enter();
    else if (ctx.open) overlay?.openOverlay('owner');
    else overlay?.close('owner');
  };
  const position = (run: RunHandle<T.SearchContentProps>) => {
    const p = run.props.get();
    overlay?.updatePosition({
      placement: p.side,
      align: p.align,
      sideOffset: p.sideOffset,
      collisionPadding: p.collisionPadding,
    });
  };
  const syncInputAnchor = (input: AnatomyPartView | null) => {
    if (input) overlay?.registerAnchorPart(input);
    else overlay?.registerAnchor(null);
  };
  def.context.subscribe(context, sync);
  if (!inline) {
    def.anatomy.subscribeParts(family, 'input', (_run, parts) => {
      syncInputAnchor(parts[0] ?? null);
    });
  }
  def.lifecycle.onCreated((run) => {
    position(run);
    sync(run, run.context.read(context));
  });
  overlay?.bindPresence({
    enter: transition.controls.enter,
    leave: transition.controls.leave,
    present: transition.isPresent,
  });
  def.lifecycle.onMounted((run) => {
    viewEpoch++;
    runNow = run;
    if (!inline) {
      let input: AnatomyPartView | undefined;
      try {
        input = run.anatomy.partsOf(family, 'input')[0];
      } catch (error) {
        if ((error as { code?: string })?.code !== 'ANATOMY_CLAIM_INVALID') throw error;
      }
      syncInputAnchor(input ?? null);
    }
    position(run);
    sync(run, run.context.read(context));
  });
  const retireView = () => {
    viewEpoch++;
    runNow = null;
  };
  def.lifecycle.onUnmounted(retireView);
  def.lifecycle.onBeforeDispose(retireView);
  def.props.watch(['side', 'align', 'sideOffset', 'collisionPadding'], position);
  boundary.subscribeOutside(() => {
    if (runNow && open.get()) invoke(runNow, 'close');
  });
  def.rule({
    when: (w) => w.state(transition.isPresent).eq(false),
    intent: (i) => i.feedback.style.use(tw('hidden')),
  });
}
