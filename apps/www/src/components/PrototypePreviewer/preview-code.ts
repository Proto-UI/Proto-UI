import { loadHighlight } from './load-highlight';
import { refreshCodePanel } from './code-panel-client';
import type { RuntimeId } from './runtimes/ids';

/** The initial source is already visible without JS. Only an actual change
 * needs another highlighted snippet. Source failure never unmounts a demo. */
export function previewCodePanel(root: HTMLElement, initial: RuntimeId, sync: () => void) {
  const content = root.querySelector<HTMLElement>('[data-code-content]');
  const shell = content?.closest<HTMLElement>('[data-code-shell]');
  if (!content || !shell || !root.dataset.codeSources) return;
  const links: Partial<Record<RuntimeId, string>> = JSON.parse(root.dataset.codeSources);
  const cache = new Map<RuntimeId, string>();
  let request: AbortController | undefined;
  let current: RuntimeId | undefined = initial;

  const cancel = () => {
    request?.abort();
    request = undefined;
    shell.removeAttribute('aria-busy');
  };
  const show = (runtime: RuntimeId, html: string) => {
    current = runtime;
    shell.hidden = !html;
    content.innerHTML = html;
    sync();
    refreshCodePanel(shell, { reset: true });
  };
  return {
    cancel,
    async select(runtime: RuntimeId) {
      cancel();
      if (current === runtime) {
        shell.hidden = !content.childElementCount;
        sync();
        return;
      }
      if (!cache.has(initial)) cache.set(initial, content.innerHTML);
      const cached = cache.get(runtime);
      if (cached !== undefined) return show(runtime, cached);
      shell.hidden = true;
      const url = links[runtime];
      if (!url) return;
      const owner = new AbortController();
      request = owner;
      shell.setAttribute('aria-busy', 'true');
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
