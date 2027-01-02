import type { PreviewEngine } from './demo-types';
import { createSegments, type Segments } from './preview-segments';
import type { ProjectionFamilyId } from './projection-families';
import {
  applyProjectionThemeSurfaceStyle,
  watchProjectionThemeSurfaceStyle,
} from './projection-theme';

const ENGINE_KEY = 'preview-engine';
const CHANGE = 'proto-preview:settings';

type Setting = 'controlProfile' | 'glassLevel' | 'glassQuality' | 'glassAdaptive';

function read(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage is optional. The choice then lasts for this page.
  }
}

/** A choice made on this page counts first, because it may not have been stored. */
export const preferredEngine = (): PreviewEngine =>
  (document.documentElement.dataset.previewEngine ?? read(ENGINE_KEY)) === 'adapter'
    ? 'adapter'
    : 'compiler';

/**
 * The choices of a preview besides its framework. The engine and the look of Liquid Glass hold for
 * every preview of the page.
 */
export function createPreviewSettings(
  root: HTMLElement,
  family: ProjectionFamilyId,
  onEngine: (engine: PreviewEngine) => void
) {
  const doc = root.ownerDocument;
  const page = doc.documentElement;
  const zh = page.lang.toLowerCase().startsWith('zh');
  const text = (en: string, cn: string) => (zh ? cn : en);
  const engineMount = root.querySelector<HTMLElement>('[data-preview-engine]');
  const lookMount = root.querySelector<HTMLElement>('[data-preview-look]');
  let engine = preferredEngine();
  let native = false;
  let disposed = false;
  const controls: { segments: Segments<string>; read(): string }[] = [];
  const syncAll = () => {
    for (const { segments, read } of controls) segments.value = read();
  };

  async function add(
    mount: HTMLElement,
    options: {
      name: string;
      label: string;
      showLabel?: boolean;
      choices: readonly (readonly [string, string])[];
      read(): string;
      choose(value: string): void;
    }
  ) {
    const slot = doc.createElement('div');
    slot.className = 'proto-previewer__setting';
    if (options.showLabel) {
      const label = doc.createElement('span');
      label.textContent = options.label;
      label.setAttribute('aria-hidden', 'true');
      slot.append(label);
    }
    // Hold the place in order while the parts load.
    mount.append(slot);
    const segments = await createSegments({
      document: doc,
      family,
      name: options.name,
      label: options.label,
      choices: options.choices,
      value: options.read(),
      onChoose(value) {
        options.choose(value);
        syncAll();
        doc.dispatchEvent(new CustomEvent(CHANGE, { detail: root }));
      },
    });
    if (disposed) return segments.dispose();
    segments.value = options.read();
    segments.disabled = native && options.name === 'engine';
    controls.push({ segments, read: options.read });
    slot.append(segments.element);
  }

  const look = (key: Setting, showLabel: boolean, label: string, choices: [string, string][]) =>
    add(lookMount!, {
      name: key,
      label,
      showLabel,
      choices,
      read: () => page.dataset[key] ?? 'auto',
      choose(value) {
        if (value === 'auto') delete page.dataset[key];
        else page.dataset[key] = value;
        write(`preview-${key}`, value === 'auto' ? '' : value);
      },
    });

  if (engineMount)
    void add(engineMount, {
      name: 'engine',
      label: text('Engine', '引擎'),
      choices: [
        ['compiler', 'Compiler'],
        ['adapter', 'Adapter'],
      ],
      read: () => (native ? 'compiler' : engine),
      choose(value) {
        engine = value as PreviewEngine;
        page.dataset.previewEngine = value;
        write(ENGINE_KEY, value);
        onEngine(engine);
      },
    });
  if (lookMount && family === 'liquid-glass') {
    void look('controlProfile', false, text('Style', '样式'), [
      ['auto', text('Auto', '自动')],
      ['coarse', 'iOS'],
      ['fine', 'macOS'],
    ]);
    void look('glassLevel', true, text('Glass', '玻璃'), [
      ['auto', text('Full', '完整')],
      ['light', text('Saver', '省电')],
      ['off', text('Off', '关闭')],
    ]);
    void look('glassQuality', true, text('Resolution', '采样精度'), [
      ['auto', text('Full', '原始')],
      ['balanced', text('Balanced', '均衡')],
      ['economy', text('Low', '低')],
    ]);
    void look('glassAdaptive', true, text('Tuning', '调节'), [
      ['auto', text('Fixed', '固定')],
      ['on', text('Adaptive', '自适应')],
    ]);
  }

  // Another preview of the page made a choice.
  const follow = (event: Event) => {
    if ((event as CustomEvent).detail === root) return;
    const next = preferredEngine();
    if (engineMount && next !== engine) {
      engine = next;
      onEngine(engine);
    }
    syncAll();
  };
  doc.addEventListener(CHANGE, follow);
  const stopTheme =
    lookMount && family !== 'shadcn'
      ? watchProjectionThemeSurfaceStyle(family, root, (theme) =>
          applyProjectionThemeSurfaceStyle(lookMount, theme)
        )
      : undefined;

  return {
    get engine() {
      return engine;
    },
    /** Flutter and GPUI have only compiler output. */
    setNative(next: boolean) {
      native = next;
      for (const { segments, read } of controls) {
        segments.value = read();
        if (segments.element.dataset.previewSegments === 'engine') segments.disabled = next;
      }
    },
    /** Says which parts of the demo do not run on compiler output. */
    report(adapterParts: readonly string[]) {
      const note = root.querySelector<HTMLElement>('[data-preview-engine-note]');
      if (!note) return;
      const parts = [...new Set(adapterParts)].sort();
      note.title = parts.join(', ');
      note.textContent =
        engine === 'adapter' || !parts.length || native
          ? ''
          : text(
              `Not on the compiler here yet, runs on the Adapter: ${parts.join(', ')}`,
              `这里还没有走编译器、由 Adapter 运行的部件：${parts.join('、')}`
            );
    },
    dispose() {
      disposed = true;
      stopTheme?.();
      doc.removeEventListener(CHANGE, follow);
      for (const { segments } of controls) segments.dispose();
      controls.length = 0;
    },
  };
}
