import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AdaptToWebComponent } from '@proto.ui/adapter-web-component';
import { renderProtoStyleTokenCss } from '../../../cli/src/services/proto-style-css';
import { renderThemeCss } from '../src/theme';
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

let sheet: HTMLStyleElement | null = null;

function installStyles(tokens: string[]) {
  sheet = document.createElement('style');
  sheet.textContent =
    renderThemeCss() +
    // happy-dom does not implement cascade layers. Keep the generated
    // declarations/selectors intact; this does not test layer precedence.
    renderProtoStyleTokenCss([...new Set(tokens)]).replace(
      /@layer proto-ui \{\n([\s\S]*)\n\}\n$/,
      '$1'
    );
  document.head.append(sheet);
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
  sheet?.remove();
  sheet = null;
  await flush();
});

describe('Liquid Glass Toast typography', () => {
  it('follows the coarse and fine type scales and keeps the title semibold', async () => {
    const { title, description } = await mount();
    document.documentElement.dataset.controlProfile = 'fine';
    await settle();
    const fineTokens = [...tokensOf(title), ...tokensOf(description)];
    document.documentElement.dataset.controlProfile = 'coarse';
    await settle();
    installStyles([...tokensOf(title), ...tokensOf(description), ...fineTokens]);

    const coarseTitle = getComputedStyle(title);
    const coarseDescription = getComputedStyle(description);
    expect(coarseTitle.fontSize).toBe('14px');
    expect(coarseTitle.lineHeight).toBe('20px');
    expect(coarseTitle.fontWeight).toBe('600');
    expect(coarseDescription.fontSize).toBe('14px');
    expect(coarseDescription.lineHeight).toBe('20px');
    expect(tokensOf(description)).toContain('text-muted-foreground');

    document.documentElement.dataset.controlProfile = 'fine';
    await settle();

    const fineTitle = getComputedStyle(title);
    const fineDescription = getComputedStyle(description);
    expect(fineTitle.fontSize).toBe('13px');
    expect(fineTitle.lineHeight).toBe('16px');
    expect(fineTitle.fontWeight).toBe('600');
    expect(fineDescription.fontSize).toBe('13px');
    expect(fineDescription.lineHeight).toBe('16px');
    expect(tokensOf(description)).toContain('text-muted-foreground');
  });
});
