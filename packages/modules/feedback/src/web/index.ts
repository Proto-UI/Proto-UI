import {
  snapshotMaterialCandidate,
  snapshotMaterialSlot,
  type MaterialCandidate,
  type MaterialIntent,
  type MaterialIntentFrame,
  type MaterialSlot,
  type MaterialSourceRequest,
} from '@proto.ui/core';
import { runAllSteps } from '@proto.ui/core/internal';
import { oklabToLinearSrgb } from '../motion/color';
import {
  resolveMaterialStyle,
  type MaterialPaletteSnapshot,
  type MaterialPaletteSource,
} from '../material/style';
import { glassLevel, observeMaterialDocument } from './material-document';
import { materialGeometry } from './material-geometry';
import { unlitForeground } from './touch-light';
import {
  resolveMaterialPolicy,
  type MaterialBackend,
  type MaterialDecision,
  type MaterialMotion,
  type MaterialPolicyInput,
  type MaterialPolicyResult,
  type MaterialProviderFacts,
  type MaterialSourceFacts,
  type Rgba,
} from '../material/shared-policy';

export type {
  MaterialPalette,
  MaterialPaletteSnapshot,
  MaterialPaletteSource,
} from '../material/style';

export {
  resolveMaterialPolicy,
  type MaterialBackend,
  type MaterialCandidate,
  type MaterialDecision,
  type MaterialIntent,
  type MaterialMotion,
  type MaterialPolicyInput,
  type MaterialPolicyResult,
  type MaterialProviderFacts,
  type MaterialSlot,
  type MaterialSourceFacts,
  type MaterialSourceRequest,
  type Rgba,
};

export type Option<Value> = Readonly<{ kind: 'none' }> | Readonly<{ kind: 'some'; value: Value }>;

export interface MaterialRealizationFrame {
  readonly root: HTMLElement;
  readonly generation: number;
  readonly revision: number;
  readonly slot: MaterialSlot;
  readonly candidate: MaterialCandidate;
  readonly policy: MaterialPolicyResult;
  readonly scheme: 'light' | 'dark';
  readonly fallback: Readonly<{ fill: Rgba; foreground: Rgba }>;
  readonly geometry: MaterialPolicyInput['geometry'];
  readonly preferences: MaterialPolicyInput['preferences'];
}

/** What a part asks of its material at one moment. The tokens are its complete merged style. */
export type MaterialPaintFrame = Readonly<{ tokens: readonly string[] } & MaterialIntentFrame>;

/** Paints one root by itself. It decides from the frame and the page, also between two frames. */
export interface MaterialPainter {
  commit(frame: MaterialPaintFrame): void;
  release(): void;
}

export interface MaterialHostProvider {
  /** A host with painters owns the whole decision. The policy and the other members are not read. */
  painter?(root: HTMLElement): MaterialPainter;
  readonly facts?: MaterialProviderFacts;
  readonly palette?: MaterialPaletteSource;
  sourceFacts?(slot: MaterialSourceRequest, root: HTMLElement): MaterialSourceFacts;
  commit?(frame: MaterialRealizationFrame): void;
  release?(root: HTMLElement): void;
  subscribe?(invalidate: () => void, signal?: AbortSignal): () => void;
}

export interface MaterialSample {
  readonly generation: number;
  readonly revision: number;
  readonly decision: MaterialDecision;
  readonly requestedIntent: Option<MaterialIntent>;
  readonly selectedBackend: Option<MaterialBackend>;
  readonly selectedProfile: Option<string>;
  readonly effectiveMotion: Option<MaterialMotion>;
  readonly diagnostics: readonly string[];
}

export interface MaterialLayoutFrame {
  readonly generation: number;
  readonly revision: number;
  readonly root: HTMLElement;
  readonly bounds: DOMRect;
  readonly measurable: boolean;
}

export interface MaterialGeometryHost {
  current(): MaterialLayoutFrame | undefined;
  listen(signal: AbortSignal, listener: (frame: MaterialLayoutFrame) => void): void;
}

