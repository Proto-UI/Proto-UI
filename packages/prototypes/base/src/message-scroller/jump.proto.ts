import {
  defineAsHook,
  definePrototype,
  type AsHook,
  type Definition,
  type Focusable,
  type StateHandle,
} from '@proto.ui/core/authoring';
import { asButton } from '../button/button.proto';
import { MESSAGE_SCROLLER_CONTEXT, MESSAGE_SCROLLER_FAMILY } from './authoring';

export type { MessageScrollerContext } from './authoring';
export { MESSAGE_SCROLLER_CONTEXT } from './authoring';

export type MessageScrollerJumpHookResult = {
  readonly disabled: StateHandle<boolean>;
  readonly hovered: StateHandle<boolean>;
  readonly focused: Focusable['focused'];
  readonly focusVisible: Focusable['focusVisible'];
  readonly pressed: StateHandle<boolean>;
  readonly atEnd: StateHandle<boolean>;
  readonly newContentCount: StateHandle<number>;
};

function setupJump(def: Definition) {
  const button = asButton();
  def.anatomy.claim(MESSAGE_SCROLLER_FAMILY, { role: 'jump' });
  const context = def.context.consumeOptional(MESSAGE_SCROLLER_CONTEXT);
  const atEnd = def.state.define<boolean>('atEnd', { initialize: () => true });
  const count = def.state.define<number>('newContentCount', { initialize: () => 0 });
  def.expose.state('atEnd', atEnd);
  def.expose.state('newContentCount', count);

  const sync = def.action('messageScrollerJumpSyncContext', (run) => {
    const consumed = run.get(context);
    if (consumed.kind !== 'some') return;
    run.set(atEnd, consumed.value.atEnd);
    run.set(count, consumed.value.newContentCount);
  });
  def.observe(context, sync);
  def.lifecycle.onCreated(sync);

  const execute = def.action('messageScrollerJumpExecute', (run) => {
    if (run.get(button.disabled)) return;
    if (run.get(context).kind !== 'some') return;
    const views = run.anatomy.order.partsOf(MESSAGE_SCROLLER_FAMILY, 'viewport');
    if (views.length === 0) return;
    const viewport = views.at(0);
    const mode = viewport.get('readingMode');
    if (mode === 'following' || mode === 'history' || mode === 'interacting') {
      viewport.call('resumeReading');
      return;
    }
    viewport.call('jumpToEnd');
  });
  // Registered after the composed Button activation action so an outward click
  // listener may synchronously disable Jump before the command rechecks.
  def.event.on('press.commit', execute);

  return {
    disabled: button.disabled,
    hovered: button.hovered,
    focused: button.focused,
    focusVisible: button.focusVisible,
    pressed: button.pressed,
    atEnd,
    newContentCount: count,
  };
}

export const asMessageScrollerJump: AsHook<MessageScrollerJumpHookResult> = defineAsHook({
  name: 'as-message-scroller-jump',
  setup: setupJump,
});

const messageScrollerJump = definePrototype({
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
  name: 'base-message-scroller-jump',
  setup() {
    asMessageScrollerJump();
    return (r) => r.slot();
  },
});

export default messageScrollerJump;
