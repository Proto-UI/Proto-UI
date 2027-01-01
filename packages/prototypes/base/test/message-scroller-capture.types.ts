import { asMessageScrollerJump } from '../src/message-scroller';

// The Jump's own presentation copy is authored state, not a host fact handle.
function jumpCapture(jump: ReturnType<typeof asMessageScrollerJump>) {
  jump.getState?.('atEnd')?.setDefault(false);
  jump.getState?.('atEnd')?.set(true);
  jump.getState?.('newContentCount')?.setDefault(0);
  jump.getState?.('newContentCount')?.set(2);
}
void jumpCapture;
