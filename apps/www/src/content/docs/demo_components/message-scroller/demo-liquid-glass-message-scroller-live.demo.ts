import type {
  DemoKeyedChild,
  DemoNode,
  DemoSpec,
} from '../../../../components/PrototypePreviewer/demo-types';

type GlassMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
};

const INITIAL: readonly GlassMessage[] = [
  {
    id: 'lg1',
    role: 'user',
    text: 'Can the floating Jump pill highlight when new messages arrive?',
  },
  {
    id: 'lg2',
    role: 'assistant',
    text: 'Yes. It stays regular glass while you are caught up and promotes when replies arrive above.',
  },
  { id: 'lg3', role: 'user', text: 'Let me scroll up and try it right now.' },
  {
    id: 'lg4',
    role: 'assistant',
    text: 'Scroll up slightly, then tap Send reply below to promote the capsule.',
  },
];

const QUEUED: readonly GlassMessage[] = [
  {
    id: 'lg5',
    role: 'assistant',
    text: 'New reply 1: The capsule switched to prominent styling while unread messages are waiting.',
  },
  {
    id: 'lg6',
    role: 'assistant',
    text: 'New reply 2: Tap the floating glass capsule to return to the latest message.',
  },
  {
    id: 'lg7',
    role: 'assistant',
    text: 'New reply 3: Caught up again — end-follow is active.',
  },
];

function toItem(msg: GlassMessage): DemoKeyedChild {
  const isUser = msg.role === 'user';
  const bubbleSurface = isUser
    ? 'max-w-[80%] rounded-[20px] rounded-ee-[5px] bg-primary px-3.5 py-2 text-primary-foreground'
    : 'max-w-[86%] rounded-[20px] rounded-es-[5px] bg-secondary px-3.5 py-2 text-secondary-foreground';
  const node: DemoNode = {
    kind: 'box',
    className: isUser ? 'flex justify-end' : 'flex justify-start',
    children: [
      {
        kind: 'box',
        className: bubbleSurface,
        children: [
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-text-root',
            rootTag: 'span',
            props: { size: 'sm', tone: 'inherit', leading: 'relaxed' },
            children: [msg.text],
          },
        ],
      },
    ],
  };
  return { key: msg.id, node };
}

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'mx-auto flex w-full max-w-lg flex-col gap-3.5',
    children: [
      {
        kind: 'box',
        className: 'h-80 w-full',
        children: [
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-message-scroller-root',
            ref: 'lgLiveRoot',
            props: { newContentCount: 0, a11yLabel: 'Live messages' },
            children: [
              {
                kind: 'box',
                className:
                  'flex items-center justify-between gap-3 border-b border-border/60 px-4 py-2.5',
                children: [
                  {
                    kind: 'box',
                    className: 'flex items-center gap-2',
                    children: [
                      {
                        kind: 'proto',
                        prototypeId: 'lucide-sparkles-icon',
                        props: { size: 15 },
                      },
                      {
                        kind: 'proto',
                        prototypeId: 'liquid-glass-text-root',
                        rootTag: 'span',
                        props: { size: 'sm', weight: 'semibold', font: 'heading' },
                        children: ['Liquid Glass Messages'],
                      },
                    ],
                  },
                  {
                    kind: 'box',
                    attrs: { role: 'status', 'aria-live': 'polite' },
                    children: [
                      {
                        kind: 'proto',
                        prototypeId: 'liquid-glass-text-root',
                        rootTag: 'span',
                        ref: 'lgLiveStatus',
                        className: 'tabular-nums',
                        props: { size: 'xs', tone: 'muted' },
                        children: ['4 messages · regular glass'],
                      },
                    ],
                  },
                ],
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-message-scroller-viewport',
                ref: 'lgLiveViewport',
                children: [
                  {
                    kind: 'box',
                    ref: 'lgLiveSlot',
                    className: 'flex flex-col gap-3 px-4 pt-3.5 pb-16',
                    dynamicChildren: { prototypeIds: ['liquid-glass-text-root'] },
                  },
                ],
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-message-scroller-jump',
                ref: 'lgLiveJump',
                props: { variant: 'regular' },
                children: [
                  {
                    kind: 'box',
                    className: 'inline-flex items-center gap-1.5',
                    children: [
                      {
                        kind: 'proto',
                        prototypeId: 'lucide-arrow-down-icon',
                        props: { size: 14 },
                      },
                      {
                        kind: 'proto',
                        prototypeId: 'liquid-glass-text-root',
                        rootTag: 'span',
                        ref: 'lgLiveJumpLabel',
                        props: { size: 'xs', weight: 'medium', tone: 'inherit' },
                        children: ['Jump to latest'],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        kind: 'box',
        className: 'flex flex-wrap items-center justify-between gap-3',
        children: [
          {
            kind: 'box',
            className: 'min-w-[12rem] flex-1',
            children: [
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-text-root',
                rootTag: 'span',
                props: { size: 'xs', tone: 'muted' },
                children: ['Scroll up, then send a reply to promote the floating glass capsule.'],
              },
            ],
          },
          {
            kind: 'box',
            className: 'flex items-center gap-2.5',
            children: [
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-button',
                ref: 'lgSendBtn',
                props: { variant: 'prominent' },
                children: [
                  {
                    kind: 'proto',
                    prototypeId: 'lucide-send-horizontal-icon',
                    props: { size: 15 },
                  },
                  { kind: 'box', tag: 'span', children: ['Send reply'] },
                ],
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-button',
                ref: 'lgResetBtn',
                props: { variant: 'regular' },
                children: [
                  {
                    kind: 'proto',
                    prototypeId: 'lucide-rotate-ccw-icon',
                    props: { size: 15 },
                  },
                  { kind: 'box', tag: 'span', children: ['Reset'] },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  setup({ refs, api }) {
    let items: GlassMessage[] = [...INITIAL];
    let index = 0;
    let unread = 0;

    const sync = () => {
      const variant = unread > 0 ? 'prominent' : 'regular';
      api.setProps('lgLiveRoot', { newContentCount: unread });
      api.setProps('lgLiveJump', { variant });
      refs.lgLiveStatus.textContent = `${items.length} messages · ${variant} glass`;
      refs.lgLiveJumpLabel.textContent =
        unread > 0
          ? `${unread} new ${unread === 1 ? 'message' : 'messages'}`
          : 'Jump to latest';
      api.setProps('lgSendBtn', { disabled: index >= QUEUED.length });
    };

    const render = () => {
      void api.setChildren?.('lgLiveSlot', items.map(toItem));
    };

    render();
    sync();

    api.setProps('lgSendBtn', {
      onClick: () => {
        const next = QUEUED[index];
        if (!next) return;
        const exposes = api.getExposes('lgLiveViewport');
        const atEndState = exposes?.atEnd as { get?: () => boolean } | undefined;
        const isAtEnd = typeof atEndState?.get === 'function' ? Boolean(atEndState.get()) : true;
        items = [...items, next];
        index += 1;
        if (!isAtEnd) unread += 1;
        render();
        sync();
      },
    });

    api.setProps('lgLiveJump', {
      onClick: () => {
        unread = 0;
        sync();
      },
    });

    api.setProps('lgResetBtn', {
      onClick: () => {
        items = [...INITIAL];
        index = 0;
        unread = 0;
        render();
        sync();
      },
    });
  },
} satisfies DemoSpec;
