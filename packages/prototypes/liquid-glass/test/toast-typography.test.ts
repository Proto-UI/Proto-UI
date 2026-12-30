import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
import { renderTokenRule } from '../../../cli/src/services/proto-style-css/utilities';
import { toastDescription, toastTitle } from '../src/toast';

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
// happy-dom delivers MutationObserver records on a timer, so root preference
// marker changes reach the runtime after a macrotask as well as microtasks.
const settle = async () => {
  await flush();
  await new Promise((done) => setTimeout(done, 0));
  await flush();
};
const tokensOf = (el: Element) =>
  (el.getAttribute('data-pui-style') ?? '').split(/\s+/).filter(Boolean);

for (const proto of [toastTitle, toastDescription]) {
  if (!customElements.get(proto.name)) AdaptToWebComponent(proto as any);
}

// Apply the runtime tokens through the physical style translator as inline
// declarations: happy-dom matches attribute selectors with an unescaped RegExp,
// so bracketed arbitrary-value tokens such as text-[0.8125rem] cannot be
// selected from a generated stylesheet there.
function applyTokens(el: HTMLElement) {
  const declarations: string[] = [];
  for (const token of tokensOf(el)) {
    const rule = renderTokenRule(token);
    expect(rule, token).not.toBeNull();
    declarations.push(...(rule?.css ?? []));
  }
  el.style.cssText = declarations.join('\n');
}

function typography(el: HTMLElement) {
  applyTokens(el);
  const style = getComputedStyle(el);
  return {
    fontSize: style.fontSize,
    lineHeight: style.lineHeight,
    fontWeight: style.fontWeight,
    tokens: tokensOf(el),
  };
}

async function mount() {
  const title = document.createElement(toastTitle.name) as HTMLElement;
  const description = document.createElement(toastDescription.name) as HTMLElement;
  title.textContent = 'Saved';
  description.textContent = 'Your changes are on this device.';
  document.body.append(title, description);
  await settle();
  return { title, description };
}

beforeEach(() => {
  document.documentElement.style.fontSize = '16px';
  document.documentElement.dataset.controlProfile = 'coarse';
});
afterEach(async () => {
  delete document.documentElement.dataset.controlProfile;
  document.documentElement.style.removeProperty('font-size');
  document.body.replaceChildren();
  await flush();
});

describe('Liquid Glass Toast typography', () => {
  it('follows the coarse and fine type scales and keeps the title semibold', async () => {
    const { title, description } = await mount();

    const coarseTitle = typography(title);
    const coarseDescription = typography(description);
    expect(coarseTitle.fontSize).toBe('15px');
    expect(coarseTitle.lineHeight).toBe('18px');
    expect(coarseTitle.fontWeight).toBe('600');
    expect(coarseDescription.fontSize).toBe('15px');
    expect(coarseDescription.lineHeight).toBe('18px');
    expect(coarseDescription.tokens).not.toContain('text-muted-foreground');

    document.documentElement.dataset.controlProfile = 'fine';
    await settle();

    const fineTitle = typography(title);
    const fineDescription = typography(description);
    expect(fineTitle.fontSize).toBe('13px');
    expect(fineTitle.lineHeight).toBe('16px');
    expect(fineTitle.fontWeight).toBe('600');
    expect(fineDescription.fontSize).toBe('13px');
    expect(fineDescription.lineHeight).toBe('16px');
    expect(fineDescription.tokens).toContain('text-muted-foreground');
  });
});
