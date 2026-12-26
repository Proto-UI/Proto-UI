import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';
export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'flex flex-wrap items-center gap-3',
    children: [
      {
        kind: 'proto',
        prototypeId: 'duostrap-button',
        ref: 'action',
        props: {},
        children: ['Back'],
      },
      {
        kind: 'proto',
        prototypeId: 'duostrap-button',
        ref: 'primary',
        props: { variant: 'primary' },
        children: ['Continue'],
      },
      {
        kind: 'proto',
        prototypeId: 'duostrap-button',
        ref: 'unavailable',
        props: { disabled: true },
        children: ['Unavailable'],
      },
      ...(['warning', 'danger', 'success', 'info', 'inverse'] as const).map((variant) => ({
        kind: 'proto' as const,
        prototypeId: 'duostrap-button',
        ref: variant,
        props: { variant },
        children: [variant],
      })),
      ...(['large', 'small', 'mini'] as const).flatMap((size) =>
        (['default', 'primary'] as const).map((variant) => ({
          kind: 'proto' as const,
          prototypeId: 'duostrap-button',
          ref: `${size}-${variant}`,
          props: { size, variant },
          children: [`${size} ${variant}`],
        }))
      ),
      {
        kind: 'box',
        ref: 'count',
        attrs: { role: 'status', 'aria-live': 'polite' },
        children: ['0 activations'],
      },
    ],
  },
  setup({ refs, api }) {
    let count = 0;
    const update = () => {
      refs.count.textContent = `${++count} activations`;
    };
    for (const ref of [
      'action',
      'primary',
      'unavailable',
      'warning',
      'danger',
      'success',
      'info',
      'inverse',
    ]) {
      api.setProps(ref, { onClick: update });
    }
    for (const size of ['large', 'small', 'mini']) {
      for (const variant of ['default', 'primary']) {
        api.setProps(`${size}-${variant}`, { onClick: update });
      }
    }
  },
} satisfies DemoSpec;
