import type {
  MessageScrollerRootProps,
  MessageScrollerRootExposes,
  MessageScrollerRootAsHookContract,
  MessageScrollerViewportProps,
  MessageScrollerViewportExposes,
  MessageScrollerViewportAsHookContract,
  MessageScrollerJumpProps,
  MessageScrollerJumpExposes,
  MessageScrollerJumpAsHookContract,
} from './types';
export type * from './types';
import {
  createAnatomyFamily,
  createContextKey,
  defineAsHook,
  definePrototype,
  type DefHandle,
  type RunHandle,
} from '@proto.ui/core';
import { asScrollSurface, asAccessible } from '@proto.ui/hooks';
import { asScrollAreaRoot, asScrollAreaViewport } from '../scroll-area';
import { asButton } from '../button';
export const MESSAGE_SCROLLER_FAMILY = createAnatomyFamily('base-message-scroller', {
  roles: {
    root: { cardinality: { min: 1, max: 1 } },
    viewport: { cardinality: { min: 1, max: 1 } },
    jump: { cardinality: { min: 0, max: 1 } },
  },
});
export const MESSAGE_SCROLLER_CONTEXT = createContextKey<{
  atEnd: boolean;
  following: string;
  newContentCount: number;
  a11yLabel: string;
}>('base-message-scroller');
function setupRoot(def: DefHandle<MessageScrollerRootProps, MessageScrollerRootExposes>) {
  asScrollAreaRoot();
  def.anatomy.claim(MESSAGE_SCROLLER_FAMILY, { role: 'root' });
  def.props.define({ newContentCount: { type: 'number' }, a11yLabel: { type: 'string' } });
  def.props.setDefaults({ newContentCount: 0, a11yLabel: 'Messages' });
  def.context.provide(MESSAGE_SCROLLER_CONTEXT, {
    atEnd: true,
    following: 'pending',
    newContentCount: 0,
    a11yLabel: 'Messages',
  });
  def.context.subscribe(MESSAGE_SCROLLER_CONTEXT);
  const sync = (run: RunHandle<MessageScrollerRootProps>) => {
    const c = run.context.read(MESSAGE_SCROLLER_CONTEXT);
    const p = run.props.get();
    run.context.update(MESSAGE_SCROLLER_CONTEXT, {
      ...c,
      newContentCount: Math.max(
        0,
        Math.trunc(Number.isFinite(p.newContentCount) ? p.newContentCount! : 0)
      ),
      a11yLabel: p.a11yLabel ?? 'Messages',
    });
  };
  def.lifecycle.onCreated(sync);
  def.props.watchAll(sync);
}
export const asMessageScrollerRoot = defineAsHook<
  MessageScrollerRootProps,
  MessageScrollerRootExposes,
  MessageScrollerRootAsHookContract