export { RootMotion } from './root-motion';
export { meltOutline, type MorphField, type MorphShape } from './anchor-morph';
export { offerMorphPaint, type MorphPainter, type MorphStage } from './anchor-morph-view';
export { TOUCH_LIGHT_MARK, setGlassFill, shownTouchLight } from './touch-light';
export { transparencyUnreportable } from './preference-support';

export interface MaterialPreferenceSource {
  /** A statement about the host, not about a value: it cannot report the transparency preference. */
  readonly transparencyUnreportable?: boolean;
  get(key: MaterialPrefKey): unknown;
  subscribe(
    keys: readonly MaterialPrefKey[],
    invalidate: () => void,
    signal?: AbortSignal
  ): () => void;
}

type MaterialPrefKey =
  | 'preference.reducedMotion'
  | 'preference.reducedTransparency'
  | 'preference.contrast'
  | 'preference.forcedColors';

const PREF_VALUES: Record<MaterialPrefKey, readonly string[]> = {
  'preference.reducedMotion': ['no-preference', 'reduce'],
  'preference.reducedTransparency': ['no-preference', 'reduce'],
  'preference.contrast': ['no-preference', 'less', 'more', 'custom'],
  'preference.forcedColors': ['none', 'active'],
};
const PREF_KEYS = Object.keys(PREF_VALUES) as MaterialPrefKey[];
const PAINT_PROPS = ['background-image', 'backdrop-filter', '-webkit-backdrop-filter'] as const;
const NONE = Object.freeze({ kind: 'none' } as const);
const opt = <T>(v: T | null): Option<T> =>
  v === null ? NONE : Object.freeze({ kind: 'some', value: v });
const clamp01 = (v: number) => (v <= 0 ? 0 : v >= 1 ? 1 : v);

function parseAlpha(token: string | undefined): number | null {
  if (token === undefined) return 1;
  const s = token.trim();
  if (!s) return null;
  const n = s.endsWith('%') ? Number(s.slice(0, -1)) / 100 : Number(s);
  return Number.isFinite(n) ? n : null;
}

function linearToSrgb(ch: number): number | null {
  if (!Number.isFinite(ch) || ch < -0.0005 || ch > 1.0005) return null;
  const c = clamp01(ch);
  return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

export function parseOpaqueCssColor(raw: string): Rgba | null {
  const text = raw.trim().toLowerCase();
  if (
    !text ||
    text === 'transparent' ||
    text === 'none' ||
    text.indexOf('/') !== text.lastIndexOf('/')
  )
    return null;
  const rgb = /^rgba?\(([^)]+)\)$/.exec(text);
  if (rgb) {
    const [cp, ap] = rgb[1]!
      .trim()
      .split('/')
      .map((s) => s.trim());
    const ch = cp!.includes(',')
      ? cp!.split(',').map((s) => s.trim())
      : cp!.split(/\s+/).filter(Boolean);
    const alpha = parseAlpha(
      ch.length === 4 && ap === undefined ? ch[3] : ch.length === 3 ? ap : ''
    );
    if ((ch.length !== 3 && !(ch.length === 4 && ap === undefined)) || alpha !== 1) return null;
    const nums = ch.slice(0, 3).map((t) => {
      const n = t.endsWith('%') ? Number(t.slice(0, -1)) / 100 : Number(t) / 255;
      return Number.isFinite(n) ? clamp01(n) : null;
    });
    return nums.every((n) => n !== null) ? [nums[0]!, nums[1]!, nums[2]!, 1] : null;
  }
  const srgb = /^color\(\s*srgb\s+([^)]+)\)$/.exec(text);
  if (srgb) {
    const [cp, ap] = srgb[1]!.split('/').map((s) => s.trim());
    const alpha = parseAlpha(ap);
    const parts = cp!.split(/\s+/).filter(Boolean);
    if (alpha !== 1 || parts.length !== 3) return null;
    const nums = parts.map((p) => (p.endsWith('%') ? Number(p.slice(0, -1)) / 100 : Number(p)));
    return nums.every((n) => Number.isFinite(n) && n >= -0.0005 && n <= 1.0005)
      ? [clamp01(nums[0]!), clamp01(nums[1]!), clamp01(nums[2]!), 1]
      : null;
  }
  const oklch = /^oklch\(([^)]+)\)$/.exec(text);
  if (oklch) {
    const [cp, ap] = oklch[1]!.split('/').map((s) => s.trim());
    const parts = cp!.split(/\s+/).filter(Boolean);
    const alpha = parseAlpha(ap);
    if (alpha !== 1 || parts.length !== 3) return null;
    const [lt, ct, ht] = parts as [string, string, string];
    const lRaw = lt.endsWith('%') ? Number(lt.slice(0, -1)) / 100 : Number(lt);
    const cRaw = ct.endsWith('%') ? (Number(ct.slice(0, -1)) / 100) * 0.4 : Number(ct);
    const hDeg =
      ht === 'none'
        ? 0
        : ht.endsWith('deg')
          ? Number(ht.slice(0, -3))
          : ht.endsWith('rad')
            ? (Number(ht.slice(0, -3)) * 180) / Math.PI
            : ht.endsWith('grad')
              ? Number(ht.slice(0, -4)) * 0.9
              : ht.endsWith('turn')
                ? Number(ht.slice(0, -4)) * 360
                : Number(ht);
    if (![lRaw, cRaw, hDeg].every(Number.isFinite)) return null;
    const rad = (hDeg * Math.PI) / 180;
    const rgb = oklabToLinearSrgb(lRaw, cRaw * Math.cos(rad), cRaw * Math.sin(rad)).map(
      linearToSrgb
    );
    return rgb.every((v) => v !== null) ? [rgb[0]!, rgb[1]!, rgb[2]!, 1] : null;
  }
  return null;
}

