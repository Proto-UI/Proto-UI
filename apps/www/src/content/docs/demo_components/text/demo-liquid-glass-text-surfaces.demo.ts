import type { DemoSpec } from '../../../../components/PrototypePreviewer/demo-types';

// The same text on a page outline, an accent fill and a card.
const demo: DemoSpec = {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'grid w-full max-w-xl grid-cols-1 gap-4 sm:grid-cols-3',
    children: [
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-surface-root',
        props: { variant: 'outline', radius: 'xl' },
        children: [
          {
            kind: 'box',
            className: 'flex flex-col gap-1 p-4 text-start',
            children: [
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-text-root',
                rootTag: 'span',
                props: { size: 'sm', weight: 'semibold', tone: 'inherit' },
                children: ['Page'],
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-text-root',
                rootTag: 'span',
                props: { size: 'xs', tone: 'muted' },
                children: ['Inherited ink on an outlined surface.'],
              },
            ],
          },
        ],
      },
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-surface-root',
        props: { variant: 'solid', radius: 'xl', border: 'none' },
        children: [
          {
            kind: 'box',
            className: 'flex flex-col gap-1 p-4 text-start',
            children: [
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-text-root',
                rootTag: 'span',
                props: { size: 'sm', weight: 'semibold', tone: 'inherit' },
                children: ['Accent'],
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-text-root',
                rootTag: 'span',
                props: { size: 'xs', tone: 'inherit' },
                children: ['tone="inherit" preserves white primary ink.'],
              },
            ],
          },
        ],
      },
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-surface-root',
        props: { variant: 'secondary', radius: 'xl' },
        children: [
          {
            kind: 'box',
            className: 'flex flex-col gap-1 p-4 text-start',
            children: [
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-text-root',
                rootTag: 'span',
                props: { size: 'sm', weight: 'semibold', tone: 'default' },
                children: ['Card'],
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-text-root',
                rootTag: 'span',
                props: { size: 'xs', tone: 'muted' },
                children: ['Default ink with a muted caption.'],
              },
            ],
          },
        ],
      },
    ],
  },
};

export default demo;
