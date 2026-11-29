export default {
  type: 'demo',
  root: {
    kind: 'proto',
    prototypeId: 'duostrap-dropdown-root',
    children: [
      {
        kind: 'proto',
        prototypeId: 'duostrap-dropdown-trigger',
        children: ['Edit'],
      },
      {
        kind: 'proto',
        prototypeId: 'duostrap-dropdown-content',
        props: { align: 'start' },
        surfaceStyle: 'w-44',
        children: [
          {
            kind: 'proto',
            prototypeId: 'duostrap-dropdown-group',
            children: [
              {
                kind: 'proto',
                prototypeId: 'duostrap-dropdown-label',
                children: ['Clipboard'],
              },
              {
                kind: 'proto',
                prototypeId: 'duostrap-dropdown-item',
                props: { value: 'copy', textValue: 'Copy' },
                children: [
                  { kind: 'proto', prototypeId: 'lucide-copy-icon', props: { size: 14 } },
                  'Copy',
                ],
              },
              {
                kind: 'proto',
                prototypeId: 'duostrap-dropdown-item',
                props: { value: 'cut', textValue: 'Cut' },
                children: [
                  { kind: 'proto', prototypeId: 'lucide-scissors-icon', props: { size: 14 } },
                  'Cut',
                ],
              },
              {
                kind: 'proto',
                prototypeId: 'duostrap-dropdown-item',
                props: { value: 'paste', textValue: 'Paste', inset: true },
                children: ['Paste'],
              },
            ],
          },
          {
            kind: 'proto',
            prototypeId: 'duostrap-dropdown-separator',
          },
          {
            kind: 'proto',
            prototypeId: 'duostrap-dropdown-group',
            children: [
              {
                kind: 'proto',
                prototypeId: 'duostrap-dropdown-label',
                props: { inset: true },
                children: ['More actions'],
              },
              {
                kind: 'proto',
                prototypeId: 'duostrap-dropdown-item',
                props: { value: 'rename', textValue: 'Rename', inset: true },
                children: ['Rename'],
              },
            ],
          },
        ],
      },
    ],
  },
};
