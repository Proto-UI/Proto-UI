import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'flex min-w-0 flex-wrap items-center justify-center gap-4',
    children: [
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-alert-dialog-root',
        ref: 'root',
        props: {
          open: false,
          a11yLabel: 'Archive workspace confirmation',
        },
        children: [
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-alert-dialog-trigger',
            children: ['Archive Workspace'],
          },
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-alert-dialog-mask',
          },
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-alert-dialog-content',
            children: [
              {
                kind: 'box',
                className: 'grid gap-1.5',
                children: [
                  {
                    kind: 'proto',
                    prototypeId: 'liquid-glass-alert-dialog-title',
                    children: ['Archive this workspace?'],
                  },
                  {
                    kind: 'proto',
                    prototypeId: 'liquid-glass-alert-dialog-description',
                    children: [
                      'Members will keep read-only access until an administrator restores the workspace.',
                    ],
                  },
                ],
              },
              {
                kind: 'box',
                className: 'grid grid-cols-2 gap-2',
                children: [
                  {
                    kind: 'proto',
                    prototypeId: 'liquid-glass-alert-dialog-cancel',
                    children: ['Cancel'],
                  },
                  {
                    kind: 'proto',
                    prototypeId: 'liquid-glass-alert-dialog-action',
                    ref: 'action',
                    props: { variant: 'regular' },
                    children: ['Archive'],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        kind: 'box',
        tag: 'span',
        ref: 'status',
        className: 'text-[0.9375rem] leading-5 text-foreground',
        attrs: { role: 'status', 'aria-live': 'polite' },
        children: ['Status: Active'],
      },
    ],
  },
  setup({ refs, api }) {
    let archived = false;
    api.setProps('action', {
      variant: 'regular',
      onAction: () => {
        archived = true;
        refs.status.textContent = 'Status: Archived';
      },
    });
    api.setProps('root', {
      onOpenChange: (detail: { open: boolean }) => {
        api.setProps('root', { open: detail.open });
        if (!detail.open && !archived) {
          refs.status.textContent = 'Status: Active';
        }
      },
    });
  },
} satisfies DemoSpec;
