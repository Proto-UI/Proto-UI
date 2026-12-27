import { definePrototype, tw } from '@proto.ui/core';
import { MESSAGE_FAMILY } from './shared';
import { MESSAGE_LEADING_STYLE_TOKENS } from './styles';
import type { MessageLeadingExposes, MessageLeadingProps } from './types';

export const MessageLeading = definePrototype<MessageLeadingProps, MessageLeadingExposes>({
  name: 'chatui-message-leading',
  rootSurface: {
    resolution: { kind: 'host' },
    layout: {
      kind: 'explicit',
      targets: {
        react: 'flex',
        vue3: 'flex',
        vue2: 'flex',
        'web-components': 'flex',
        gpui: 'box',
        flutter: 'box',
      },
    },
  },
  setup(def) {
    def.anatomy.claim(MESSAGE_FAMILY, { role: 'leading' });
    def.feedback.style.use(tw(MESSAGE_LEADING_STYLE_TOKENS));
    return (renderer) => renderer.r.slot();
  },
});
