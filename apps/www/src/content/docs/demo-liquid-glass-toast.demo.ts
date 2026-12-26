import type {
  DemoKeyedChild,
  DemoPublicInstance,
  DemoSpec,
} from '@/components/PrototypePreviewer/demo-types';

const TOAST_COPY = [
  ['Event has been created', 'Sunday, December 03, 2023 at 9:00 AM', 'regular'],
  [
    'Shared album updated',
    'Maya added 6 photos from weekend hiking and tagged two locations in the itinerary.',
    'prominent',
  ],
  ['Reminder scheduled', '15 minutes before the event starts', 'regular'],
  [
    'Backup completed',
    'Encrypted snapshot synced across devices without interrupting active sessions.',
    'regular',
  ],
] as const;

function notification(index: number): DemoKeyedChild {
  const [title, description, prominence] = TOAST_COPY[index % TOAST_COPY.length]!;
  return {
    key: `toast-${index}`,
    node: {
      kind: 'proto',
      prototypeId: 'liquid-glass-toast-root',
      ref: `root-${index}`,
      props: { defaultOpen: false, duration: 5000, prominence },
      children: [
        {
          kind: 'box',
          className: 'flex items-start justify-between gap-3 min-w-0',
          children: [
            {
              kind: 'box',
              className: 'grid gap-0.5 min-w-0',
              children: [
                { kind: 'proto', prototypeId: 'liquid-glass-toast-title', children: [title] },
                {
                  kind: 'proto',
                  prototypeId: 'liquid-glass-toast-description',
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
                  prototypeId: 'liquid-glass-toast-action',
                  ref: `action-${index}`,
                  props: { a11yLabel: `Undo ${title}` },
                  children: ['Undo'],
                },
                {
                  kind: 'proto',
                  prototypeId: 'liquid-glass-toast-close',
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
    className: 'min-w-0 w-full min-h-[380px] flex flex-col items-center justify-start pt-2',
    children: [
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-button',
        ref: 'trigger',
        props: { size: 'lg' },
        children: ['Show Toast'],
      },
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-toast-viewport',
        ref: 'viewport',
        props: { a11yLabel: 'Notifications', position: 'bottom-right' },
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
            kind: 'box',
            ref: 'notifications',
            className: 'contents',
            dynamicChildren: {
              prototypeIds: [
                'liquid-glass-toast-root',
                'liquid-glass-toast-title',
                'liquid-glass-toast-description',
                'liquid-glass-toast-action',
                'liquid-glass-toast-close',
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
          console.error('[Liquid Glass Toast demo] Notification commit failed.', error);
        });
    };

    const pruneTimers = new Map<string, ReturnType<typeof setTimeout>>();

    api.setProps('trigger', {
      onClick: () => {
        if (!alive) return;
        const index = nextId++;
        const ref = `root-${index}`;
        messages.set(ref, {
          child: notification(index),
          onOpenChange: ({ open }) => {
            if (!alive || open || !messages.has(ref) || pruneTimers.has(ref)) return;
            const timer = setTimeout(() => {
              pruneTimers.delete(ref);
              if (!alive || !messages.delete(ref)) return;
              publish();
            }, 300);
            pruneTimers.set(ref, timer);
          },
        });
        publish();
      },
    });
    return () => {
      alive = false;
      for (const timer of pruneTimers.values()) clearTimeout(timer);
      pruneTimers.clear();
      messages.clear();
    };
  },
} satisfies DemoSpec;
