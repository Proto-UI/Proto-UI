import type { DemoNode, DemoSpec } from '../../../../components/PrototypePreviewer/demo-types';

function rtlItem(value: string, label: string): DemoNode {
  return {
    kind: 'proto',
    prototypeId: 'duostrap-select-item',
    props: { value, textValue: label },
    children: [
      {
        kind: 'proto',
        prototypeId: 'duostrap-select-item-text',
        children: [label],
      },
    ],
  };
}

export default {
  type: 'demo',
  root: {
    kind: 'box',
    attrs: { dir: 'rtl' },
    className: 'flex min-w-0 max-w-full items-center',
    children: [
      {
        kind: 'proto',
        prototypeId: 'duostrap-select-root',
        props: { defaultValue: 'apple' },
        children: [
          {
            kind: 'proto',
            prototypeId: 'duostrap-select-trigger',
            className: 'w-48',
            props: { accessibleLabel: 'اختر فاكهة' },
            children: [
              {
                kind: 'proto',
                prototypeId: 'duostrap-select-value',
                props: { placeholder: 'اختر فاكهة' },
              },
            ],
          },
          {
            kind: 'proto',
            prototypeId: 'duostrap-select-content',
            props: { align: 'start', sideOffset: 2, collisionPadding: 12 },
            children: [
              {
                kind: 'proto',
                prototypeId: 'duostrap-select-surface',
                children: [
                  {
                    kind: 'proto',
                    prototypeId: 'duostrap-select-viewport',
                    children: [
                      {
                        kind: 'proto',
                        prototypeId: 'duostrap-select-group',
                        children: [
                          {
                            kind: 'proto',
                            prototypeId: 'duostrap-select-label',
                            children: ['الفواكه'],
                          },
                          rtlItem('apple', 'تفاح'),
                          rtlItem('banana', 'موز'),
                          rtlItem('blueberry', 'توت أزرق'),
                        ],
                      },
                      { kind: 'proto', prototypeId: 'duostrap-select-separator' },
                      {
                        kind: 'proto',
                        prototypeId: 'duostrap-select-group',
                        children: [
                          {
                            kind: 'proto',
                            prototypeId: 'duostrap-select-label',
                            children: ['الخضروات'],
                          },
                          rtlItem('carrot', 'جزر'),
                          rtlItem('broccoli', 'بروكلي'),
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
} satisfies DemoSpec;
