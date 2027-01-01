/** Only build-generated, same-origin Shiki output may replace server markup. */
export async function loadHighlight(url: string, signal?: AbortSignal) {
  const response = await fetch(url, { signal, mode: 'same-origin', redirect: 'error' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const html: unknown = await response.json();
  if (typeof html !== 'string') throw new Error('Invalid preview source');
  return html;
}

/** Colours the source of a panel that was hidden when the page was built. */
export async function highlightDeferred(pre: HTMLPreElement, signal?: AbortSignal) {
  const url = pre.dataset.highlightSrc;
  if (!url) return;
  delete pre.dataset.highlightSrc;
  const template = pre.ownerDocument.createElement('template');
  template.innerHTML = await loadHighlight(url, signal);
  const next = template.content.querySelector('pre');
  // The readable text stays if a deployment does not match, and while the reader selects in it.
  const selection = pre.ownerDocument.getSelection();
  if (
    signal?.aborted ||
    next?.textContent !== pre.textContent ||
    (selection && !selection.isCollapsed && selection.containsNode(pre, true))
  )
    return;
  pre.replaceChildren(...next!.childNodes);
}
