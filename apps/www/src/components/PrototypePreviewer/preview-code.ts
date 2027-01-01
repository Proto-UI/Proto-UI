import { setSource } from '../code/code-client';
import { loadHighlight } from '../code/load-highlight';
import type { RuntimeId } from './runtimes/ids';

/** The initial source is already visible without JS. Only an actual change
 * needs another highlighted snippet. Source failure never unmounts a demo. */
export function previewCodePanel(root: HTMLElement, initial: RuntimeId, sync: () => void) {
  const block = root.querySelector<HTMLElement>('[data-code]');
  if (!block || !root.dataset.codeSources) return;
  const source = () => block.querySelector('.code__text')!.outerHTML;
  const links: Partial<Record<RuntimeId, string>> = JSON.parse(root.dataset.codeSources);
  const cache = new Map<RuntimeId, string>();
  let request: AbortController | undefined;
  let current: RuntimeId | undefined = initial;

  const cancel = () => {
    request?.abort();
    request = undefined;
    block.removeAttribute('aria-busy');
  };
  const show = (runtime: RuntimeId, html: string) => {
    current = runtime;
    block.hidden = false;
    setSource(block, html);
    sync();
  };
  return {
    cancel,
    async select(runtime: RuntimeId) {
      cancel();
      if (current === runtime) {
        block.hidden = false;
        sync();
        return;
      }
      if (!cache.has(initial)) cache.set(initial, source());
      const cached = cache.get(runtime);
      if (cached !== undefined) return show(runtime, cached);
      block.hidden = true;
      const url = links[runtime];
      if (!url) return;
      const owner = new AbortController();
      request = owner;
      block.setAttribute('aria-busy', 'true');
      try {
        const html = await loadHighlight(url, owner.signal);
        if (owner.signal.aborted) return;
        cache.set(runtime, html);
        show(runtime, html);
      } catch (error) {
        if (!owner.signal.aborted) console.warn('[Preview source]', error);
      } finally {
        if (request === owner) cancel();
      }
    },
  };
}
