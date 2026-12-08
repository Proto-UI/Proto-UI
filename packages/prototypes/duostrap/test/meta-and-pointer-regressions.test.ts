import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import { inputOtpRoot, inputOtpSlot } from '../src/input-otp';
import { navigationMenuRoot, navigationMenuTrigger } from '../src/navigation-menu';

for (const proto of [inputOtpRoot, inputOtpSlot, navigationMenuRoot, navigationMenuTrigger]) {
  if (!customElements.get(proto.name)) AdaptToWebComponent(proto as any);
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

afterEach(async () => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  await flush();
});

describe('duostrap reducedMotion meta and pointer state resets', () => {
  it('activates transition-none on duostrap-input-otp-slot under prefers-reduced-motion: reduce', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }));

    const root = document.createElement(inputOtpRoot.name);
    const slot = document.createElement(inputOtpSlot.name);
    setElementProps(slot, { index: 0 });
    root.append(slot);
    document.body.append(root);
    await flush();

    expect((slot.getAttribute('data-pui-style') ?? '').split(/\s+/)).toContain('transition-none');
  });

  it('clears hovered state on duostrap-navigation-menu-trigger when disabled becomes true', async () => {
    const root = document.createElement(navigationMenuRoot.name);
    const trigger = document.createElement(navigationMenuTrigger.name);
    setElementProps(trigger, { value: 'docs', disabled: false });
    trigger.textContent = 'Docs';
    root.append(trigger);
    document.body.append(root);
    await flush();

    trigger.dispatchEvent(new PointerEvent('pointerenter'));
    await flush();
    expect(trigger.getAttribute('data-pui-style') ?? '').toContain('bg-[#eee]');

    setElementProps(trigger, { value: 'docs', disabled: true });
    await flush();
    setElementProps(trigger, { value: 'docs', disabled: false });
    await flush();
    expect(trigger.getAttribute('data-pui-style') ?? '').not.toContain('bg-[#eee]');
  });
});
