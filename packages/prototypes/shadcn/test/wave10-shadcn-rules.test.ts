import { afterEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import {
  dropdownRoot,
  dropdownContent,
  dropdownSub,
  dropdownSubTrigger,
  dropdownSubContent,
  dropdownItem,
} from '../src/dropdown';
import { inputOtpInput, inputOtpRoot, inputOtpSlot } from '../src/input-otp';
import { styleContains } from '../../test-utils/style';

for (const proto of [
  dropdownRoot,
  dropdownContent,
  dropdownSub,
  dropdownSubTrigger,
  dropdownSubContent,
  dropdownItem,
  inputOtpRoot,
  inputOtpInput,
  inputOtpSlot,
]) {
  AdaptToWebComponent(proto as any);
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 15));
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

afterEach(async () => {
  document.body.replaceChildren();
  document.documentElement.classList.remove('dark');
  await flush();
});

describe('Wave 10G shadcn menu sub-trigger destructive and OTP slot dark-invalid rules', () => {
  it('keeps expanded destructive sub-trigger in destructive palette across light and dark modes', async () => {
    const root = document.createElement('shadcn-dropdown-root') as any;
    setElementProps(root, { defaultOpen: true });
    const content = document.createElement('shadcn-dropdown-content') as any;
    setElementProps(content, { enterDuration: 0, leaveDuration: 0 });

    const sub = document.createElement('shadcn-dropdown-sub') as any;
    setElementProps(sub, { defaultOpen: true });
    const trigger = document.createElement('shadcn-dropdown-sub-trigger') as any;
    setElementProps(trigger, { variant: 'destructive' });
    trigger.textContent = 'Danger Zone';
    const subContent = document.createElement('shadcn-dropdown-sub-content') as any;
    setElementProps(subContent, { enterDuration: 0, leaveDuration: 0 });
    const subItem = document.createElement('shadcn-dropdown-item') as any;
    setElementProps(subItem, { value: 'purge' });
    subItem.textContent = 'Purge';

    subContent.append(subItem);
    sub.append(trigger, subContent);
    content.append(sub);
    root.append(content);
    document.body.append(root);
    await flush();

    expect(trigger.getExposes().expanded.get()).toBe(true);
    expect(styleContains(trigger, 'bg-destructive/10')).toBe(true);
    expect(styleContains(trigger, 'text-destructive')).toBe(true);
    expect(styleContains(trigger, 'bg-accent')).toBe(false);
    expect(styleContains(trigger, 'text-accent-foreground')).toBe(false);

    document.documentElement.classList.add('dark');
    await expect.poll(() => styleContains(trigger, 'bg-destructive/20')).toBe(true);
    expect(styleContains(trigger, 'text-destructive')).toBe(true);
    expect(styleContains(trigger, 'bg-accent')).toBe(false);
    expect(styleContains(trigger, 'text-accent-foreground')).toBe(false);

    setElementProps(trigger, { variant: 'default' });
    await flush();
    expect(styleContains(trigger, 'bg-accent')).toBe(true);
    expect(styleContains(trigger, 'text-accent-foreground')).toBe(true);
    expect(styleContains(trigger, 'bg-destructive/20')).toBe(false);
  });

  it('applies dark invalid OTP slot ring only when active for non-sera profiles and preserves sera bottom border', async () => {
    document.documentElement.classList.add('dark');

    for (const profile of ['nova', 'vega', 'new-york-v4'] as const) {
      const root = document.createElement('shadcn-input-otp-root') as any;
      setElementProps(root, { length: 2, value: '', invalid: true, styleProfile: profile });
      const inputPart = document.createElement('shadcn-input-otp-input') as any;
      const slot0 = document.createElement('shadcn-input-otp-slot') as any;
      setElementProps(slot0, { index: 0, styleProfile: profile });
      const slot1 = document.createElement('shadcn-input-otp-slot') as any;
      setElementProps(slot1, { index: 1, styleProfile: profile });
      root.append(inputPart, slot0, slot1);
      document.body.append(root);
      await flush();

      // Inactive invalid slots in dark mode: solid border-destructive, no /50 dimming, no ring.
      expect(slot0.getExposes().active.get()).toBe(false);
      expect(styleContains(slot0, 'border-destructive')).toBe(true);
      expect(styleContains(slot0, 'border-destructive/50')).toBe(false);
      expect(styleContains(slot0, 'ring-destructive/40')).toBe(false);

      // Focus OTP input so slot0 becomes active while slot1 stays inactive.
      const editor = (inputPart.shadowRoot?.querySelector('input') ??
        inputPart.querySelector('input')) as HTMLInputElement;
      editor.focus();
      editor.setSelectionRange(0, 0);
      editor.dispatchEvent(new Event('select', { bubbles: true }));
      await flush();

      expect(slot0.getExposes().active.get()).toBe(true);
      expect(slot1.getExposes().active.get()).toBe(false);
      expect(styleContains(slot0, 'ring-destructive/40')).toBe(true);
      expect(styleContains(slot0, 'border-destructive/50')).toBe(false);
      expect(styleContains(slot1, 'ring-destructive/40')).toBe(false);
      expect(styleContains(slot1, 'border-destructive/50')).toBe(false);

      root.remove();
      await flush();
    }

    // Sera keeps dark invalid border-b-destructive/50 without ring.
    const seraRoot = document.createElement('shadcn-input-otp-root') as any;
    setElementProps(seraRoot, { length: 2, value: '', invalid: true, styleProfile: 'sera' });
    const seraSlot = document.createElement('shadcn-input-otp-slot') as any;
    setElementProps(seraSlot, { index: 0, styleProfile: 'sera' });
    seraRoot.append(seraSlot);
    document.body.append(seraRoot);
    await flush();

    expect(styleContains(seraSlot, 'border-b-destructive/50')).toBe(true);
    expect(styleContains(seraSlot, 'ring-destructive/40')).toBe(false);
  });
});
