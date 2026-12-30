import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'flex flex-col items-center justify-center gap-2 p-6',
    children: [
      { kind: 'proto', prototypeId: 'liquid-glass-button', ref: 'action', children: ['Share'] },
      {
        kind: 'box',
        ref: 'count',
        className: 'text-[1.0625rem] leading-[1.375rem] text-foreground',
        attrs: { role: 'status' },
        children: ['0 activations'],
      },
    ],
  },
  setup({ refs, api }) {
    const zh = refs.count.ownerDocument.documentElement.lang.startsWith('zh');
    let count = 0;
    function update() {
      refs.count.textContent = zh
        ? `已触发 ${count} 次`
        : `${count} ${count === 1 ? 'activation' : 'activations'}`;
    }
    update();
    api.setProps('action', {
      onClick() {
        count++;
        update();
      },
    });
  },
} satisfies DemoSpec;
