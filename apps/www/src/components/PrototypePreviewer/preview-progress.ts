import './preview-progress.css';
import type { RuntimeId } from './runtimes/ids';

export type PreviewProgressStage = 'load' | 'adapt' | 'render' | 'compile';
export type PreviewProgressFamily = 'shadcn' | 'brutalist' | 'duostrap' | 'liquid-glass' | 'base';
export type PreviewProgressLanguage = 'zh' | 'en';

const RUNTIME_LABELS: Record<RuntimeId, string> = {
  wc: 'Web Components',
  react: 'React',
  vue: 'Vue',
  vue2: 'Vue 2',
};

const STAGE_COPY = {
  zh: {
    load: '正在加载组件',
    render: '正在渲染组件',
    compile: '正在编译组件',
    adapt: (framework: string) => `正在适配 ${framework}`,
  },
  en: {
    load: 'Loading component',
    render: 'Rendering component',
    compile: 'Compiling component',
    adapt: (framework: string) => `Adapting to ${framework}`,
  },
} as const;

function stageLabel(
  stage: PreviewProgressStage,
  language: PreviewProgressLanguage,
  runtime: RuntimeId
): string {
  const copy = STAGE_COPY[language];
  if (stage === 'adapt') return copy.adapt(RUNTIME_LABELS[runtime] ?? runtime);
  return copy[stage];
}

export type PreviewProgressHandle = {
  /** Start a new generation. The overlay is only inserted after `delayMs` of unfinished work. */
  begin(init: {
    generation: number;
    family: string;
    language: PreviewProgressLanguage;
    runtime: RuntimeId;
    theme?: () => Readonly<Record<string, string>>;
  }): void;
  /** Advance along real boundaries; `plan === null` keeps the stage text without a denominator. */
  update(
    generation: number,
    update: { plan: readonly PreviewProgressStage[] | null; stage: PreviewProgressStage }
  ): void;
  /** Hide immediately when this generation settles. Never clears a newer generation. */
  done(generation: number): void;
  dispose(): void;
  /** Visible overlay element (test/debug inspection). */
  element(): HTMLElement | null;
};

export function normalizeProgressFamily(family: string): PreviewProgressFamily {
  return family === 'shadcn' ||
    family === 'brutalist' ||
    family === 'duostrap' ||
    family === 'liquid-glass'
    ? family
    : 'base';
}

/**
 * Canvas-centered, projection-themed progress indicator. Pure DOM/CSS (no canvas
 * or WebGL). Updates only on reported stage/plan transitions and never delays mount.
 */
export function createPreviewProgress(
  container: HTMLElement,
  options: { delayMs?: number } = {}
): PreviewProgressHandle {
  const doc = container.ownerDocument;
  const delayMs = options.delayMs ?? 120;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let root: HTMLElement | null = null;
  let card: HTMLElement | null = null;
  let label: HTMLElement | null = null;
  let count: HTMLElement | null = null;
  let track: HTMLElement | null = null;
  let segments: HTMLElement[] = [];
  let disposed = false;
  let state: {
    generation: number;
    family: PreviewProgressFamily;
    language: PreviewProgressLanguage;
    runtime: RuntimeId;
    theme?: () => Readonly<Record<string, string>>;
    plan: readonly PreviewProgressStage[] | null;
    stage: PreviewProgressStage;
  } | null = null;

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const render = () => {
    if (!root || !card || !label || !count || !track || !state) return;
    const { language, runtime, plan, stage } = state;
    const text = stageLabel(stage, language, runtime);
    label.textContent = text;
    track.setAttribute('aria-label', text);

    const index = plan ? plan.indexOf(stage) : -1;
    if (plan && plan.length > 0 && index >= 0) {
      count.hidden = false;
      count.textContent = `${index + 1}/${plan.length}`;
      track.setAttribute('aria-valuemin', '1');
      track.setAttribute('aria-valuemax', String(plan.length));
      track.setAttribute('aria-valuenow', String(index + 1));
      if (segments.length !== plan.length) {
        track.replaceChildren();
        segments = plan.map(() => {
          const segment = doc.createElement('div');
          segment.className = 'pui-preview-progress__seg';
          track!.appendChild(segment);
          return segment;
        });
      }
      segments.forEach((segment, i) => {
        const kind = i < index ? 'is-done' : i === index ? 'is-current' : 'is-pending';
        segment.className = `pui-preview-progress__seg ${kind}`;
      });
    } else {
      // Plan not resolved yet: report the stage without inventing a denominator.
      count.hidden = true;
      count.textContent = '';
      track.removeAttribute('aria-valuemin');
      track.removeAttribute('aria-valuemax');
      track.removeAttribute('aria-valuenow');
      if (segments.length !== 1 || !segments[0].classList.contains('is-indeterminate')) {
        track.replaceChildren();
        const segment = doc.createElement('div');
        segment.className = 'pui-preview-progress__seg is-indeterminate';
        track.appendChild(segment);
        segments = [segment];
      }
    }
  };

  const show = () => {
    timer = null;
    if (disposed || !state || root) return;
    // Resolve theme tokens just once and only for an overlay that will be shown.
    let theme: Readonly<Record<string, string>> | undefined;
    try {
      theme = state.theme?.();
    } catch {
      // A loading indicator can use its CSS defaults. The switch owns any
      // required theme validation, error reporting and retry state.
    }
    const view = container.ownerDocument.defaultView;
    if (view && view.getComputedStyle(container).position === 'static') {
      container.style.position = 'relative';
    }
    root = doc.createElement('div');
    root.dataset.projection = state.family;
    root.className = 'pui-preview-progress';
    root.setAttribute('data-preview-progress', '');
    card = doc.createElement('div');
    card.className = 'pui-preview-progress__card';
    if (theme) {
      for (const [name, value] of Object.entries(theme)) card.style.setProperty(name, value);
    }
    const header = doc.createElement('div');
    header.className = 'pui-preview-progress__header';
    label = doc.createElement('span');
    label.className = 'pui-preview-progress__label';
    label.setAttribute('role', 'status');
    label.setAttribute('aria-live', 'polite');
    label.setAttribute('aria-atomic', 'true');
    count = doc.createElement('span');
    count.className = 'pui-preview-progress__count';
    count.setAttribute('aria-hidden', 'true');
    count.hidden = true;
    header.append(label, count);
    track = doc.createElement('div');
    track.className = 'pui-preview-progress__track';
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-label', label.textContent);
    card.append(header, track);
    root.append(card);
    container.appendChild(root);
    render();
  };

  return {
    begin(init) {
      if (disposed) return;
      clearTimer();
      if (root) {
        root.remove();
        root = card = label = count = track = null;
        segments = [];
      }
      state = {
        generation: init.generation,
        family: normalizeProgressFamily(init.family),
        language: init.language,
        runtime: init.runtime,
        theme: init.theme,
        plan: null,
        stage: 'load',
      };
      timer = setTimeout(show, delayMs);
    },
    update(generation, update) {
      if (disposed || !state || state.generation !== generation) return;
      state = { ...state, plan: update.plan, stage: update.stage };
      if (root) render();
    },
    done(generation) {
      if (disposed || !state || state.generation !== generation) return;
      clearTimer();
      if (root) {
        root.remove();
        root = card = label = count = track = null;
        segments = [];
      }
      state = null;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimer();
      root?.remove();
      root = card = label = count = track = null;
      segments = [];
      state = null;
    },
    element() {
      return root;
    },
  };
}
