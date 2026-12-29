import type { DemoSpec } from '@/components/PrototypePreviewer/demo-types';

export default {
  type: 'demo',
  root: {
    kind: 'box',
    className: 'flex flex-col items-center justify-center gap-2 liquid-functional-demo',
    children: [
      { kind: 'proto', prototypeId: 'liquid-glass-button', ref: 'action', children: ['Share'] },
      { kind: 'box', ref: 'count', attrs: { role: 'status' }, children: ['0 activations'] },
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