function paletteOf(provider?: MaterialHostProvider) {
  try {
    return provider?.palette;
  } catch {
    return undefined;
  }
}

const unknownStyle: MaterialPolicyInput['finalStyle'] = {
  provenance: 'unknown',
  fill: null,
  foreground: null,
  competingPaint: [],
};

function colorMatches(css: string, expected: Rgba) {
  return parseOpaqueCssColor(css)?.every((value, i) => Math.abs(value - expected[i]!) <= 1 / 255);
}

/** The host applies the tokens as classes or in their own attribute. */
function appliesTokens(root: HTMLElement, tokens: readonly string[]) {
  const own = root.getAttribute?.('data-pui-style')?.split(/\s+/) ?? [];
  return tokens.every((token) => own.includes(token) || root.classList?.contains(token));
}

/** Computed paint may disprove a committed pair. Only the authored tokens and
 * the current theme can supply it. Consumer classes never supply missing roles. */
function ownedStyle(
  view: MaterialView,
  css: CSSStyleDeclaration | null,
  palette: MaterialPaletteSnapshot | undefined,
  candidates: readonly MaterialCandidate[]
): MaterialPolicyInput['finalStyle'] {
  const { root, style } = view;
  if (!css || !palette || !style || !appliesTokens(root, style.tokens)) return unknownStyle;
  if (
    root.style.getPropertyValue('background-color') ||
    (css.backgroundImage && css.backgroundImage !== 'none') ||
    (css.backdropFilter && css.backdropFilter !== 'none') ||
    (css.getPropertyValue('-webkit-backdrop-filter') || 'none') !== 'none'
  )
    return unknownStyle;
  try {
    const candidate = candidates.length === 1 ? candidates[0] : undefined;
    const tinted = candidate?.intent === 'liquid-glass' && candidate.tint === 'style-fill';
    const inactive = root.matches?.(':disabled, [aria-disabled="true"]');
    const contrast = inactive ? 1 : tinted ? 3 : 4.5;
    const resolved = resolveMaterialStyle(style.tokens, palette.colors, contrast);
    if (
      !resolved.fill ||
      !resolved.foreground ||
      !colorMatches(css.backgroundColor, resolved.fill) ||
      !colorMatches(unlitForeground(root, css), resolved.foreground)
    )
      return unknownStyle;
    return resolved;
  } catch {
    // A palette whose roles cannot be read cannot establish paint ownership.
    return unknownStyle;
  }
}

