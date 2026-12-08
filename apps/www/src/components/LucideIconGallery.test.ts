import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';

const gallerySource = readFileSync('apps/www/src/components/LucideIconGallery.astro', 'utf8');
const scriptMatch = gallerySource.match(/<script>\s*([\s\S]*?)<\/script>/);
if (!scriptMatch) {
  throw new Error('LucideIconGallery.astro must include its client <script>');
}

const strippedScript = scriptMatch[1]!.replace(/^\s*import\s+[\s\S]*?;\s*$/gm, '');
const compiledScript = ts.transpileModule(strippedScript, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.None,
  },
}).outputText;

type ShapeLoader = (name: string) => Promise<Record<string, unknown>>;

function mountGalleryMarkup(entries: Array<[string, string, string, string]>) {
  document.body.innerHTML = `
    <section class="lucide-gallery" data-lucide-gallery>
      <input type="search" data-icon-search />
      <strong data-visible-count>${entries.length}</strong>
      <div data-icon-grid></div>
      <script type="application/json" data-icon-index>${JSON.stringify(entries)}</script>
      <button type="button" data-load-more>Load more</button>
      <p data-empty hidden>No icons</p>
      <div class="lucide-modal" data-icon-modal hidden>
        <button class="lucide-modal__backdrop" type="button" data-modal-close></button>
        <section class="lucide-modal__panel" role="dialog" aria-modal="true" tabindex="-1">
          <h3 data-modal-title></h3>
          <button type="button" data-modal-close>Close</button>
          <div data-modal-preview></div>
          <code data-modal-import-path></code>
          <button type="button" data-modal-copy-kind="asHook" data-label="Copy" data-copied-label="Copied">Copy</button>
        </section>
      </div>
    </section>
  `;
}

function runGalleryScript(loadLucideIconShape: ShapeLoader) {
  const fn = new Function('loadLucideIconShape', compiledScript);
  fn(loadLucideIconShape);
}

const settle = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

