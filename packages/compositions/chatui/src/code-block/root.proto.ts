import { definePrototype, tw } from '@proto.ui/core';
import { CODE_BLOCK_FAMILY } from './shared';
import { CODE_BLOCK_ROOT_STYLE_TOKENS } from './styles';
import type { CodeBlockRootExposes, CodeBlockRootProps } from './types';

export const CodeBlockRoot = definePrototype<CodeBlockRootProps, CodeBlockRootExposes>({
  name: 'chatui-code-block-root',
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
    def.anatomy.claim(CODE_BLOCK_FAMILY, { role: 'root' });
    def.feedback.style.use(tw(CODE_BLOCK_ROOT_STYLE_TOKENS));
    return (renderer) => renderer.r.slot();
  },
});
