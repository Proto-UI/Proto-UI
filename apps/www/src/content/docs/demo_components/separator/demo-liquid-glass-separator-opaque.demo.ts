import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

function comparisonRow(label: string, mode: string) {
  return {
    kind: 'box' as const,
    className: 'flex items-center justify-between gap-3',
    children: [
      {
        kind: 'proto' as const,
        prototypeId: 'liquid-glass-text-root',
        rootTag: 'span' as const,
        props: { size: 'sm', weight: 'medium' },
        children: [label],
      },
      {
        kind: 'proto' as const,
        prototypeId: 'liquid-glass-text-root',
        rootTag: 'span' as const,
        props: { size: 'xs', font: 'mono', tone: 'muted' },
        children: [mode],
      },
    ],
  };
}

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'w-full max-w-md',
    children: [
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-surface-root',
        props: {
          variant: 'outline',
          material: 'opaque',
          radius: 'default',
          border: 'all',
        },
        children: [
          {
            kind: 'box',
            className: 'flex flex-col gap-3 p-4',
            children: [
              comparisonRow('Vibrancy', 'material="auto"'),
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-separator-root',
                props: { material: 'auto' },
              },
              comparisonRow('Opaque', 'material="opaque"'),
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-separator-root',
                props: { material: 'opaque' },
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-text-root',
                rootTag: 'span',
                props: { size: 'xs', tone: 'muted', leading: 'relaxed' },
                children: [
                  'Opaque mode forces a solid hairline without translucency, matching Reduce Transparency.',
                ],
              },
            ],
          },
        ],
      },
    ],
  },
} satisfies DemoSpec;
