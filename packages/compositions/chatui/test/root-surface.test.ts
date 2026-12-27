import { expect, it } from 'vitest';
import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
import { resolveRuntimeRootSurface } from '../../../adapters/base/src/host/root-surface';
import { CodeBlock, Message } from '../src';

let seq = 0;
it.each([...Object.values(Message), ...Object.values(CodeBlock)])(
  '$name has one styled carrier and preserves caller children',
  async (prototype) => {
    const Component = AdaptToWebComponent(prototype, { registerAs: `chat-surface-${++seq}` });
    const element = new Component();
    const payload = document.createTextNode('Caller payload');
    element.append(payload);
    document.body.append(element);
    try {
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(element.firstChild).toBe(payload);
      expect(element.textContent).toBe('Caller payload');
      expect(element.children).toHaveLength(0);
      const display = prototype.name.endsWith('-content') ? 'block' : 'flex';
      // jsdom does not compute the cascade-layer baseline; validate the resolved
      // carrier policy and the real runtime paint projection independently.
      expect(resolveRuntimeRootSurface(prototype, 'web-components')?.display).toBe(display);
      expect(element.getAttribute('data-pui-style')?.split(' ').includes(display)).toBe(true);
    } finally {
      element.remove();
    }
  }
);
