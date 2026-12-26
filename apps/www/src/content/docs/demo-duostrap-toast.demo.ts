import type {
  DemoKeyedChild,
  DemoPublicInstance,
  DemoSpec,
} from '@/components/PrototypePreviewer/demo-types';

const TOAST_COPY = [
  ['Event has been created', 'Sunday, December 03, 2023 at 9:00 AM', 'default'],
  [
    'Heads up!',
    'Your workspace preferences were synced and the updated stylesheet is now active.',
    'info',
  ],
  ['Changes saved', 'All form entries were stored cleanly.', 'success'],
] as const;

function notification(index: number): DemoKeyedChild {
  const [title, description, variant] = TOAST_COPY[index % TOAST_COPY.length]!;
  return {
    key: `toast-${index}`,
    node: {
      kind: 'proto',
      prototypeId: 'duostrap-toast-root',
      ref: `root-${index}`,
      props: { defaultOpen: false, duration: 5000, variant },
      children: [
        {
          kind: 'proto',
          prototypeId: 'duostrap-toast-close',
          ref: `close-${index}`,
          children: [{ kind: 'proto', prototypeId: 'lucide-x-icon', props: { size: 14 } }],
        },
        { kind: 'proto', prototypeId: 'duostrap-toast-title', children: [title] },
        { kind: 'proto', prototypeId: 'duostrap-toast-description', children: [description] },
        {
          kind: 'proto',
          prototypeId: 'duostrap-toast-action',
          ref: `action-${index}`,
          props: { a11yLabel: `Undo ${title}` },
          children: ['Undo'],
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
        prototypeId: 'duostrap-button',
        ref: 'trigger',
        children: ['Show Toast'],
      },
      {
        kind: 'proto',
        prototypeId: 'duostrap-toast-viewport',
        ref: 'viewport',
        props: { a11yLabel: 'Notifications', position: 'bottom-right' },
        children: [
          {
            kind: 'box',
            ref: 'notifications',
            className: 'contents',
            dynamicChildren: {
              prototypeIds: [
                'duostrap-toast-root',
                'duostrap-toast-title',
                'duostrap-toast-description',
                'duostrap-toast-action',
                'duostrap-toast-close',
                'lucide-x-icon',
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
          console.error('[Duostrap Toast demo] Notification commit failed.', error);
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