afterEach(() => {
  document.dispatchEvent(new Event('astro:before-swap'));
  document.body.replaceChildren();
  document.body.style.removeProperty('overflow');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('LucideIconGallery lifecycle and modal behavior', () => {
  it('disconnects previous IntersectionObserver on re-render and on astro:before-swap', () => {
    const observers: Array<{
      disconnect: ReturnType<typeof vi.fn>;
      observe: ReturnType<typeof vi.fn>;
    }> = [];
    class FakeIntersectionObserver {
      disconnect = vi.fn();
      observe = vi.fn();
      unobserve = vi.fn();
      constructor() {
        observers.push(this);
      }
    }
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);

    mountGalleryMarkup([
      ['alpha', '@proto.ui/prototypes-lucide/icons/alpha', 'asAlpha', 'renderAlpha'],
      ['beta', '@proto.ui/prototypes-lucide/icons/beta', 'asBeta', 'renderBeta'],
    ]);

    runGalleryScript(async () => ({}));
    expect(observers).toHaveLength(1);
    expect(observers[0]!.disconnect).not.toHaveBeenCalled();

    const search = document.querySelector<HTMLInputElement>('[data-icon-search]')!;
    search.value = 'beta';
    search.dispatchEvent(new Event('input', { bubbles: true }));

    expect(observers).toHaveLength(2);
    expect(observers[0]!.disconnect).toHaveBeenCalledTimes(1);
    expect(observers[1]!.disconnect).not.toHaveBeenCalled();

    document.dispatchEvent(new Event('astro:before-swap'));
    expect(observers[1]!.disconnect).toHaveBeenCalledTimes(1);
  });

  it('prevents stale async icon loads from overwriting a newer modal preview and clears stale error attributes', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    class PassiveObserver {
      disconnect() {}
      observe() {}
      unobserve() {}
    }
    vi.stubGlobal('IntersectionObserver', PassiveObserver);

    let resolveSlow!: (value: Record<string, unknown>) => void;
    const slowPromise = new Promise<Record<string, unknown>>((resolve) => {
      resolveSlow = resolve;
    });

    const loader: ShapeLoader = async (name) => {
      if (name === 'broken') {
        throw new Error('broken icon');
      }
      if (name === 'slow') {
        return slowPromise;
      }
      return {
        FAST_SHAPE_FACTORY: (svg: { path: (attrs: Record<string, string>) => unknown }) =>
          svg.path({ d: 'M1 1h22v22H1z', 'data-icon-id': 'fast' }),
      };
    };

    mountGalleryMarkup([
      ['broken', '@proto.ui/prototypes-lucide/icons/broken', 'asBroken', 'renderBroken'],
      ['slow', '@proto.ui/prototypes-lucide/icons/slow', 'asSlow', 'renderSlow'],
      ['fast', '@proto.ui/prototypes-lucide/icons/fast', 'asFast', 'renderFast'],
    ]);
    runGalleryScript(loader);

    const brokenCard = document.querySelector<HTMLElement>('[data-icon-name="broken"]')!;
    const slowCard = document.querySelector<HTMLElement>('[data-icon-name="slow"]')!;
    const fastCard = document.querySelector<HTMLElement>('[data-icon-name="fast"]')!;
    const preview = document.querySelector<HTMLElement>('[data-modal-preview]')!;

    // 1. Open broken icon -> error attributes set.
    brokenCard.click();
    await settle();
    expect(preview.dataset.iconError).toBe('true');
    expect(preview.getAttribute('title')).toBeTruthy();

    // 2. Open slow icon -> stale error attributes must clear immediately before load settles.
    slowCard.click();
    expect(preview.dataset.iconError).toBeUndefined();
    expect(preview.hasAttribute('title')).toBe(false);

    // 3. Before slow resolves, open fast icon -> fast SVG renders.
    fastCard.click();
    await settle();
    expect(preview.querySelector('[data-icon-id="fast"]')).not.toBeNull();

    // 4. Now resolve slow icon -> must NOT overwrite fast icon preview!
    resolveSlow({
      SLOW_SHAPE_FACTORY: (svg: { path: (attrs: Record<string, string>) => unknown }) =>
        svg.path({ d: 'M0 0h10v10H0z', 'data-icon-id': 'slow' }),
    });
    await settle();
    expect(preview.querySelector('[data-icon-id="fast"]')).not.toBeNull();
    expect(preview.querySelector('[data-icon-id="slow"]')).toBeNull();
  });

  it('focuses panel immediately, allows Escape while loading, and cleans up portaled modal & overflow on astro:before-swap', async () => {
    class PassiveObserver {
      disconnect() {}
      observe() {}
      unobserve() {}
    }
    vi.stubGlobal('IntersectionObserver', PassiveObserver);

    let resolvePending!: (value: Record<string, unknown>) => void;
    const pendingPromise = new Promise<Record<string, unknown>>((resolve) => {
      resolvePending = resolve;
    });

    mountGalleryMarkup([
      ['pending', '@proto.ui/prototypes-lucide/icons/pending', 'asPending', 'renderPending'],
    ]);
    runGalleryScript(async () => pendingPromise);

    const card = document.querySelector<HTMLElement>('[data-icon-name="pending"]')!;
    const modal = document.querySelector<HTMLElement>('[data-icon-modal]')!;
    const panel = modal.querySelector<HTMLElement>('.lucide-modal__panel')!;
    const preview = modal.querySelector<HTMLElement>('[data-modal-preview]')!;

    expect(modal.parentElement).toBe(document.body);

    // Click card while loader is still pending: panel must receive focus immediately.
    card.click();
    expect(modal.hidden).toBe(false);
    expect(document.body.style.overflow).toBe('hidden');
    expect(document.activeElement).toBe(panel);

    // Escape dispatched on document (even if focus wasn't inside modal) closes immediately while loading.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(modal.hidden).toBe(true);
    expect(document.body.style.overflow).toBe('');

    // Resolving the aborted load later must not mutate the closed modal preview.
    resolvePending({
      PENDING_SHAPE_FACTORY: (svg: { path: (attrs: Record<string, string>) => unknown }) =>
        svg.path({ d: 'M0 0h5v5H0z', 'data-icon-id': 'pending' }),
    });
    await settle();
    expect(modal.hidden).toBe(true);
    expect(preview.querySelector('[data-icon-id="pending"]')).toBeNull();

    // Reopen and verify astro:before-swap closes modal, clears overflow, and removes portaled modal from body.
    card.click();
    await settle();
    expect(modal.hidden).toBe(false);
    expect(document.body.style.overflow).toBe('hidden');

    document.dispatchEvent(new Event('astro:before-swap'));
    expect(modal.hidden).toBe(true);
    expect(document.body.style.overflow).toBe('');
    expect(modal.isConnected).toBe(false);
  });
});
