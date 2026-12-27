import type {
  MessageScrollerRootProps,
  MessageScrollerRootExposes,
  MessageScrollerRootAsHookContract,
  MessageScrollerViewportProps,
  MessageScrollerViewportExposes,
  MessageScrollerViewportAsHookContract,
} from './types';
export type * from './types';
import {
  type createContextKey,
  defineAsHook,
  definePrototype,
  type DefHandle,
  type RunHandle,
} from '@proto.ui/core';
import { asScrollSurface, asAccessible } from '@proto.ui/hooks';
import { asScrollAreaRoot, asScrollAreaViewport } from '../scroll-area';
import {
  MESSAGE_SCROLLER_FAMILY,
  MESSAGE_SCROLLER_CONTEXT as AUTHORING_MESSAGE_SCROLLER_CONTEXT,
  messageScrollerContextPayload,
  type MessageScrollerContext,
} from './authoring';
export { MESSAGE_SCROLLER_FAMILY };
export const MESSAGE_SCROLLER_CONTEXT = AUTHORING_MESSAGE_SCROLLER_CONTEXT as unknown as ReturnType<
  typeof createContextKey<MessageScrollerContext>
>;
export type { MessageScrollerContext };
function setupRoot(def: DefHandle<MessageScrollerRootProps, MessageScrollerRootExposes>) {
  asScrollAreaRoot();
  def.anatomy.claim(MESSAGE_SCROLLER_FAMILY, { role: 'root' });
  def.props.define({ newContentCount: { type: 'number' }, a11yLabel: { type: 'string' } });
  def.props.setDefaults({ newContentCount: 0, a11yLabel: 'Messages' });
  def.context.provide(
    MESSAGE_SCROLLER_CONTEXT,
    messageScrollerContextPayload({
      atEnd: true,
      following: 'pending',
      newContentCount: 0,
      a11yLabel: 'Messages',
    })
  );
  def.context.subscribe(MESSAGE_SCROLLER_CONTEXT);
  const sync = (run: RunHandle<MessageScrollerRootProps>) => {
    const c = run.context.read(MESSAGE_SCROLLER_CONTEXT) as MessageScrollerContext;
    const p = run.props.get();
    run.context.update(
      MESSAGE_SCROLLER_CONTEXT,
      messageScrollerContextPayload(c, {
        newContentCount: Math.max(
          0,
          Math.trunc(Number.isFinite(p.newContentCount) ? p.newContentCount! : 0)
        ),
        a11yLabel: p.a11yLabel ?? 'Messages',
      })
    );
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
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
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
      run.context.tryUpdate(MESSAGE_SCROLLER_CONTEXT, (prev) =>
        messageScrollerContextPayload(prev, { atEnd, following })
      );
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
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'block',
        vue3: 'block',
        vue2: 'block',
        'web-components': 'block',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  name: 'base-message-scroller-viewport',
  setup: setupViewport,
});
