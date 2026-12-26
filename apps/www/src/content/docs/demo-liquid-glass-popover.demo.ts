import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

const DEFAULTS = [
  { ref: 'width', label: 'Width', value: '100%' },
  { ref: 'maxWidth', label: 'Max. width', value: '300px' },
  { ref: 'height', label: 'Height', value: '25px' },
] as const;

export default {
  type: 'demo',
  root: {
    kind: 'box',
    // 为表单留出可见背板，打开时保持触发器和下方正文的位置。
    className: 'flex min-w-0 flex-wrap items-center justify-center gap-4 pb-80',
    children: [
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-popover-root',
        ref: 'root',
        props: {
          a11yLabel: 'Dimensions',
        },
        children: [
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-popover-trigger',
            children: ['Open popover'],
          },
          {
            kind: 'proto',
            prototypeId: 'liquid-glass-popover-content',
            children: [
              {
                kind: 'box',
                className: 'grid gap-1.5',
                children: [
                  {
                    kind: 'proto',
                    prototypeId: 'liquid-glass-popover-title',
                    children: ['Dimensions'],
                  },
                  {
                    kind: 'proto',
                    prototypeId: 'liquid-glass-popover-description',
                    children: ['Set the dimensions for the layer.'],
                  },
                ],
              },
              {
                kind: 'proto',
                prototypeId: 'liquid-glass-fieldset-root',
                children: [
                  {
                    kind: 'proto',
                    prototypeId: 'liquid-glass-fieldset-rows',
                    children: DEFAULTS.map((field) => ({
                      kind: 'proto' as const,
                      prototypeId: 'liquid-glass-field-root',
                      children: [
                        {
                          kind: 'proto' as const,
                          prototypeId: 'liquid-glass-field-label',
                          children: [field.label],
                        },
                        {
                          kind: 'proto' as const,
                          prototypeId: 'liquid-glass-field-control',
                          ref: field.ref,
                          props: { defaultValue: field.value },
                        },
                      ],
                    })),
                  },
                ],
              },
              {
                kind: 'box',
                className: 'grid',
                children: [
                  {
                    kind: 'proto',
                    prototypeId: 'liquid-glass-popover-close',
                    props: { prominence: 'prominent' },
                    children: ['Done'],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        kind: 'proto',
        prototypeId: 'liquid-glass-button',
        ref: 'reset',
        children: ['Reset layer'],
      },
    ],
  },
  setup({ api }) {
    api.setProps('reset', {
      onClick: () => {
        for (const field of DEFAULTS) {
          api.call(field.ref, 'resetValue', field.value);
        }
      },
    });
  },
} satisfies DemoSpec;
