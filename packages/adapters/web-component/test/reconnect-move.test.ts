import { describe, expect, it } from 'vitest';
import { AdaptToWebComponent } from '../src/adapt';
import { definePrototype, tw } from '@proto.ui/core';

describe('adapter-web-component: intra-document move', () => {
  it('does not dispose a mounted custom element when it is synchronously moved within the document', async () => {
    const proto = definePrototype({
      rootSurface: {
        resolution: { kind: 'host' },
        layout: { kind: 'explicit', targets: { 'web-components': 'block' } },
      },
      name: 'x-move-stable-style',
      setup(def) {
        def.feedback.style.use(tw('inline-flex rounded-lg'));
        return (r) => r.el('div', r.slot());
      },
    });

    AdaptToWebComponent(proto as any);

    const hostA = document.createElement('div');
    const hostB = document.createElement('div');
    document.body.appendChild(hostA);
    document.body.appendChild(hostB);

    const el = document.createElement('x-move-stable-style') as HTMLElement;
    hostA.appendChild(el);

    await Promise.resolve();
    await Promise.resolve();

    expect(el.classList.contains('inline-flex')).toBe(false);
    expect(el.classList.contains('rounded-lg')).toBe(false);
    expect(el.getAttribute('data-pui-style')).toBe('inline-flex rounded-lg');

    hostB.appendChild(el);

    await Promise.resolve();
    await Promise.resolve();

    expect(el.classList.contains('inline-flex')).toBe(false);
    expect(el.classList.contains('rounded-lg')).toBe(false);
    expect(el.getAttribute('data-pui-style')).toBe('inline-flex rounded-lg');

    hostA.remove();
    hostB.remove();
  });
});
