import type {
  DemoKeyedChild,
  DemoPublicInstance,
  DemoSpec,
} from '@/components/PrototypePreviewer/demo-types';

const TOAST_COPY = [
  ['Event has been created', 'Sunday, December 03, 2023 at 9:00 AM', 'default'],
  [
    'Build pipeline green',
    'All 4 packages compiled cleanly and published snapshots for preview review.',
    'success',
  ],
  ['Invite dispatched', 'Shared with 4 team members', 'info'],
  [
    'Rate limit approaching',
    'Background worker queued the remaining sync jobs for the next window.',
    'warning',
  ],
] as const;

function notification(index: number): DemoKeyedChild {
  const [title, description, type] = TOAST_COPY[index % TOAST_COPY.length]!;
  return {
    key: `toast-${index}`,
    node: {
      kind: 'proto',
      prototypeId: 'brutalist-toast-root',
      ref: `root-${index}`,
      props: { defaultOpen: false, duration: 5000, type },
      children: [
        {
          kind: 'box',
          className: 'flex items-start justify-between gap-3 min-w-0',
          children: [
            {
              kind: 'box',
              className: 'grid gap-1 min-w-0',
              children: [
                { kind: 'proto', prototypeId: 'brutalist-toast-title', children: [title] },
                {
                  kind: 'proto',
                  prototypeId: 'brutalist-toast-description',
                  children: [description],
                },
              ],
            },
            {
              kind: 'box',
              className: 'flex items-center gap-2 shrink-0',
              children: [
                {
                  kind: 'proto',
                  prototypeId: 'brutalist-toast-action',
                  ref: `action-${index}`,
                  props: { a11yLabel: `Undo ${title}` },
                  children: ['Undo'],
                },
                {
                  kind: 'proto',
                  prototypeId: 'brutalist-toast-close',
                  ref: `close-${index}`,
                  children: ['Dismiss'],
                },
              ],
            },
          ],
        },
      ],
    },
  };
}

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'min-w-0 flex items-center justify-center p-4',
    children: [
      {
        kind: 'proto',
        prototypeId: 'brutalist-button',
        ref: 'trigger',
        children: ['Show Toast'],
      },
      {
        kind: 'proto',
        prototypeId: 'brutalist-toast-viewport',
        ref: 'viewport',
        props: { a11yLabel: 'Notifications', position: 'bottom-right' },
        children: [
          {
            kind: 'box',
            ref: 'notifications',
            className: 'contents',
            dynamicChildren: {
              prototypeIds: [
                'brutalist-toast-root',
                'brutalist-toast-title',
                'brutalist-toast-description',
                'brutalist-toast-action',
                'brutalist-toast-close',
              ],
            },
          },
        ],
      },
    ],
  },
  setup({ api }) {
    if (!api.setChildren) throw new Error('Toast demo requires keyed child commits.');
    let alive = true;
    let nextId = 0;
    const messages = new Map<
      string,
      {
        child: DemoKeyedChild;
        onOpenChange: (payload: { open: boolean }) => void;
        instance?: DemoPublicInstance;
      }
    >();

    const publish = () => {
      if (!alive) return;
      void api.setChildren!(
        'notifications',
        [...messages.values()].map((message) => message.child)
      )
        .then((result) => {
          if (!alive || result !== 'committed') return;
          for (const [ref, message] of messages) {
            const instance = api.getPublicInstance?.(ref);
            if (!instance || message.instance === instance) continue;
            api.setProps(ref, { onOpenChange: message.onOpenChange });
            message.instance = instance;
            api.call(ref, 'openToast');
          }
        })
        .catch((error) => {
          console.error('[Brutalist Toast demo] Notification commit failed.', error);
        });
    };

    api.setProps('trigger', {
      onClick: () => {
        if (!alive) return;
        const index = nextId++;
        const ref = `root-${index}`;
        messages.set(ref, {
          child: notification(index),
          onOpenChange: ({ open }) => {
            if (!alive || open || !messages.delete(ref)) return;
            publish();
          },
        });
        publish();
      },
    });
    return () => {
      alive = false;
      messages.clear();
    };
  },
} satisfies DemoSpec;
