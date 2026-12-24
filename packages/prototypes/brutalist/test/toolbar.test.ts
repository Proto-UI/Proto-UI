import { afterEach, expect, it, vi } from 'vitest';
import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
import { BRUTALIST_FLAT_MOTION_TOKENS } from '../src/style';
import { toolbarButton, toolbarRoot, toolbarSeparator } from '../src/toolbar';

for (const proto of [toolbarRoot, toolbarButton, toolbarSeparator])
  if (!customElements.get(proto.name)) AdaptToWebComponent(proto as never);

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const tokens = (element: Element) =>
  (element.getAttribute('data-pui-style') ?? '').split(/\s+/).concat([...element.classList]);

async function mount(motion: 'no-preference' | 'reduce', attributes: Record<string, unknown> = {}) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === `(prefers-reduced-motion: ${motion})`,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
  const root = document.createElement('brutalist-toolbar-root') as HTMLElement & {
    setProps(props: Record<string, unknown>): void;
  };
  const separator = document.createElement('brutalist-toolbar-separator');
  const button = document.createElement('brutalist-toolbar-button') as typeof root;
  button.textContent = 'Bold';
  root.append(button, separator);
  document.body.append(root);
  button.setProps(attributes);
  await settle();
  return { root, button, separator };
}

it('turns the separator across the toolbar', async () => {
  const { root, separator } = await mount('no-preference');
  expect(tokens(root)).toContain('flex-row');
  expect(tokens(separator)).toContain('w-[2px]');
  root.setProps({ orientation: 'vertical' });
  await settle();
  expect(tokens(root)).toContain('flex-col');
  expect(tokens(separator)).toContain('h-[2px]');
});

it('fills on hover, insets on press and returns to rest', async () => {
  const { button } = await mount('no-preference', { variant: 'solid' });
  expect(tokens(button)).toEqual(
    expect.arrayContaining(['bg-main', ...BRUTALIST_FLAT_MOTION_TOKENS.split(' ')])
  );
  button.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
  await settle();
  expect(tokens(button)).toContain('bg-canary');
  button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }));
  await settle();
  expect(tokens(button)).toContain('shadow-[inset_2px_2px_0_0_#000]');
  button.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
  await settle();
  expect(tokens(button)).toContain('bg-main');
  expect(tokens(button)).not.toContain('shadow-[inset_2px_2px_0_0_#000]');
});

it('ignores the pointer while disabled and stays still under reduced motion', async () => {
  const { button } = await mount('reduce', { disabled: true });
  button.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
  await settle();
  expect(tokens(button)).toEqual(
    expect.arrayContaining(['bg-secondary-background', 'opacity-50', 'transition-none'])
  );
});