>({
  name: 'as-message-scroller-root',
  setup: setupRoot,
});
export const messageScrollerRoot = definePrototype({
  name: 'base-message-scroller-root',
  setup: setupRoot,
});
function setupViewport(
  def: DefHandle<MessageScrollerViewportProps, MessageScrollerViewportExposes>
) {
  asScrollAreaViewport();
  def.anatomy.claim(MESSAGE_SCROLLER_FAMILY, { role: 'viewport' });
  const label = def.state.string('a11yLabel', 'Messages');
  def.context.trySubscribe(MESSAGE_SCROLLER_CONTEXT, (run) => {
    const next = run.context.tryRead(MESSAGE_SCROLLER_CONTEXT);
    if (next) label.set(next.a11yLabel, 'message scroller name');
  });
  const scroll = asScrollSurface();
  scroll.configure({
    axes: 'vertical',
    endFollow: Object.freeze({ mode: 'while-at-end', axis: 'vertical' as const }),
    anchor: Object.freeze({ mode: 'preserve-visible', axis: 'vertical' as const }),
  });
  def.expose.state('atEnd', scroll.vertical.atEnd);
  def.expose.state('following', scroll.endFollow.state);
  def.expose.state('requestStatus', scroll.endFollow.requestStatus);
  def.expose.method('jumpToEnd', () => {
    scroll.request({ kind: 'to-end', axis: 'vertical' });
  });
  def.expose.method('pauseFollowing', () => scroll.pauseFollowing());
  const publish = (run: RunHandle<any>) => {
    const c = run.context.tryRead(MESSAGE_SCROLLER_CONTEXT);
    if (!c) return;
    label.set(c.a11yLabel, 'message scroller name');
    const latest = run.context.tryRead(MESSAGE_SCROLLER_CONTEXT);
    if (!latest) return;
    const atEnd = scroll.vertical.atEnd.get();
    const following = scroll.endFollow.state.get();
    if (atEnd !== latest.atEnd || following !== latest.following)
      run.context.tryUpdate(MESSAGE_SCROLLER_CONTEXT, (prev) => ({
        ...prev,
        atEnd,
        following,
      }));
  };
  scroll.vertical.atEnd.watch((run, e) => {
    if (e.type === 'next') publish(run);
  });
  scroll.endFollow.state.watch((run, e) => {
    if (e.type === 'next') publish(run);
  });
  def.lifecycle.onCreated((run) => {
    const c = run.context.tryRead(MESSAGE_SCROLLER_CONTEXT);
    if (c) label.set(c.a11yLabel, 'message scroller name');
  });
  def.lifecycle.onMounted(publish);
  const a11y = asAccessible();
  a11y.role('region');
  a11y.name(label);
}
export const asMessageScrollerViewport = defineAsHook<
  MessageScrollerViewportProps,
  MessageScrollerViewportExposes,
  MessageScrollerViewportAsHookContract
>({
  name: 'as-message-scroller-viewport',
  setup: setupViewport,
});
export const messageScrollerViewport = definePrototype({
  name: 'base-message-scroller-viewport',
  setup: setupViewport,
});
function setupJump(def: DefHandle<MessageScrollerJumpProps, MessageScrollerJumpExposes>) {
  const button = asButton();
  def.anatomy.claim(MESSAGE_SCROLLER_FAMILY, { role: 'jump' });
  const atEnd = def.state.bool('atEnd', true),
    count = def.state.numberDiscrete('newContentCount', 0);
  def.expose.state('atEnd', atEnd);
  def.expose.state('newContentCount', count);
  const sync = (run: RunHandle<any>) => {
    const c = run.context.read(MESSAGE_SCROLLER_CONTEXT);
    atEnd.set(c.atEnd, 'message scroller end fact');
    count.set(c.newContentCount, 'application new-content count');
  };
  const syncIfConnected = (run: RunHandle<any>) => {
    try {
      sync(run);
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_DISCONNECTED') return;
      throw error;
    }
  };
  def.context.subscribe(MESSAGE_SCROLLER_CONTEXT, sync);
  def.lifecycle.onCreated(sync);
  def.lifecycle.onMounted(syncIfConnected);
  def.lifecycle.onUpdated(syncIfConnected);
  def.event.on('press.commit', (run) => {
    if (button.stateHandles!.disabled.get()) return;
    let viewport;
    try {
      viewport = run.anatomy.partsOf(MESSAGE_SCROLLER_FAMILY, 'viewport')[0];
    } catch (error) {
      if ((error as { code?: string })?.code === 'ANATOMY_CLAIM_INVALID') return;
      throw error;
    }
    const fn = viewport?.getExpose('resumeReading') ?? viewport?.getExpose('jumpToEnd');
    if (typeof fn === 'function') fn();
  });
}
export const asMessageScrollerJump = defineAsHook<
  MessageScrollerJumpProps,
  MessageScrollerJumpExposes,
  MessageScrollerJumpAsHookContract
>({
  name: 'as-message-scroller-jump',
  setup: setupJump,
});
export const messageScrollerJump = definePrototype({
  name: 'base-message-scroller-jump',
  setup: setupJump,
});
