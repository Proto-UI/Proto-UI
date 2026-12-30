/** The page side of a preview, the same for both engines. It paints the picture behind the demo,
 * follows the preferences, runs the demo's own setup and reports to the page that holds the frame. */
import { paintWallpaper } from '../../src/components/PrototypePreviewer/preview-wallpaper';
import { createBridge, type Engine } from './bridge';
// Written by the build: the setup and the ref texts of each demo that has them.
import { setups } from 'virtual:setups';

interface NativeEngine extends Engine {
  /** RGBA rows of the picture at the size of the frame in device pixels. */
  scene(pixels: Uint8Array, width: number, height: number): void;
  /** The width of the page around the frame. The classes of a page are written for it. */
  viewport(width: number): void;
  preferences(dark: boolean, opaque: boolean, contrast: boolean, forcedColors: boolean): void;
}

const params = new URLSearchParams(location.search);
export const demo = params.get('demo') ?? '';
const target = document.documentElement.dataset.target!;
if (parent !== window) document.documentElement.lang = parent.document.documentElement.lang;

function send(event: string, data: Record<string, unknown> = {}) {
  parent.postMessage(
    { type: 'proto-ui:native-preview', target, demo, event, ...data },
    location.origin
  );
}

export function fail(error: unknown) {
  console.error(error);
  send('error', { message: String(error).split('\n')[0] });
}

/** A press before the setup has run would find no callback, so the page waits for both. */
const pending = new Set(['frame', 'setup']);
function done(part: string) {
  if (pending.delete(part) && !pending.size) send('ready');
}

let signal: ((ref: string, name: string, detail: unknown) => void) | undefined;

/** What the engine calls. */
export const host = {
  demo,
  ready: () => done('frame'),
  fail,
  material(state: string) {
    document.documentElement.dataset.material = state;
    send('material', { material: state });
  },
  /** Every signal of every part. `ref` is empty for a part without one. */
  signal(part: string, ref: string, name: string, detail: string) {
    const value: unknown = detail ? JSON.parse(detail) : undefined;
    send('signal', { part, name, detail: value });
    if (!ref) return;
    // The engine is still inside its own update. The callback of the setup calls it again.
    queueMicrotask(() => {
      try {
        signal?.(ref, name, value);
      } catch (error) {
        fail(error);
      }
    });
  },
  async attach(engine: NativeEngine) {
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const opaque = matchMedia('(prefers-reduced-transparency: reduce)');
    const contrast = matchMedia('(prefers-contrast: more)');
    const forced = matchMedia('(forced-colors: active)');
    let level = params.get('glass') ?? 'full';

    const canvas = document.createElement('canvas');
    const paint = canvas.getContext('2d', { willReadFrequently: true })!;
    let shown = '';
    function scene() {
      const ratio = level === 'light' ? 1 : devicePixelRatio;
      const width = Math.round(innerWidth * ratio);
      const height = Math.round(innerHeight * ratio);
      const key = `${width} ${height} ${dark.matches}`;
      if (!width || !height || key === shown) return;
      shown = key;
      [canvas.width, canvas.height] = [width, height];
      paintWallpaper(paint, width, height, dark.matches);
      const { data } = paint.getImageData(0, 0, width, height);
      engine.scene(new Uint8Array(data.buffer), width, height);
    }
    function update() {
      engine.preferences(
        dark.matches,
        opaque.matches || level === 'off',
        contrast.matches,
        forced.matches
      );
      scene();
    }
    const viewport = () => engine.viewport(parent.innerWidth);
    parent.addEventListener('resize', viewport);
    addEventListener('pagehide', () => parent.removeEventListener('resize', viewport));
    viewport();
    addEventListener('resize', scene);
    for (const query of [dark, opaque, contrast, forced]) query.addEventListener('change', update);
    addEventListener('message', ({ origin, source, data }) => {
      if (origin !== location.origin || source !== parent) return;
      if (data?.type !== 'proto-ui:native-settings') return;
      if (!['full', 'light', 'off'].includes(data.glass)) return;
      level = data.glass;
      update();
    });
    update();

    const found = setups[demo];
    if (!found) return done('setup');
    try {
      const bridge = createBridge({ texts: found.texts, document, engine });
      signal = bridge.signal;
      (await found.load()).default.setup(bridge.context);
      done('setup');
    } catch (error) {
      fail(error);
    }
  },
};

addEventListener('error', (event) => fail(event.message));
addEventListener('unhandledrejection', (event) => fail(event.reason));
Object.assign(window, { protoHost: host });
