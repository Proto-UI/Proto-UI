/** Only build-generated, same-origin Shiki output may replace server markup. */
export async function loadHighlight(url: string, signal?: AbortSignal) {
  const response = await fetch(url, { signal, mode: 'same-origin', redirect: 'error' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const html: unknown = await response.json();
  if (typeof html !== 'string') throw new Error('Invalid preview source');
  return html;
}

export async function highlightVisibleSource(content: HTMLElement, signal?: AbortSignal) {
  const pre = content.querySelector<HTMLPreElement>('pre[data-highlight-src]');
  if (!pre?.dataset.highlightSrc) return;
  const html = await loadHighlight(pre.dataset.highlightSrc, signal);
  if (signal?.aborted || !pre.isConnected || !content.contains(pre)) return;
  const doc = content.ownerDocument;
  const selection = doc.getSelection();
  if (selection && !selection.isCollapsed && selection.containsNode(pre, true)) return;
  const template = doc.createElement('template');
  template.innerHTML = html;
  const next = template.content.querySelector('pre');
  // Preserve the live pre's tabindex, focus and scroll position. A deployment
  // mismatch or a failed fetch must leave the original readable text intact.
  if (
    !next ||
    next.querySelector('code')?.dataset.rawCode?.replace(/\r\n?/g, '\n') !== pre.textContent
  )
    return;
  pre.className = next.className;
  pre.style.cssText = next.style.cssText;
  pre.toggleAttribute(
    'data-has-highlighted-lines',
    next.hasAttribute('data-has-highlighted-lines')
  );
  pre.replaceChildren(...next.childNodes);
  delete pre.dataset.highlightSrc;
}
