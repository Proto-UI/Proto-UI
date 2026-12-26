import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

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
          material: 'auto',
          radius: 'default',
          elevation: 'raised',
          border: 'none',
        },
        children: [
          {
            kind: 'box',
            className: 'flex flex-col gap-3 p-4',
            children: [
              {
                kind: 'box',
                className: 'flex flex-col gap-1',
                children: [
                  {
                    kind: 'proto',
                    prototypeId: 'liquid-glass-text-root',
                    rootTag: 'span',
                    props: { size: 'base', weight: 'semibold', font: 'heading', leading: 'snug' },
                    children: ['Proto UI'],
                  },
                  {
                    kind: 'proto',
                    prototypeId: 'liquid-glass-text-root',
                    rootTag: 'span',
                    props: { size: 'sm', tone: 'muted' },
                    children: ['الأساس لنظام التصميم الخاص بك'],
                  },
                ],
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-separator-root',
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-text-root',
                rootTag: 'span',
                props: { size: 'sm', leading: 'relaxed' },
                children: [
                  'مجموعة من المكونات القابلة للتخصيص والتوسيع والبناء عليها.',
                ],
              },
            ],
          },
        ],
      },
    ],
  },
} satisfies DemoSpec;
