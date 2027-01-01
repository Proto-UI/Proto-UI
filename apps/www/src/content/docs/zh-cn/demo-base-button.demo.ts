import type { DemoSpec } from '../../../components/PrototypePreviewer/demo-types';

export default {
  setup({ api, refs }) {
    const output = refs.activations;
    const chinese = output.ownerDocument.documentElement.lang.toLowerCase().startsWith('zh');
    let count = 0;
    const show = () => {
      output.textContent = chinese
        ? `已执行 ${count} 次`
        : `${count} ${count === 1 ? 'activation' : 'activations'}`;
    };
    const activate = () => {
      count += 1;
      show();
    };
    // Both buttons get the same action: suppressing it is the disabled prototype's job.
    api.setProps('run', { onClick: activate });
    api.setProps('blocked', { onClick: activate });
    show();
  },
  type: 'demo',
  root: {
    kind: 'box',
    className: 'flex flex-wrap items-center gap-3',
    children: [
      {
        kind: 'proto',
        prototypeId: 'base-button',
        ref: 'run',
        className: 'rounded border px-3 py-2 text-sm font-medium',
        children: ['Run action'],
      },
      {
        kind: 'proto',
        prototypeId: 'base-button',
        ref: 'blocked',
        props: { disabled: true },
        className: 'rounded border px-3 py-2 text-sm opacity-50',
        children: ['Disabled'],
      },
      {
        kind: 'box',
        tag: 'span',
        ref: 'activations',
        attrs: { role: 'status', 'aria-atomic': 'true' },
        className: 'text-sm text-muted-foreground',
      },
    ],
  },
} satisfies DemoSpec;
