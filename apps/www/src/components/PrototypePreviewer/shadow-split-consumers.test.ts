import { ShadcnDialogHeader } from '../../generated/compiled/wc/shadcn-dialog-header';
import { ShadcnDialogFooter } from '../../generated/compiled/wc/shadcn-dialog-footer';
import { mountShadowSplitDialog } from './shadow-split-dialog';
import { ShadcnCheckboxRoot } from '../../generated/compiled/wc/shadcn-checkbox-root';
import { ShadcnCheckboxIndicator } from '../../generated/compiled/wc/shadcn-checkbox-indicator';
import { afterEach, describe, expect, it } from 'vitest';
import { BrutalistBadgeRoot } from '../../generated/compiled/wc/brutalist-badge-root';
import { ShadcnButton } from '../../generated/compiled/wc/shadcn-button';
import { mountShadowSplitAcceptance } from './shadow-split-acceptance';
import { mountShadowSplitMotion } from './shadow-split-motion';
import { mountShadowSplitTabs } from './shadow-split-tabs';
import { styleTokens } from '../../../test/helpers/style-tokens';

const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const fixture = (html: string) => {
  const section = document.createElement('section');
  section.innerHTML = html;
  document.body.append(section);
  return section;
};
afterEach(() => document.body.replaceChildren());

describe('shadow split consumers', () => {
  it('seeds light hosts, preserves the split surface and distinguishes moves from reconnects', async () => {
    const section = fixture(`<span data-tone></span>
      ${['tone', 'inline', 'class', 'mixed', 'move', 'disconnect'].map((action) => `<button data-action="${action}"></button>`).join('')}
      ${['light', 'split'].map((profile) => `<article data-profile="${profile}"><div class="s1-demo-layout"><div data-badge-mount></div><div data-checkbox-mount></div></div><div data-move-target></div><output data-stats></output></article>`).join('')}`);
    mountShadowSplitAcceptance(section);
    await frame();
    const [light, split] = section.querySelectorAll('article');
    const root = light.querySelector<HTMLElement>('[data-s1-component="checkbox"]')!;
    const badge = light.querySelector<HTMLElement>('[data-s1-component="badge"]')!;
    expect(badge).toBeInstanceOf(BrutalistBadgeRoot);
    expect(badge.style.maxWidth).toBe('100%');
    expect(root).toBeInstanceOf(ShadcnCheckboxRoot);
    expect(root.querySelector('[data-s1-component="indicator"]')).toBeInstanceOf(
      ShadcnCheckboxIndicator
    );
    expect(
      split
        .querySelector('[data-s1-component="checkbox"]')!
        .shadowRoot?.querySelector('[part="surface"]')
    ).toBeTruthy();
    const click = async (action: string) => {
      section.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!.click();
      await frame();
    };
    expect(
      root
        .querySelector('[data-s1-component="indicator"] > [data-pui-style]')
        ?.getAttribute('data-pui-style')
    ).toContain('size-3.5');
    expect(badge.dataset.puiStyle).toContain('bg-canary');
    await click('tone');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(badge.dataset.puiStyle).toContain('bg-sky');
    expect(badge.dataset.puiStyle).not.toContain('bg-canary');
    await click('mixed');
    expect(root.getAttribute('aria-checked')).toBe('mixed');
    await click('inline');
    await click('class');
    expect(root.style.backgroundColor).toBe('rgb(100, 80, 210)');
    expect(styleTokens(root).includes('s1-consumer-paint')).toBe(true);
    expect(badge.style.backgroundColor).toBe('rgb(100, 80, 210)');
    expect(styleTokens(badge).includes('s1-consumer-paint')).toBe(true);
    await click('inline');
    await click('class');
    expect(badge.style.backgroundColor).toBe('');
    expect(styleTokens(badge).includes('s1-consumer-paint')).toBe(false);
    await click('move');
    expect(light.dataset.generation).toBe('1');
    await click('disconnect');
    await click('disconnect');
    expect(light.dataset.generation).toBe('2');
    expect(light.querySelector('output')?.textContent).toContain('generation B/C/I: 2/2/2');
  });

  it('keeps the mixed checkbox on one Context and compiles its independent badge', async () => {
    const section = fixture(`<button data-action="checked"></button>
      ${['light', 'split', 'mixed'].map((profile) => `<article data-s2-profile="${profile}"><div data-home><div data-settings>${['switch', 'checkbox', 'button', 'badge'].map((kind) => `<span data-mount="${kind}"></span>`).join('')}</div></div><div data-destination></div><output></output></article>`).join('')}`);
    mountShadowSplitMotion(section);
    await frame();
    const [light, split, mixed] = section.querySelectorAll('article');
    const part = (row: HTMLElement, kind: string) =>
      row.querySelector<HTMLElement>(`[data-s2-component="${kind}"]`)!;
    expect(part(light, 'button')).toBeInstanceOf(ShadcnButton);
    expect(part(light, 'checkbox')).toBeInstanceOf(ShadcnCheckboxRoot);
    expect(part(light, 'indicator')).toBeInstanceOf(ShadcnCheckboxIndicator);
    expect(part(mixed, 'checkbox')).not.toBeInstanceOf(ShadcnCheckboxRoot);
    expect(part(mixed, 'indicator').shadowRoot).toBeTruthy();
    expect(part(mixed, 'badge')).toBeInstanceOf(BrutalistBadgeRoot);
    expect(part(split, 'badge').shadowRoot).toBeTruthy();
    section.querySelector('button')!.click();
    await frame();
    for (const row of [light, split, mixed])
      expect(part(row, 'checkbox').getAttribute('aria-checked')).toBe('true');
  });

  it('uses compiled settings inside adapter Tabs, including the compact Dialog composition', async () => {
    const section = fixture('<div data-s3-app></div>');
    const tabs = mountShadowSplitTabs(section, { compact: true, profiles: ['light'] })!;
    await frame();
    const { elements } = tabs.rows[0];
    expect(elements.checkbox).toBeInstanceOf(ShadcnCheckboxRoot);
    expect(elements.indicator).toBeInstanceOf(ShadcnCheckboxIndicator);
    expect(elements.button).toBeInstanceOf(ShadcnButton);
    expect(elements.badge).toBeInstanceOf(BrutalistBadgeRoot);
    tabs.action('checked');
    await frame();
    expect(elements.checkbox.getAttribute('aria-checked')).toBe('true');
    tabs.dispose();
  });
  it('uses compiled Dialog layout parts only outside split surfaces', async () => {
    const section = fixture('<div data-s4-app></div>');
    const dialog = mountShadowSplitDialog(section)!;
    const [light, split, mixed] = dialog.rows;
    for (const { parts } of [light, mixed]) {
      expect(parts.header).toBeInstanceOf(ShadcnDialogHeader);
      expect(parts.footer).toBeInstanceOf(ShadcnDialogFooter);
      expect(parts.header.contains(parts.title)).toBe(true);
      expect(parts.footer.contains(parts.close)).toBe(true);
    }
    expect(split.parts.header).not.toBeInstanceOf(ShadcnDialogHeader);
    expect(split.parts.footer).not.toBeInstanceOf(ShadcnDialogFooter);
    dialog.dispose();
    await frame();
  });
});
