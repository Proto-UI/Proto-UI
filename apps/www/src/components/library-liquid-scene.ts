import type { EffectsPort } from '@proto.ui/core';
import type { VisualFeedbackSink } from '@proto.ui/module-feedback';
import {
  createCanvasBackdropLease,
  createWebMaterialPreferences,
  createWebMaterialSink,
  type MaterialPaletteSnapshot,
} from '@proto.ui/adapter-base/web-material';
import { THEME } from '../../../../packages/prototypes/liquid-glass/src/theme';
import { createPreviewMaterialSink } from './PrototypePreviewer/preview-material-sink';
import { registerPreviewMaterialProvider } from './PrototypePreviewer/preview-material-provider';

export const LIQUID_CARD_CANDIDATE_TAG = 'wc-library-liquid-optical-surface';
const records = new WeakMap<HTMLElement, ReturnType<typeof createScene>>();
const scopes = new WeakMap<ParentNode, () => void>();
export type LibraryLiquidCandidateHarness = Pick<
  ReturnType<typeof createScene>,
  'state' | 'sourceEnabled'
>;
const familyIsDark = (owner: HTMLElement, scheme: MediaQueryList) => {
  for (let node: HTMLElement | null = owner; node; node = node.parentElement) {
    if (node.classList.contains('dark') || node.dataset.theme === 'dark') return true;
    if (node.classList.contains('light') || node.dataset.theme === 'light') return false;
  }
  return scheme.matches;
};

/** The source is this visible Canvas, drawn from deterministic first-party
 * geometry. Gradients belong to the scene artwork, not a material substitute. */
export function drawLibraryLiquidBackdrop(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  dark: boolean
) {
  context.fillStyle = dark ? '#18243b' : '#e4ebf4';
  context.fillRect(0, 0, width, height);
  const shapes = dark ? ['#374d78', '#795b83', '#356974'] : ['#99bedf', '#ddadc5', '#97cfcc'];
  for (let index = 0; index < shapes.length; index++) {
    const x = width * [0.12, 0.62, 0.94][index];
    const y = height * [0.12, 0.8, 0.12][index];
    const gradient = context.createRadialGradient(x, y, 0, x, y, Math.max(width, height) * 0.55);
    gradient.addColorStop(0, shapes[index]);
    gradient.addColorStop(1, dark ? '#18243b00' : '#e4ebf400');
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
  }
  // Sharp edges make actual refraction observable without text/font inputs.
  context.strokeStyle = dark ? '#abc1dc' : '#fbfcff';
  context.lineWidth = Math.max(1, width / 240);
  for (let line = 0; line < 5; line++) {
    context.beginPath();
    context.moveTo(width * (0.08 + line * 0.2), 0);
    context.bezierCurveTo(
      width * (0.22 + line * 0.2),
      height * 0.32,
      width * (line * 0.2),
      height * 0.72,
      width * (0.16 + line * 0.2),
      height
    );
    context.stroke();
  }
}

