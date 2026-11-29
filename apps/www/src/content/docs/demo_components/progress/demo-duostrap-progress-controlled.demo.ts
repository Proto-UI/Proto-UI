import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'flex w-full min-w-0 items-center justify-center p-6',
    children: [
      {
        kind: 'box',
        className: 'flex w-full max-w-sm min-w-0 flex-col gap-3',
        children: [
          {
            kind: 'proto',
            prototypeId: 'duostrap-progress-root',
            ref: 'progress',
            props: { value: 50, min: 0, max: 100, valueText: '50%' },
            children: [
              {
                kind: 'proto',
                prototypeId: 'duostrap-progress-label',
                children: ['Completion'],
              },
              { kind: 'proto', prototypeId: 'duostrap-progress-value' },
              {
                kind: 'proto',
                prototypeId: 'duostrap-progress-track',
                children: [{ kind: 'proto', prototypeId: 'duostrap-progress-indicator' }],
              },
            ],
          },
          {
            kind: 'proto',
            prototypeId: 'duostrap-slider-root',
            ref: 'slider',
            props: { value: 50, min: 0, max: 100, step: 1, ariaLabel: 'Progress value' },
            children: [
              {
                kind: 'proto',
                prototypeId: 'duostrap-slider-track',
                children: [
                  { kind: 'proto', prototypeId: 'duostrap-slider-indicator' },
                  { kind: 'proto', prototypeId: 'duostrap-slider-thumb' },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  setup({ api }) {
    api.setProps('slider', {
      onValueChange: (event: number | { value?: number }) => {
        const raw = typeof event === 'number' ? event : event?.value;
        if (typeof raw !== 'number' || !Number.isFinite(raw)) return;
        const next = Math.round(raw);
        api.setProps('slider', { value: next });
        api.setProps('progress', { value: next, min: 0, max: 100, valueText: `${next}%` });
      },
    });
  },
} satisfies DemoSpec;
