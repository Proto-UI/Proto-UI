import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

function menuEntry(title: string, subtitle: string) {
  return {
    kind: 'box' as const,
    className: 'flex flex-col gap-0.5 px-1 py-0.5',
    children: [
      {
        kind: 'proto' as const,
        prototypeId: 'liquid-glass-text-root',
        rootTag: 'span' as const,
        props: { size: 'sm', weight: 'medium' },
        children: [title],
      },
      {
        kind: 'proto' as const,
        prototypeId: 'liquid-glass-text-root',
        rootTag: 'span' as const,
        props: { size: 'xs', tone: 'muted' },
        children: [subtitle],
      },
    ],
  };
}

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'w-fit max-w-full',
    children: [
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-surface-root',
        props: {
          variant: 'outline',
          material: 'auto',
          radius: 'default',
          elevation: 'raised',
          border: 'none',
        },
        children: [
          {
            kind: 'box',
            className: 'flex items-center px-3 py-2.5',
            children: [
              menuEntry('Settings', 'Manage preferences'),
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-separator-root',
                className: 'mx-3',
                props: { orientation: 'vertical' },
              },
              menuEntry('Account', 'Profile & security'),
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-separator-root',
                className: 'mx-3 hidden md:block',
                props: { orientation: 'vertical' },
              },
              {
                kind: 'box',
                className: 'hidden flex-col md:flex',
                children: [menuEntry('Help', 'Support & docs')],
              },
            ],
          },
        ],
      },
    ],
  },
} satisfies DemoSpec;