function opaqueFallback(result: MaterialPolicyResult, reason: string): MaterialPolicyResult {
  return Object.freeze({
    ...result,
    decision: 'opaque-fallback' as const,
    selectedBackend: null,
    selectedProfile: null,
    effectiveMotion: null,
    diagnostics: Object.freeze([...result.diagnostics, reason]),
  });
}

function sameOpt<T>(a: Option<T>, b: Option<T>) {
  return a.kind === b.kind && (a.kind === 'none' || (b.kind === 'some' && a.value === b.value));
}

function sameSample(a: MaterialSample | undefined, b: MaterialSample) {
  return (
    !!a &&
    a.generation === b.generation &&
    a.revision === b.revision &&
    a.decision === b.decision &&
    sameOpt(a.requestedIntent, b.requestedIntent) &&
    sameOpt(a.selectedBackend, b.selectedBackend) &&
    sameOpt(a.selectedProfile, b.selectedProfile) &&
    sameOpt(a.effectiveMotion, b.effectiveMotion) &&
    a.diagnostics.length === b.diagnostics.length &&
    a.diagnostics.every((d, i) => d === b.diagnostics[i])
  );
}

type SavedInline = readonly [beforeVal: string, beforePri: string, appVal: string, appPri: string];
const inlinePair = (el: HTMLElement, p: string): [string, string] => [
  el.style.getPropertyValue(p),
  el.style.getPropertyPriority(p),
];
const setInline = (el: HTMLElement, p: string, val: string, pri: string) =>
  val ? el.style.setProperty(p, val, pri) : el.style.removeProperty(p);

interface MaterialView {
  readonly geometry: MaterialGeometryHost;
  readonly root: HTMLElement;
  readonly signal: AbortSignal;
  readonly lifetime: AbortController;
  readonly slot: MaterialSlot;
  readonly readCandidates: () => readonly MaterialCandidate[];
  readonly report?: (sample: MaterialSample) => void;
  preferenceSource?: MaterialPreferenceSource;
  provider?: MaterialHostProvider;
  style?: { authored: string; tokens: readonly string[] };
  document?: Document;
  watch?: ReturnType<typeof observeMaterialDocument>;
  defaultDocument?: Document;
  defaults?: MaterialPreferenceSource;
}

type Subscription<T> = { readonly source: T; dispose?: () => void };
type PaletteLease = Subscription<MaterialPaletteSource> & { revision: number };

export class MaterialSurface {
  readonly #defaultPref?: (doc?: Document) => MaterialPreferenceSource | undefined;
  #requested?: MaterialView;
  #view?: MaterialView;
  #prefs?: Subscription<MaterialPreferenceSource>;
  #host?: Subscription<MaterialHostProvider>;
  #palette?: PaletteLease;
  #activeProvider?: MaterialHostProvider;
  #painter?: Readonly<{ source: MaterialHostProvider; paint: MaterialPainter }>;
  #syncing = false;
  #pending = false;
  #syncFailure?: { error: unknown };
  #lastSample?: MaterialSample;
  #reservedBg?: SavedInline;
  #providerInline = new Map<string, SavedInline>();

  constructor(defaultPref?: (doc?: Document) => MaterialPreferenceSource | undefined) {
    this.#defaultPref = defaultPref;
  }

