import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'flex items-center justify-center liquid-functional-demo',
    children: [{ kind: 'proto', prototypeId: 'liquid-glass-toggle', children: ['Bold'] }],
  },
} satisfies DemoSpec;
