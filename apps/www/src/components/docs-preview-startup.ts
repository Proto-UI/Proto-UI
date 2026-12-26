type Enhancement = (doc: Document) => void;

// 同页的控件、代码和排版增强共用一次等待。原生正文与代码始终保留在 SSR 中。
const pending = new WeakMap<Document, Set<Enhancement>>();
const released = new WeakSet<HTMLElement>();

export function deferUntilFirstPreviewPaint(doc: Document, enhance: Enhancement): boolean {
  const waiting = pending.get(doc);
  if (waiting) {
    waiting.add(enhance);
    return true;
  }
  const view = doc.defaultView;
  const first = doc.querySelector<HTMLElement>('.proto-previewer');
  if (
    !view ||
    first?.dataset.lazy !== 'auto' ||
    released.has(first) ||
    first.closest('[data-adapter-panel], [hidden]') ||
    !first.querySelector('.proto-previewer__skeleton')
  )
    return false;

  const work = new Set([enhance]);
  pending.set(doc, work);
  const owner = new view.AbortController();
  const { signal } = owner;
  const finish = (event?: Event) => {
    if (signal.aborted) return;
    owner.abort();
    view.clearTimeout(timeout);
    pending.delete(doc);
    if (event?.type === 'astro:before-swap') return;
    released.add(first);
    for (const run of work) {
      try {
        run(doc);
      } catch (error) {
        console.error('[Docs] Enhancement failed:', error);
      }
    }
  };
  // 首例失败、离屏或资源不可达时，不能一直阻塞其他控件。
  const timeout = view.setTimeout(finish, 5000);
  for (const event of ['pointerdown', 'keydown', 'focusin', 'astro:before-swap']) {
    doc.addEventListener(event, finish, { capture: true, signal });
  }
  first.addEventListener(
    'previewer:mounted',
    () => view.requestAnimationFrame(() => view.requestAnimationFrame(() => finish())),
    { once: true, signal }
  );
  return true;
}

export function enhanceDocumentation(doc: Document, load: () => Promise<Enhancement>) {
  let generation = 0;
  const initialize = () => {
    const current = ++generation;
    const start = async () => {
      if (generation !== current) return;
      try {
        const enhance = await load();
        if (generation === current) enhance(doc);
      } catch (error) {
        if (generation === current) console.error('[Docs] Enhancement failed:', error);
      }
    };
    if (!deferUntilFirstPreviewPaint(doc, start)) void start();
  };
  doc.addEventListener('astro:before-swap', () => generation++);
  doc.addEventListener('astro:page-load', initialize);
  initialize();
}
