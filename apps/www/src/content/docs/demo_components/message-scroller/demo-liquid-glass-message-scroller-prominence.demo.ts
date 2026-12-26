import type { DemoSpec } from '../../../../components/PrototypePreviewer/demo-types';

const NOTES = [
  'Regular prominence keeps the floating capsule quiet until there is something new.',
  'Unread replies promote the capsule to tinted accent glass so it stands out over text.',
  'Disabled controls withdraw elevation cleanly instead of washing out with opacity.',
  'Bubbles sit on the content layer while glass belongs only to floating controls.',
  'Concentric bubble corners pair a 20px radius with a compact 5px tail corner.',
  'Scroll the list to watch messages pass beneath the floating optical capsule.',
];

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'mx-auto flex w-full max-w-lg flex-col gap-3.5',
    children: [
      {
        kind: 'box',
        className: 'h-64 w-full',
        children: [
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-message-scroller-root',
            props: { a11yLabel: 'Prominence notes', newContentCount: 2 },
            children: [
              {
                kind: 'box',
                className:
                  'flex items-center justify-between gap-3 border-b border-border/60 px-4 py-2.5',
                children: [
                  {
                    kind: 'proto',
                    prototypeId: 'liquid-glass-text-root',
                    rootTag: 'span',
                    props: { size: 'sm', weight: 'semibold', font: 'heading' },
                    children: ['Glass Prominence'],
                  },
                  {
                    kind: 'box',
                    attrs: { role: 'status', 'aria-live': 'polite' },
                    children: [
                      {
                        kind: 'proto',
                        prototypeId: 'liquid-glass-text-root',
                        rootTag: 'span',
                        ref: 'lgPromStatus',
                        props: { size: 'xs', tone: 'muted' },
                        children: ['variant: prominent'],
                      },
                    ],
                  },
                ],
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-message-scroller-viewport',
                children: [
                  {
                    kind: 'box',
                    className: 'flex flex-col gap-2.5 px-4 pt-3 pb-16',
                    children: NOTES.map((note) => ({
                      kind: 'box' as const,
                      className: 'rounded-[16px] bg-muted px-3.5 py-2.5',
                      children: [
                        {
                          kind: 'proto' as const,
                          prototypeId: 'liquid-glass-text-root',
                          rootTag: 'span' as const,
                          props: { size: 'sm', tone: 'default', leading: 'relaxed' },
                          children: [note],
                        },
                      ],
                    })),
                  },
                ],
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-message-scroller-jump',
                ref: 'lgPromJump',
                props: { variant: 'prominent', disabled: false },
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
                        props: { size: 'xs', weight: 'medium', tone: 'inherit' },
                        children: ['2 new notes'],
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
                children: ['Compare prominence and disabled glass without losing label contrast.'],
              },
            ],
          },
          {
            kind: 'box',
            className: 'flex flex-wrap items-center gap-2.5',
            children: [
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-button',
                ref: 'lgVariantToggleBtn',
                props: { variant: 'regular' },
                children: [
                  {
                    kind: 'proto',
                    prototypeId: 'lucide-sparkles-icon',
                    props: { size: 15 },
                  },
                  {
                    kind: 'box',
                    tag: 'span',
                    ref: 'lgVariantLabel',
                    children: ['Switch to regular'],
                  },
                ],
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-button',
                ref: 'lgDisableToggleBtn',
                props: { variant: 'regular' },
                children: [
                  {
                    kind: 'box',
                    tag: 'span',
                    ref: 'lgDisableLabel',
                    children: ['Disable Jump'],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  setup({ refs, api }) {
    let variant: 'regular' | 'prominent' = 'prominent';
    let disabled = false;

    const sync = () => {
      api.setProps('lgPromJump', { variant, disabled });
      refs.lgPromStatus.textContent = `variant: ${variant}${disabled ? ' · disabled' : ''}`;
      refs.lgVariantLabel.textContent =
        variant === 'prominent' ? 'Switch to regular' : 'Switch to prominent';
      refs.lgDisableLabel.textContent = disabled ? 'Enable Jump' : 'Disable Jump';
    };

    sync();

    api.setProps('lgVariantToggleBtn', {
      onClick: () => {
        variant = variant === 'prominent' ? 'regular' : 'prominent';
        sync();
      },
    });
    api.setProps('lgDisableToggleBtn', {
      onClick: () => {
        disabled = !disabled;
        sync();
      },
    });
  },
} satisfies DemoSpec;
