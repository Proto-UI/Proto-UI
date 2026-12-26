// 同页的代码、图片和排版增强共用一次等待。原生正文与代码始终保留在 SSR 中。
const pending = new WeakMap<Document, Promise<void>>();

function firstPreviewPaint(doc: Document): Promise<void> | undefined {
  const waiting = pending.get(doc);
  if (waiting) return waiting;
  const view = doc.defaultView;
  const first = doc.querySelector<HTMLElement>('.proto-previewer[data-lazy="auto"]');
  if (
    !view ||
    !first ||
    first.closest('[data-adapter-panel], [hidden]') ||
    !first.querySelector('.proto-previewer__skeleton')
  ) return;

  const ready = new Promise<void>((resolve) => {
    const owner = new AbortController();
    const { signal } = owner;
    const finish = () => {
      owner.abort();
      view.clearTimeout(timeout);
      pending.delete(doc);
      resolve();
    };
    // 首例失败、离屏或资源不可达时，不能一直阻塞其他控件。
    const timeout = view.setTimeout(finish, 5000);
    for (const event of ['pointerdown', 'keydown', 'focusin', 'astro:before-swap']) {
      doc.addEventListener(event, finish, { capture: true, signal });
    }
    first.addEventListener('previewer:mounted', () => {
      view.requestAnimationFrame(() => view.requestAnimationFrame(() => {
        if (!signal.aborted) finish();
      }));
    }, { once: true, signal });
  });
  pending.set(doc, ready);
  return ready;
}

export function enhanceDocumentation(doc: Document, enhance: (doc: Document) => Promise<void>) {
  const initialize = async () => {
    const body = doc.body;
    const ready = firstPreviewPaint(doc);
    if (ready) await ready;
    if (body === doc.body && body.isConnected) await enhance(doc);
  };
  void initialize();
  doc.addEventListener('astro:page-load', initialize);
}
