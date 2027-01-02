import { afterEach, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core';
import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
import {
  asMessageScrollerJump,
  messageScrollerRoot,
  messageScrollerViewport,
} from '../src/message-scroller';

const captures: {
  jump?: ReturnType<typeof asMessageScrollerJump>;
} = {};
AdaptToWebComponent(messageScrollerRoot, { registerAs: 'capture-message-scroller-root' });
AdaptToWebComponent(messageScrollerViewport, { registerAs: 'capture-message-scroller-viewport' });
AdaptToWebComponent(
  definePrototype({
    name: 'capture-message-scroller-jump',
    setup(def) {
      const capture = asMessageScrollerJump();
      captures.jump = capture;
      capture.getState?.('atEnd')?.setDefault(true);
      capture.getState?.('newContentCount')?.setDefault(0);
      def.lifecycle.onMounted(() => {
        capture.getState?.('atEnd')?.set(false);
        capture.getState?.('newContentCount')?.set(3);
      });
    },
  })
);
afterEach(() => {
  document.body.replaceChildren();
  captures.jump = undefined;
});
it('keeps what a skin writes to the facts of Jump', async () => {
  const root = document.createElement('capture-message-scroller-root');
  root.append(
    document.createElement('capture-message-scroller-viewport'),
    document.createElement('capture-message-scroller-jump')
  );
  document.body.append(root);
  for (let n = 0; n < 24; n++) await Promise.resolve();
  const jump = captures.jump;
  expect(jump).toBeDefined();
  expect(typeof jump?.getState?.('atEnd')?.setDefault).toBe('function');
  expect(jump?.getState?.('atEnd')?.get()).toBe(false);
  expect(jump?.getState?.('newContentCount')?.get()).toBe(3);
});