  attach(
    geometry: MaterialGeometryHost,
    root: HTMLElement,
    signal: AbortSignal,
    slot: MaterialSlot,
    readCandidates: () => readonly MaterialCandidate[],
    report?: (sample: MaterialSample) => void,
    preferenceSource?: MaterialPreferenceSource,
    provider?: MaterialHostProvider
  ): void {
    if (signal.aborted) {
      this.#requested = undefined;
    } else {
      let declaration: MaterialSlot;
      try {
        declaration = snapshotMaterialSlot(slot);
      } catch {
        // The policy reports invalid-material-slot for a rejected declaration.
        declaration = slot;
      }
      this.#requested = {
        geometry,
        root,
        signal,
        lifetime: new AbortController(),
        slot: declaration,
        readCandidates,
        report,
        preferenceSource,
        provider,
      };
    }
    this.#sync();
  }

  /** Called after landing the author's merged classes and immediately before
   * committing their geometry. That commit publishes both facts together. */
  commitStyle(authored: string): void {
    const view = this.#requested;
    if (!view || view.style?.authored === authored) return;
    const text = typeof authored === 'string' ? authored.trim() : '';
    view.style = text ? { authored, tokens: text.split(/\s+/) } : undefined;
  }

  update(preferenceSource?: MaterialPreferenceSource, provider?: MaterialHostProvider): void {
    const view = this.#requested;
    if (
      !view ||
      (view.preferenceSource === preferenceSource &&
        view.provider === provider &&
        this.#palette?.source === paletteOf(provider) &&
        view.document === view.root.ownerDocument)
    )
      return;
    view.preferenceSource = preferenceSource;
    view.provider = provider;
    this.#sync();
  }

  readonly #onAbort = () => this.#sync();

  // Detach the old listener before disposal. A failing disposer must not strand
  // its paint or prevent a replacement requested during cleanup from binding.
  #retire(dispose?: () => void) {
    try {
      dispose?.();
    } catch (error) {
      this.#syncFailure ??= { error };
    }
  }

  #bindPrefs(view: MaterialView) {
    const document = view.preferenceSource ? undefined : view.root.ownerDocument;
    if (document !== view.defaultDocument) {
      view.defaultDocument = document;
      view.defaults = document && this.#defaultPref?.(document);
    }
    const source = view.preferenceSource ?? view.defaults;
    if (source === this.#prefs?.source) return;
    const previous = this.#prefs;
    this.#prefs = undefined;
    this.#retire(previous?.dispose);
    if (!source || this.#pending) return;
    const lease: Subscription<MaterialPreferenceSource> = { source };
    try {
      lease.dispose = source.subscribe(
        PREF_KEYS,
        () => {
          if (this.#prefs === lease) this.#sync();
        },
        view.lifetime.signal
      );
    } catch {
      // Without a live observation, all four inputs remain unknown.
      return;
    }
    this.#prefs = lease;
  }

  #bindProvider(view: MaterialView) {
    const source = view.provider;
    if (source === this.#host?.source) return;
    const previous = this.#host;
    this.#host = undefined;
    this.#retire(previous?.dispose);
    this.#releasePainter();
    if (!source || this.#pending) return;
    const lease: Subscription<MaterialHostProvider> = { source };
    try {
      lease.dispose = source.subscribe?.(() => {
        if (this.#host === lease) this.#sync();
      }, view.lifetime.signal);
    } catch {
      // A failed provider subscription cannot certify a current source.
      return;
    }
    this.#host = lease;
  }

  #bindPalette(view: MaterialView) {
    const source = paletteOf(view.provider);
    if (source === this.#palette?.source) return;
    const previous = this.#palette;
    this.#palette = undefined;
    this.#retire(previous?.dispose);
    if (!source || this.#pending) return;
    const lease: PaletteLease = { source, revision: 0 };
    try {
      lease.dispose = source.subscribe(() => {
        if (this.#palette === lease) this.#sync();
      });
    } catch {
      // Without invalidation a previously resolved theme could outlive its owner.
      return;
    }
    if (typeof lease.dispose === 'function') this.#palette = lease;
  }

  #readPalette(): MaterialPaletteSnapshot | undefined {
    const lease = this.#palette;
    if (!lease) return;
    try {
      const { revision, colors, scheme } = lease.source.current();
      if (!Number.isSafeInteger(revision) || revision < lease.revision) return;
      lease.revision = revision;
      if (!colors || typeof colors !== 'object' || Array.isArray(colors)) return;
      return {
        revision,
        colors,
        scheme: scheme === 'light' || scheme === 'dark' ? scheme : undefined,
      };
    } catch {
      return undefined;
    }
  }

  #restoreBg(root: HTMLElement) {
    if (!this.#reservedBg) return;
    const [bv, bp, av, ap] = this.#reservedBg;
    const [cv, cp] = inlinePair(root, 'background-color');
    if (cv === av && cp === ap) setInline(root, 'background-color', bv, bp);
    this.#reservedBg = undefined;
  }

  #suspendOwned(root: HTMLElement) {
    if (this.#reservedBg) this.#restoreBg(root);
    for (const [prop, [bv, bp, av, ap]] of this.#providerInline) {
      const [cv, cp] = inlinePair(root, prop);
      if (cv === av && cp === ap) {
        setInline(root, prop, bv, bp);
      } else {
        // A later commit must take a fresh baseline if the host reclaimed this property.
        this.#providerInline.delete(prop);
      }
    }
  }

  #resumeOwned(root: HTMLElement) {
    for (const [prop, [bv, bp, av, ap]] of this.#providerInline) {
      const [cv, cp] = inlinePair(root, prop);
      if (cv === bv && cp === bp) {
        setInline(root, prop, av, ap);
      } else {
        // A read callback reclaimed the suspended declaration. Each retry drops
        // an entry, and only a completed sample can acquire paint again.
        this.#providerInline.delete(prop);
        this.#pending = true;
      }
    }
  }

  #releaseLease(root: HTMLElement) {
    this.#restoreBg(root);
    const old = this.#activeProvider;
    if (!old) return;
    this.#activeProvider = undefined;
    // A provider may unconditionally remove its CSS on release. Capture host
    // edits before that callback, including priority-only ownership changes.
    const restore = new Map<string, [string, string]>();
    restore.set('background-color', inlinePair(root, 'background-color'));
    for (const prop of PAINT_PROPS) {
      const live = inlinePair(root, prop);
      const owned = this.#providerInline.get(prop);
      restore.set(
        prop,
        owned && live[0] === owned[2] && live[1] === owned[3] ? [owned[0], owned[1]] : live
      );
    }
    this.#providerInline.clear();
    try {
      old.release?.(root);
    } catch {
      // Reclaim the lease below even if the provider failed during cleanup.
    }
    // #sync serializes replacement commits until this release has finished.
    for (const [prop, [value, priority]] of restore) {
      const [cv, cp] = inlinePair(root, prop);
      if (cv !== value || cp !== priority) setInline(root, prop, value, priority);
    }
  }

  #sync(): void {
    // A provider can invalidate or replace the view inside commit. Finish recording
    // its owned paint before the next pass measures or releases that paint.
    if (this.#syncing) {
      this.#pending = true;
      return;
    }
    this.#syncing = true;
    try {
      do {
        this.#pending = false;
        if (this.#requested?.signal.aborted) this.#requested = undefined;
        const view = this.#requested;
        const previous = this.#view;
        if (previous && previous !== view) this.#retire(() => this.#teardown(previous));
        if (!view || this.#pending) continue;
        if (!this.#view) {
          this.#view = view;
          view.signal.addEventListener('abort', this.#onAbort, { once: true });
          view.geometry.listen(view.lifetime.signal, () => {
            if (this.#view === view) this.#sync();
          });
        }
        if (!this.#pending && view.document !== view.root.ownerDocument) {
          view.watch?.stop();
          const doc = (view.document = view.root.ownerDocument);
          view.watch = observeMaterialDocument(view.root, () => {
            if (this.#view === view && view.document === doc) this.#sync();
          });
          if (this.#activeProvider) this.#releaseLease(view.root);
        }
        if (!this.#pending) this.#bindPrefs(view);
        if (!this.#pending) this.#bindProvider(view);
        if (!this.#pending) this.#bindPalette(view);
        if (!this.#pending) this.#paint(view);
      } while (this.#pending);
    } catch (error) {
      this.#syncFailure ??= { error };
    } finally {
      this.#syncing = false;
    }
    const failure = this.#syncFailure;
    if (failure) {
      this.#syncFailure = undefined;
      throw failure.error;
    }
  }

  #releasePainter() {
    const painter = this.#painter;
    if (!painter) return;
    this.#painter = undefined;
    this.#retire(() => painter.paint.release());
  }

  /** Hands the frame to a host that paints by itself. */
  #delegate(view: MaterialView, source: MaterialHostProvider) {
    const { root, slot, style } = view;
    // Before the first style there is nothing to paint. An empty one later still ends the old paint.
    if ((!style && !this.#painter) || view.geometry.current()?.root !== root) return;
    if (this.#painter?.source !== source) {
      this.#releasePainter();
      this.#releaseLease(root);
      if (this.#pending) return;
      this.#painter = { source, paint: source.painter!(root) };
    }
    this.#painter.paint.commit({
      tokens: style?.tokens ?? [],
      slot,
      candidates: view.readCandidates().map(snapshotMaterialCandidate),
    });
    view.watch?.painted();
  }

  #paint(attachment: MaterialView): void {
    const host = this.#host?.source;
    if (host?.painter) return this.#delegate(attachment, host);
    const { root, slot } = attachment;
    const frame = attachment.geometry.current();
    if (!frame || frame.root !== root) {
      this.#lastSample = undefined;
      if (this.#activeProvider) this.#releaseLease(root);
      attachment.watch?.painted();
      return;
    }
    this.#suspendOwned(root);
    let candidates: readonly MaterialCandidate[] = [];
    let readFailed = false;
    try {
      candidates = attachment.readCandidates();
    } catch {
      readFailed = true;
    }
    const palette = this.#readPalette();
    const scheme = palette?.scheme;
    const view = root.ownerDocument.defaultView;
    const css =
      palette && attachment.style && root.isConnected && view ? view.getComputedStyle(root) : null;
    const hidden = !css || css.display === 'none' || css.visibility === 'hidden';
    const geometry = materialGeometry(
      root,
      css,
      frame.bounds,
      frame.measurable && !hidden,
      view?.devicePixelRatio ?? NaN
    );
    const prefSrc = this.#prefs?.source;
    const readPref = <K extends MaterialPrefKey>(k: K) => {
      try {
        const v = prefSrc?.get(k);
        return typeof v === 'string' && PREF_VALUES[k].includes(v) ? v : 'unknown';
      } catch {
        return 'unknown';
      }
    };
    const preferences = {
      reducedTransparency: readPref('preference.reducedTransparency'),
      reducedMotion: readPref('preference.reducedMotion'),
      contrast: readPref('preference.contrast'),
      forcedColors: readPref('preference.forcedColors'),
      ...(prefSrc?.transparencyUnreportable === true ? { transparencyUnreportable: true } : {}),
    } as MaterialPolicyInput['preferences'];
    const provider = this.#host?.source;
    let providerFacts: MaterialProviderFacts | null = null;
    try {
      providerFacts = provider?.facts ?? null;
    } catch {
      providerFacts = null;
    }
    let sourceFacts: MaterialSourceFacts | null = null;
    try {
      sourceFacts = provider?.sourceFacts?.(slot.source, root) ?? null;
    } catch {
      sourceFacts = null;
    }
    let result = resolveMaterialPolicy({
      slot,
      candidates: readFailed ? [] : candidates,
      finalStyle: ownedStyle(attachment, css, palette, candidates),
      geometry,
      preferences,
      source: sourceFacts,
      provider: providerFacts,
    });
    this.#resumeOwned(root);
    if (this.#pending) return;
    // The page may limit a permitted draw, never admit one refused at screen density.
    const level = glassLevel(root.ownerDocument);
    if (result.requestedIntent && result.fallback) {
      if (!scheme) result = opaqueFallback(result, 'scheme-missing');
      if (level === 'off') result = opaqueFallback(result, 'glass-level-off');
    }
    if (result.decision === 'eligible' && provider?.commit && result.fallback && scheme) {
      if (this.#activeProvider && this.#activeProvider !== provider) this.#releaseLease(root);
      if (this.#pending) return;
      const [bv, bp] = inlinePair(root, 'background-color');
      if (bv !== 'transparent' || bp !== '')
        root.style.setProperty('background-color', 'transparent');
      const [av, ap] = inlinePair(root, 'background-color');
      this.#reservedBg = [bv, bp, av, ap];
      const before = new Map(PAINT_PROPS.map((p) => [p, inlinePair(root, p)]));
      try {
        const candidate = snapshotMaterialCandidate(candidates[0]);
        this.#activeProvider = provider;
        provider.commit({
          root,
          generation: frame.generation,
          revision: frame.revision,
          slot,
          candidate,
          policy: result,
          scheme,
          fallback: result.fallback,
          geometry: level === 'light' && geometry.dpr > 1 ? { ...geometry, dpr: 1 } : geometry,
          preferences,
        });
        const nextOwned = new Map<string, SavedInline>();
        for (const p of PAINT_PROPS) {
          const [bVal, bPri] = before.get(p)!;
          const [aVal, aPri] = inlinePair(root, p);
          const prev = this.#providerInline.get(p);
          if (aVal !== bVal || aPri !== bPri)
            nextOwned.set(p, [prev ? prev[0] : bVal, prev ? prev[1] : bPri, aVal, aPri]);
          else if (prev && aVal === prev[2] && aPri === prev[3]) nextOwned.set(p, prev);
        }
        this.#providerInline = nextOwned;
      } catch {
        // #activeProvider is assigned right before provider.commit(), so #releaseLease()
        // below already releases every provider that received commit(). A failure while
        // snapshotting the candidate happens before commit(), and releasing an uncommitted
        // provider would clear host paint it never wrote.
        const rollback = new Map<string, [string, string]>(before);
        for (const [prop, [baselineValue, baselinePriority]] of this.#providerInline)
          rollback.set(prop, [baselineValue, baselinePriority]);
        for (const [prop, [beforeValue, beforePriority]] of rollback) {
          const [afterValue, afterPriority] = inlinePair(root, prop);
          if (afterValue !== beforeValue || afterPriority !== beforePriority)
            // Rollback keys originate from PAINT_PROPS.
            setInline(root, prop as (typeof PAINT_PROPS)[number], beforeValue, beforePriority);
        }
        this.#releaseLease(root);
        result = opaqueFallback(result, 'provider-commit-failed');
      }
    } else {
      this.#releaseLease(root);
    }
    if (this.#pending) return;
    // Changes made by the consumer's report callback belong to the next sample.
    attachment.watch?.painted();
    const sample: MaterialSample = Object.freeze({
      generation: frame.generation,
      revision: frame.revision,
      decision: result.decision,
      requestedIntent: opt(result.requestedIntent),
      selectedBackend: opt(result.selectedBackend),
      selectedProfile: opt(result.selectedProfile),
      effectiveMotion: opt(result.effectiveMotion),
      diagnostics: result.diagnostics,
    });
    if (!sameSample(this.#lastSample, sample)) {
      this.#lastSample = sample;
      attachment.report?.(sample);
    }
  }

  #teardown(view: MaterialView): void {
    view.signal.removeEventListener('abort', this.#onAbort);
    const prefs = this.#prefs;
    const host = this.#host;
    const palette = this.#palette;
    this.#view = this.#prefs = this.#host = this.#palette = this.#lastSample = undefined;
    runAllSteps([
      () => view.watch?.stop(),
      () => this.#releasePainter(),
      () => this.#releaseLease(view.root),
      () => prefs?.dispose?.(),
      () => host?.dispose?.(),
      () => palette?.dispose?.(),
      () => view.lifetime.abort(),
    ]);
  }
}
