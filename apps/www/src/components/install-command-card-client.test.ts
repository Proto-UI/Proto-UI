import { afterEach, describe, expect, it, vi } from 'vitest';
import { enhanceDocumentation } from './docs-preview-startup';
import { initInstallCommandCards } from './install-command-card-client';

function fixture(id: string, tag = 'wc-shadcn-button'): HTMLElement {
  const card = document.createElement('figure');
  card.id = id;
  card.dataset.installCommandCard = '';
  card.dataset.activeManager = 'npm';
  card.innerHTML = `
    <${tag} data-manager-tab="npm" data-site-control-family="shadcn" aria-pressed="true">npm</${tag}>
    <${tag} data-manager-tab="pnpm" data-site-control-family="shadcn" aria-pressed="false">pnpm</${tag}>
    <pre data-command-panel="npm">npx @proto.ui/cli@0.3.0 --help</pre>
    <pre data-command-panel="pnpm" class="install-command-card__body--hidden" hidden>pnpm dlx @proto.ui/cli@0.3.0 --help</pre>`;
  document.body.append(card);
  return card;
}

afterEach(() => {
  document.dispatchEvent(new Event('astro:before-swap'));
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('InstallCommandCard navigation lifetime', () => {
  it('initializes new cards after navigation and ignores retired controls', async () => {
    const first = fixture('before');
    enhanceDocumentation(document, async () => initInstallCommandCards);
    await vi.waitFor(() => expect(first.dataset.installCommandInit).toBe('1'));
    const oldTab = first.querySelector<HTMLElement>('[data-manager-tab="pnpm"]')!;
    oldTab.dispatchEvent(new CustomEvent('click', { bubbles: true }));
    expect(first.dataset.activeManager).toBe('pnpm');
    document.dispatchEvent(new Event('astro:before-swap'));
    first.remove();
    const next = fixture('after');
    document.dispatchEvent(new Event('astro:page-load'));
    await vi.waitFor(() => expect(next.dataset.installCommandInit).toBe('1'));
    const newTab = next.querySelector<HTMLElement>('[data-manager-tab="pnpm"]')!;
    newTab.dispatchEvent(new CustomEvent('click', { bubbles: true }));
    expect(next.dataset.activeManager).toBe('pnpm');
    expect(next.querySelector<HTMLElement>('[data-command-panel="pnpm"]')!.hidden).toBe(false);
    expect(next.querySelector<HTMLElement>('[data-command-panel="npm"]')!.hidden).toBe(true);
    first.dataset.activeManager = 'retired';
    oldTab.dispatchEvent(new CustomEvent('click', { bubbles: true }));
    expect(first.dataset.activeManager).toBe('retired');
    expect(first.dataset.installCommandInit).toBeUndefined();
  });

  it.each(['wc-shadcn-button', 'wc-brutalist-button', 'wc-duostrap-button'])(
    'accepts one outward activation from %s without consuming its native click',
    (tag) => {
      const card = fixture('projected', tag);
      const tab = card.querySelector<HTMLElement>('[data-manager-tab="pnpm"]')!;
      initInstallCommandCards(card);
      tab.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      expect(card.dataset.activeManager).toBe('npm');
      tab.dispatchEvent(new CustomEvent('click', { bubbles: true }));
      expect(card.dataset.activeManager).toBe('pnpm');
      expect(tab.getAttribute('aria-pressed')).toBe('true');
    }
  );

  it('upgrades wc-site buttons and switches variants via setProps on outward activation', async () => {
    const { registerSiteControls } = await import('./site-shadcn-controls');
    registerSiteControls();
    const card = fixture('compiled', 'wc-site-shadcn-button');
    initInstallCommandCards(card);
    const npmTab = card.querySelector<HTMLElement>('[data-manager-tab="npm"]')! as HTMLElement & {
      variant?: string;
    };
    const pnpmTab = card.querySelector<HTMLElement>('[data-manager-tab="pnpm"]')! as HTMLElement & {
      variant?: string;
    };

    // Outward CustomEvent path updates selection and Button props once.
    pnpmTab.dispatchEvent(new CustomEvent('click', { bubbles: true }));
    expect(card.dataset.activeManager).toBe('pnpm');
    expect(pnpmTab.getAttribute('aria-pressed')).toBe('true');
    expect(npmTab.getAttribute('aria-pressed')).toBe('false');
    expect(pnpmTab.variant).toBe('secondary');
    expect(npmTab.variant).toBe('ghost');
  });

  it('keeps repeated page initialization idempotent and supports native controls', () => {
    const card = fixture('native', 'button');
    const tab = card.querySelector<HTMLElement>('[data-manager-tab="pnpm"]')!;
    const write = vi.spyOn(tab, 'setAttribute');
    for (let index = 0; index < 8; index++) initInstallCommandCards(document);
    tab.click();
    expect(card.dataset.activeManager).toBe('pnpm');
    expect(write.mock.calls.filter(([name]) => name === 'aria-pressed')).toHaveLength(1);
  });

  it('does not let a detached card change state before observer cleanup runs', () => {
    const card = fixture('detached');
    initInstallCommandCards(card);
    card.remove();
    card
      .querySelector<HTMLElement>('[data-manager-tab="pnpm"]')!
      .dispatchEvent(new CustomEvent('click', { bubbles: true }));
    expect(card.dataset.activeManager).toBe('npm');
  });

  it('does not select an unavailable command and preserves literal command text', () => {
    const card = fixture('unknown', 'button');
    const tab = card.querySelector<HTMLElement>('[data-manager-tab="pnpm"]')!;
    const command = card.querySelector<HTMLElement>('[data-command-panel="pnpm"]')!;
    command.textContent = 'pnpm dlx @proto.ui/cli@0.3.0 add wc base-button';
    tab.dataset.managerTab = 'missing';
    initInstallCommandCards(card);
    tab.click();
    expect(card.dataset.activeManager).toBe('npm');
    expect(command.textContent).toBe('pnpm dlx @proto.ui/cli@0.3.0 add wc base-button');
    expect(command.hidden).toBe(true);
  });

  it.each(['shadcn', 'brutalist', 'duostrap', 'liquid-glass'] as const)(
    'upgrades [data-install-managers] to real %s family Tabs without native scrollbar and tears down cleanly',
    async (family) => {
      const card = document.createElement('figure');
      card.id = `tabs-${family}`;
      card.dataset.installCommandCard = '';
      card.dataset.activeManager = 'npm';
      card.dataset.projectionFamily = family;
      card.innerHTML = `
        <div data-install-managers aria-label="Package manager">
          <button type="button" data-manager-tab="npm" aria-pressed="true">npm</button>
          <button type="button" data-manager-tab="pnpm" aria-pressed="false">pnpm</button>
        </div>
        <div id="p-npm" data-command-panel="npm"><pre class="install-command-card__body"><code data-command>npx @proto.ui/cli add</code></pre></div>
        <div id="p-pnpm" data-command-panel="pnpm" hidden><pre class="install-command-card__body"><code data-command>pnpm dlx @proto.ui/cli add</code></pre></div>`;
      document.body.append(card);
      initInstallCommandCards(card);
      const projectedRoot = card.querySelector<HTMLElement>(
        `[data-install-command-tabs-projection="${family}"]`
      );
      expect(projectedRoot?.tagName.toLowerCase()).toBe(`pui-install-command-${family}-tabs-root`);
      const list = projectedRoot?.querySelector<HTMLElement>('[role="tablist"]');
      expect(list?.tagName.toLowerCase()).toBe(`pui-install-command-${family}-tabs-list`);
      expect(list?.style.getPropertyValue('scrollbar-width')).toBe('none');
      const tabs = [...(projectedRoot?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])];
      expect(tabs.map((tab) => tab.dataset.managerTab)).toEqual(['npm', 'pnpm']);
      expect(card.querySelector<HTMLElement>('[data-install-managers]')?.hidden).toBe(true);

      expect(tabs[1]!.getAttribute('aria-controls')).toBe('p-pnpm');
      tabs[1]!.click();
      await vi.waitFor(() => expect(tabs[1]!.getAttribute('aria-selected')).toBe('true'));
      expect(card.dataset.activeManager).toBe('pnpm');
      expect(
        [...card.querySelectorAll('[data-install-managers] [data-manager-tab]')].map((button) =>
          button.getAttribute('aria-pressed')
        )
      ).toEqual(['false', 'true']);
      expect(card.querySelector<HTMLElement>('[data-command-panel="pnpm"]')!.hidden).toBe(false);
      expect(card.querySelector<HTMLElement>('[data-command-panel="npm"]')!.hidden).toBe(true);
      expect(card.querySelector('[data-command-panel="pnpm"] [data-command]')?.textContent).toBe(
        'pnpm dlx @proto.ui/cli add'
      );

      document.dispatchEvent(new Event('astro:before-swap'));
      expect(card.querySelector('[data-install-command-tabs-projection]')).toBeNull();
      expect(card.querySelector<HTMLElement>('[data-install-managers]')?.hidden).toBe(false);
    }
  );
});
