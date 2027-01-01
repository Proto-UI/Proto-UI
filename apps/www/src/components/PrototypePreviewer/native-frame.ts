import type { NativeTarget } from './native-targets';

/** Each engine owns one document, GPU context and event loop. Removing the
 * document also releases listeners and loaders from an unfinished startup. */
export function mountNativeFrame(
  host: HTMLElement,
  target: NativeTarget,
  label: string,
  demoId: string,
  signal: AbortSignal
) {
  if (signal.aborted) return Promise.reject(signal.reason);
  const doc = host.ownerDocument;
  const win = doc.defaultView!;
  const origin = win.location.origin;
  const zh = doc.documentElement.lang.startsWith('zh');
  const frame = doc.createElement('iframe');
  frame.title = `${label} · ${demoId} (WebAssembly)`;
  frame.dataset.nativePreview = target;
  frame.style.colorScheme = 'inherit';
  const status = doc.createElement('span');
  status.setAttribute('role', 'status');
  status.textContent = zh ? `正在启动 ${label} WebAssembly…` : `Starting ${label} WebAssembly…`;
  const scene = doc.createElement('div');
  scene.dataset.nativeScene = '';
  scene.append(status, frame);
  const ready = new Promise<void>((resolve, reject) => {
    const lifetime = new win.AbortController();
    let state: 'starting' | 'ready' | 'stopped' = 'starting';
    const stop = () => {
      state = 'stopped';
      win.clearTimeout(timer);
      lifetime.abort();
      frame.remove();
    };
    const fail = (message: string) => {
      stop();
      status.textContent = message;
      status.hidden = false;
      reject(new Error(message));
    };
    const timer = win.setTimeout(
      () => fail(zh ? `${label} 首帧超时` : `${label} did not render its first frame`),
      60000
    );
    signal.addEventListener(
      'abort',
      () => {
        stop();
        scene.remove();
        reject(signal.reason);
      },
      { once: true }
    );

    win.addEventListener(
      'message',
      (event) => {
        if (state === 'stopped' || event.origin !== origin || event.source !== frame.contentWindow)
          return;
        const data = event.data;
        if (
          data?.type !== 'proto-ui:native-preview' ||
          data.target !== target ||
          data.demo !== demoId
        )
          return;
        if (data.event === 'error') {
          fail(
            typeof data.message === 'string' && data.message
              ? data.message
              : `${label} WebAssembly error`
          );
          return;
        }
        if (data.event === 'ready' && state === 'starting') {
          state = 'ready';
          win.clearTimeout(timer);
          status.hidden = true;
          frame.dataset.ready = '';
          settings();
          resolve();
        }
      },
      { signal: lifetime.signal }
    );
    const opaque = win.matchMedia(
      '(forced-colors: active), (prefers-contrast: more), (prefers-reduced-transparency: reduce)'
    );
    const settings = () => {
      if (state === 'stopped') return;
      const level = doc.documentElement.dataset.glassLevel;
      const glass = opaque.matches ? 'off' : level === 'off' || level === 'light' ? level : 'full';
      const url = new URL(`/native-preview/${target}/index.html`, origin);
      url.searchParams.set('demo', demoId);
      url.searchParams.set('glass', glass);
      if (!frame.hasAttribute('src')) frame.src = url.href;
      else frame.contentWindow?.postMessage({ type: 'proto-ui:native-settings', glass }, origin);
    };
    const observer = new win.MutationObserver(settings);
    observer.observe(doc.documentElement, {
      attributes: true,
      attributeFilter: ['data-glass-level'],
    });
    opaque.addEventListener('change', settings, { signal: lifetime.signal });
    lifetime.signal.addEventListener('abort', () => observer.disconnect(), { once: true });
    settings();
    host.replaceChildren(scene);
  });
  return ready;
}
