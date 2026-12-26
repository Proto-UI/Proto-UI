import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'min-w-0 w-full min-h-[300px] flex flex-col items-center justify-start pt-2',
    children: [
      {
        kind: 'box',
        className: 'flex flex-wrap items-center justify-center gap-2',
        children: [
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-button',
            ref: 'openBtn',
            props: { size: 'lg', variant: 'destructive' },
            children: ['Show Persistent Toast'],
          },
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-button',
            ref: 'closeBtn',
            props: { size: 'lg' },
            children: ['Close'],
          },
        ],
      },
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-toast-viewport',
        ref: 'viewport',
        props: {
          a11yLabel: 'Persistent notifications',
        },
        surfaceStyle: {
          position: 'absolute',
          top: 'auto',
          bottom: '16px',
          left: '0px',
          right: '0px',
          marginInline: 'auto',
        },
        children: [
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-toast-root',
            ref: 'root',
            props: {
              open: false,
              duration: 0,
              politeness: 'assertive',
              prominence: 'destructive',
            },
            children: [
              {
                kind: 'box',
                className: 'flex items-start justify-between gap-4 min-w-0',
                children: [
                  {
                    kind: 'box',
                    className: 'grid gap-1 min-w-0',
                    children: [
                      {
                        kind: 'proto',
                        prototypeId: 'liquid-glass-toast-title',
                        children: ['Connection lost'],
                      },
                      {
                        kind: 'proto',
                        prototypeId: 'liquid-glass-toast-description',
                        children: [
                          'Changes are paused until you reconnect or dismiss this notice.',
                        ],
                      },
                    ],
                  },
                  {
                    kind: 'proto',
                    prototypeId: 'liquid-glass-toast-close',
                    children: ['Dismiss'],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  setup({ api }) {
    const setOpen = (next: boolean) => {
      api.setProps('root', { open: next });
    };
    api.setProps('openBtn', {
      onClick: () => setOpen(true),
    });
    api.setProps('closeBtn', {
      onClick: () => setOpen(false),
    });
    api.setProps('root', {
      onOpenChange: (detail: { open?: boolean }) => {
        if (detail && typeof detail.open === 'boolean') setOpen(detail.open);
      },
    });
  },
} satisfies DemoSpec;
