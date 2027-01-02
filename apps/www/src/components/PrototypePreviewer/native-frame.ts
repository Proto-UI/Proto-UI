import type { NativeComponent, NativeTarget } from './native-targets';

/** Each engine owns one document, GPU context and event loop. Removing the
 * document also releases listeners and loaders from an unfinished startup. */
export function mountNativeFrame(
  host: HTMLElement,
  target: NativeTarget,
  label: string,
  component: NativeComponent,
  signal: AbortSignal
) {
  const doc = host.ownerDocument;
  const win = doc.defaultView!;
  const origin = win.location.origin;
  const zh = doc.documentElement.lang.startsWith('zh');
  const frame = doc.createElement('iframe');
  const button = component === 'button';
  frame.title = `${label} · Liquid Glass ${button ? 'Button' : 'Toggle'} (WebAssembly)`;
  frame.dataset.nativePreview = target;
  frame.style.colorScheme = 'inherit';
  const status = doc.createElement('span');
  status.setAttribute('role', 'status');
  status.textContent = zh ? `正在启动 ${label} WebAssembly…` : `Starting ${label} WebAssembly…`;
  const scene = doc.createElement('div');
  scene.dataset.nativeScene = '';
  scene.append(status, frame);
  let count = 0;
  const activations = button ? doc.createElement('output') : null;
  if (activations) {
    activations.dataset.nativeActivations = '';
    activations.hidden = true;
    scene.append(activations);
  }
  function showCount() {
    if (!activations) return;
    activations.hidden = false;
    activations.textContent = zh
      ? `已触发 ${count} 次`
      : `${count} ${count === 1 ? 'activation' : 'activations'}`;
  }
  const ready = new Promise<void>((resolve, reject) => {
    const timer = win.setTimeout(() => {
      reject(new Error(zh ? `${label} 首帧超时` : `${label} did not render its first frame`));
    }, 60000);
    signal.addEventListener(
      'abort',
      () => {
        win.clearTimeout(timer);
        scene.remove();
        reject(signal.reason);
      },
      { once: true }
    );

    win.addEventListener(
      'message',
      (event) => {
        if (event.origin !== origin || event.source !== frame.contentWindow) return;
        const data = event.data;
        if (
          data?.type !== 'proto-ui:native-preview' ||
          data.target !== target ||
          data.component !== component
        )
          return;
        if (data.event === 'error') {
          win.clearTimeout(timer);
          const message = data.message || `${label} WebAssembly error`;
          status.textContent = message;
          status.hidden = false;
          frame.hidden = true;
          reject(new Error(message));
          return;
        }
        if (data.event === 'ready') {
          win.clearTimeout(timer);
          status.hidden = true;
          frame.dataset.ready = '';
          showCount();
          settings();
          resolve();
        }
        if (button && data.event === 'activate' && frame.hasAttribute('data-ready')) {
          count++;
          showCount();
        }
        if (
          !button &&
          (data.event === 'ready' || data.event === 'change') &&
          typeof data.pressed === 'boolean'
        ) {
          frame.dataset.pressed = String(data.pressed);
        }
      },
      { signal }
    );
    const opaque = win.matchMedia(
      '(forced-colors: active), (prefers-contrast: more), (prefers-reduced-transparency: reduce)'
    );
    const settings = () => {
      const { glassLevel: level, glassQuality, glassAdaptive } = doc.documentElement.dataset;
      const precision = {
        ...(glassQuality === 'balanced' || glassQuality === 'economy'
          ? { quality: glassQuality }
          : {}),
        ...(glassAdaptive === 'on' ? { adaptive: 'on' } : {}),
      };
      const glass = opaque.matches ? 'off' : level === 'off' || level === 'light' ? level : 'full';
      const url = new URL(`/native-preview/${target}/index.html`, origin);
      url.searchParams.set('component', component);
      url.searchParams.set('glass', glass);
      for (const [key, value] of Object.entries(precision)) url.searchParams.set(key, value);
      if (!frame.hasAttribute('src')) frame.src = url.href;
      else
        frame.contentWindow?.postMessage(
          { type: 'proto-ui:native-settings', glass, ...precision },
          origin
        );
    };
    const observer = new win.MutationObserver(settings);
    observer.observe(doc.documentElement, {
      attributes: true,
      attributeFilter: ['data-glass-level', 'data-glass-quality', 'data-glass-adaptive'],
    });
    opaque.addEventListener('change', settings, { signal });
    signal.addEventListener('abort', () => observer.disconnect(), { once: true });
    settings();
    host.replaceChildren(scene);
  });
  return ready;
}
