import { definePrototype, tw } from '@proto.ui/core';
import { MESSAGE_FAMILY } from './shared';
import { MESSAGE_FOOTER_STYLE_TOKENS } from './styles';
import type { MessageFooterExposes, MessageFooterProps } from './types';

export const MessageFooter = definePrototype<MessageFooterProps, MessageFooterExposes>({
  name: 'chatui-message-footer',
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
    def.anatomy.claim(MESSAGE_FAMILY, { role: 'footer' });
    def.feedback.style.use(tw(MESSAGE_FOOTER_STYLE_TOKENS));
    return (renderer) => renderer.r.slot();
  },
});