function createScene(owner: HTMLElement) {
  const document = owner.ownerDocument,
    win = document.defaultView!;
  const canvas = owner.querySelector<HTMLCanvasElement>('canvas[data-library-liquid-canvas]');
  const target = owner.querySelector<HTMLElement>(
    `[data-library-liquid-optical] ${LIQUID_CARD_CANDIDATE_TAG}`
  );
  if (
    !canvas ||
    canvas.parentElement !== owner ||
    !target ||
    !target.closest('a[data-library-action]')
  )
    throw new Error('library-liquid-scene-ownership-invalid');
  const source = createCanvasBackdropLease(owner, canvas);
  const preferences = createWebMaterialPreferences(win);
  const systemScheme = win.matchMedia('(prefers-color-scheme: dark)');
  let dark = familyIsDark(owner, systemScheme),
    retired = false,
    available = true,
    signature = '';
  const colours = (revision: number): MaterialPaletteSnapshot => {
    const scheme = dark ? 'dark' : 'light';
    return { revision, scheme, colors: THEME[scheme] };
  };
  let palette = colours(1);
  const paletteListeners = new Set<() => void>();
  const options = {
    source,
    preferences,
    palette: {
      current: () => palette,
      subscribe(callback: () => void) {
        paletteListeners.add(callback);
        return () => {
          paletteListeners.delete(callback);
        };
      },
    },
  };
  const stops: Array<() => void> = [];
  let scheduled: number | null = null;
  function metadata() {
    const rootStyle = win.getComputedStyle(document.documentElement),
      text = win.getComputedStyle(
        target!.querySelector('[data-library-part="liquid-glass-text"]') ?? target!
      );
    return {
      locale: document.documentElement.lang,
      viewport: { width: win.innerWidth, height: win.innerHeight },
      dpr: win.devicePixelRatio,
      theme: dark ? 'dark' : 'light',
      rootFontSize: rootStyle.fontSize,
      scene: owner.getBoundingClientRect().toJSON(),
      action: target!.getBoundingClientRect().toJSON(),
      font: { family: text.fontFamily, size: text.fontSize, lineHeight: text.lineHeight },
      tokens: target!.getAttribute('data-pui-style'),
      recipe: target!.dataset.libraryProps,
      sourceRevision: source.current()?.revision ?? null,
    };
  }
  function draw(force = false) {
    if (retired || !available || owner.ownerDocument !== document || !owner.isConnected) return;
    const nextDark = familyIsDark(owner, systemScheme);
    if (nextDark !== dark) {
      source.revoke();
      dark = nextDark;
      palette = colours(palette.revision + 1);
      for (const callback of [...paletteListeners]) callback();
    }
    const rect = canvas!.getBoundingClientRect();
    const next = JSON.stringify([rect.width, rect.height, win.devicePixelRatio, dark]);
    if (!force && next === signature && source.current()) return;
    signature = next;
    try {
      source.draw((context, width, height) =>
        drawLibraryLiquidBackdrop(context, width, height, dark)
      );
      owner.dataset.libraryLiquidState = source.current() ? 'source-ready' : 'unavailable';
      delete owner.dataset.libraryLiquidError;
    } catch (error) {
      owner.dataset.libraryLiquidState = 'unavailable';
      owner.dataset.libraryLiquidError = String(error);
      // Keep the ordinary Surface and native anchor functional when this
      // browser cannot acquire the owned Canvas. No optical receipt is issued.
    }
  }
  const schedule = () => {
    if (retired || scheduled !== null) return;
    scheduled = win.requestAnimationFrame(() => {
      scheduled = null;
      draw();
    });
  };
  const resize = win.ResizeObserver ? new win.ResizeObserver(schedule) : null;
  resize?.observe(owner);
  resize?.observe(target);
  stops.push(() => resize?.disconnect());
  const mutation = new win.MutationObserver(schedule);
  for (let node: HTMLElement | null = owner; node; node = node.parentElement) {
    mutation.observe(node, {
      attributes: true,
      attributeFilter: ['class', 'data-theme', 'style'],
    });
  }
  stops.push(() => mutation.disconnect());
  systemScheme.addEventListener('change', schedule);
  stops.push(() => systemScheme.removeEventListener('change', schedule));
  win.addEventListener('resize', schedule);
  stops.push(() => win.removeEventListener('resize', schedule));
  try {
    draw();
    // The candidate can already be connected when Astro re-enters this page.
    // Rebind its current feedback frame without replacing the host or its children.
    stops.push(
      registerPreviewMaterialProvider(target, (host, effects) =>
        host === target ? createWebMaterialSink(host, effects, options) : null
      )
    );
  } catch (error) {
    retired = true;
    for (const stop of stops.splice(0)) {
      try {
        stop();
      } catch {
        /* keep acquisition failure */
      }
    }
    try {
      source.dispose();
    } catch {
      /* keep acquisition failure */
    }
    throw error;
  }
  const record = {
    owner,
    target,
    source,
    users: 0,
    state() {
      return {
        ...metadata(),
        quality: target!.dataset.materialQuality,
        reason: target!.dataset.materialReason,
        source: target!.dataset.materialSource,
        image: win.getComputedStyle(target!).backgroundImage,
        retired,
      };
    },
    sourceEnabled(value: boolean) {
      available = value;
      if (!value) {
        source.revoke();
        owner.dataset.libraryLiquidState = 'unavailable';
      } else draw(true);
    },
    dispose() {
      if (retired) return;
      retired = true;
      if (scheduled !== null) win.cancelAnimationFrame(scheduled);
      for (const stop of stops.splice(0)) stop();
      source.dispose();
      paletteListeners.clear();
      if (records.get(owner) === record) records.delete(owner);
    },
  };
  return record;
}

export function initLibraryLiquidScenes(scope: ParentNode = document) {
  if (scopes.has(scope)) return scopes.get(scope)!;
  const owned: ReturnType<typeof createScene>[] = [];
  for (const owner of scope.querySelectorAll<HTMLElement>('[data-library-liquid-scene]')) {
    try {
      const record = records.get(owner) ?? createScene(owner);
      records.set(owner, record);
      record.users++;
      owned.push(record);
    } catch (error) {
      owner.dataset.libraryLiquidState = 'unavailable';
      owner.dataset.libraryLiquidError = String(error);
    }
  }
  const release = () => {
    if (scopes.get(scope) !== release) return;
    scopes.delete(scope);
    for (const record of owned) if (--record.users === 0) record.dispose();
  };
  scopes.set(scope, release);
  return release;
}
export function createLibraryLiquidMaterialSink(
  host: HTMLElement,
  effects: EffectsPort
): VisualFeedbackSink | null {
  if (host.localName !== LIQUID_CARD_CANDIDATE_TAG || !host.closest('[data-library-liquid-scene]'))
    return null;
  return createPreviewMaterialSink(host, effects);
}
/** Candidate-route harness only. It never exists on the default Library route. */
export function installLibraryLiquidCandidateHarness(scope: ParentNode = document) {
  const document =
    (scope as Node).nodeType === 9 ? (scope as Document) : (scope as Node).ownerDocument;
  const win = document!.defaultView!;
  const current = () => {
    const owner = scope.querySelector<HTMLElement>('[data-library-liquid-scene]');
    const record = owner && records.get(owner);
    if (!record) throw new Error('library-liquid-candidate-not-initialized');
    return record;
  };
  const harness = {
    state: () => current().state(),
    sourceEnabled: (value: boolean) => current().sourceEnabled(value),
  };
  (win as typeof win & { libraryLiquidCardCandidate?: typeof harness }).libraryLiquidCardCandidate =
    harness;
  return () => {
    const target = win as typeof win & { libraryLiquidCardCandidate?: typeof harness };
    if (target.libraryLiquidCardCandidate === harness) delete target.libraryLiquidCardCandidate;
  };
}
