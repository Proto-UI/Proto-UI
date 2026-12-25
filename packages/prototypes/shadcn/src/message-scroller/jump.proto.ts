import { definePrototype } from '@proto.ui/core/authoring';
import { asMessageScrollerJump } from '@proto.ui/prototypes-base/message-scroller/jump/proto';
import type { ShadcnStyleProps } from '../style-scope/context';
import { setupMessageJumpPaint04, type ShadcnMessageScrollerJumpSize } from './visual';

export type ShadcnMessageScrollerJumpProps = ShadcnStyleProps & {
  disabled?: boolean;
  size?: ShadcnMessageScrollerJumpSize;
};

const messageScrollerJump = definePrototype({
  name: 'shadcn-message-scroller-jump',
  setup(def) {
    const behavior = asMessageScrollerJump();
    setupMessageJumpPaint04(def, behavior);
    return (r) => r.el('div', {}, [r.slot()]);
  },
});

export { messageScrollerJump, messageScrollerJump as shadcnMessageScrollerJump };
export default messageScrollerJump;
