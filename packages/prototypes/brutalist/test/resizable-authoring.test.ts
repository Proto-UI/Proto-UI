import { afterEach, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { styleContains } from '../../test-utils/style';
import { resizableRoot, resizablePanel, resizableHandle } from '../src/resizable';

for (const part of [resizableRoot, resizablePanel, resizableHandle]) {
  AdaptToWebComponent(part);
}

afterEach(() => document.body.replaceChildren());

it('rotates the grip and enlarged hit area with the separator and preserves the slotted child', async () => {
  const root = document.createElement(resizableRoot.name);
  const panel = (index: number) => {
    const el = document.createElement(resizablePanel.name);
    setElementProps(el, { index });
    return el;
  };
  const handle = document.createElement(resizableHandle.name);
  const label = document.createElement('span');
  label.textContent = 'Custom handle';
  handle.append(label);
  setElementProps(handle, { index: 0, withHandle: true });
  root.append(panel(0), handle, panel(1));
  document.body.append(root);
  const hasHit = (size: string) =>
    Array.from(handle.querySelectorAll('span')).some(
      (el) => styleContains(el, 'absolute') && styleContains(el, size)
    );
  await vi.waitFor(() => {
    expect(handle.getAttribute('aria-orientation')).toBe('vertical');
    expect(hasHit('w-4')).toBe(true);
    expect(handle.querySelector('path')?.getAttribute('d')).toContain('M9 8');
    expect(handle.contains(label)).toBe(true);
  });
  setElementProps(root, { orientation: 'vertical' });
  await vi.waitFor(() => {
    expect(handle.getAttribute('aria-orientation')).toBe('horizontal');
    expect(hasHit('h-4')).toBe(true);
    expect(handle.querySelector('path')?.getAttribute('d')).toContain('M8 9');
  });
  setElementProps(handle, { index: 0, withHandle: false });
  await vi.waitFor(() => {
    expect(handle.querySelector('svg')).toBeNull();
    expect(hasHit('h-4')).toBe(true);
    expect(handle.contains(label)).toBe(true);
  });
});
