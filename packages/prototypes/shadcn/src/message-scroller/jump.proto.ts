import { definePrototype } from '@proto.ui/core/authoring';
import { asMessageScrollerJump } from '@proto.ui/prototypes-base/message-scroller/jump/proto';
import type { ShadcnStyleProps } from '../style-scope/context';
import { setupMessageJumpPaint04, type ShadcnMessageScrollerJumpSize } from './visual';

export type ShadcnMessageScrollerJumpProps = ShadcnStyleProps & {
  disabled?: boolean;
  size?: ShadcnMessageScrollerJumpSize;
};

const messageScrollerJump = definePrototype({
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'inline-flex',
        vue3: 'inline-flex',
        vue2: 'inline-flex',
        'web-components': 'inline-flex',
        gpui: 'row',
        flutter: 'row',
      },
    },
  },
  name: 'shadcn-message-scroller-jump',
  setup(def) {
    const behavior = asMessageScrollerJump();
    setupMessageJumpPaint04(def, behavior);
    return (r) => r.slot();
  },
});

export { messageScrollerJump, messageScrollerJump as shadcnMessageScrollerJump };
export default messageScrollerJump;
