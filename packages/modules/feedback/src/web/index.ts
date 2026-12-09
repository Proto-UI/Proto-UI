import {
  snapshotMaterialCandidate,
  snapshotMaterialSlot,
  type MaterialCandidate,
  type MaterialIntent,
  type MaterialSlot,
  type MaterialSourceRequest,
} from '@proto.ui/core';
import { oklabToLinearSrgb } from '../motion/color';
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
  readonly fallback: Readonly<{ fill: Rgba; foreground: Rgba }>;
  readonly geometry: MaterialPolicyInput['geometry'];
  readonly preferences: MaterialPolicyInput['preferences'];
}

export interface MaterialHostProvider {
  readonly facts: MaterialProviderFacts;
  sourceFacts?(slot: MaterialSourceRequest, root: HTMLElement): MaterialSourceFacts;
  paintReservation?(root: HTMLElement): 'ready' | 'unavailable';
  commit(frame: MaterialRealizationFrame): void;
  release(root: HTMLElement): void;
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

export interface MaterialPreferenceSource {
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
  return Number.isFinite(n) ? clamp01(n) : null;
}

function linearToSrgb(ch: number): number | null {
  if (!Number.isFinite(ch) || ch < -0.0005 || ch > 1.0005) return null;
  const c = clamp01(ch);
  return c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

export function parseOpaqueCssColor(raw: string): Rgba | null {
  const text = raw.trim().toLowerCase();
  if (!text || text === 'transparent' || text === 'none') return null;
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
    if (
      (ch.length !== 3 && !(ch.length === 4 && ap === undefined)) ||
      alpha === null ||
      alpha < 0.999
    )
      return null;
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
    if (alpha === null || alpha < 0.999 || parts.length !== 3) return null;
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
    if (alpha === null || alpha < 0.999 || parts.length !== 3) return null;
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

function isAxisAlignedTransform(transform: string): boolean {
  const v = transform.trim();
  if (!v || v === 'none') return true;
  const m2 = /^matrix\(([^)]+)\)$/.exec(v);
  if (m2) {
    const n = m2[1]!.split(',').map((s) => Number(s.trim()));
    return (
      n.length === 6 &&
      n.every(Number.isFinite) &&
      Math.abs(n[1]!) < 1e-6 &&
      Math.abs(n[2]!) < 1e-6 &&
      n[0]! !== 0 &&
      n[3]! !== 0
    );
  }
  const m3 = /^matrix3d\(([^)]+)\)$/.exec(v);
  if (m3) {
    const n = m3[1]!.split(',').map((s) => Number(s.trim()));
    return (
      n.length === 16 &&
      n.every(Number.isFinite) &&
      [1, 2, 3, 4, 6, 7, 8, 9, 11].every((i) => Math.abs(n[i]!) < 1e-6) &&
      [0, 5, 10, 15].every((i) => n[i]! !== 0)
    );
  }
  return false;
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

export class MaterialSurface {
  readonly #defaultPref?: (doc?: Document) => MaterialPreferenceSource | undefined;
  #root?: HTMLElement;
  #signal?: AbortSignal;
  #geometry?: MaterialGeometryHost;
  #slot?: MaterialSlot;
  #readCandidates?: () => readonly MaterialCandidate[];
  #report?: (sample: MaterialSample) => void;
  #prefSource?: MaterialPreferenceSource;
  #provider?: MaterialHostProvider;
  #activeProvider?: MaterialHostProvider;
  #prefUnsub?: () => void;
  #providerUnsub?: () => void;
  #frame?: MaterialLayoutFrame;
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
    this.#teardown();
    if (signal.aborted) return;
    this.#geometry = geometry;
    this.#root = root;
    this.#signal = signal;
    try {
      this.#slot = snapshotMaterialSlot(slot);
    } catch {
      this.#slot = slot;
    }
    this.#readCandidates = readCandidates;
    this.#report = report;
    this.#prefSource = preferenceSource;
    this.#provider = provider;
    signal.addEventListener('abort', this.#onAbort, { once: true });
    this.#bindPrefs();
    this.#bindProvider();
    geometry.listen(signal, (frame) => {
      this.#frame = frame;
      this.#sync();
    });
    const cur = geometry.current();
    if (cur) {
      this.#frame = cur;
      this.#sync();
    }
  }

  update(preferenceSource?: MaterialPreferenceSource, provider?: MaterialHostProvider): void {
    const pCh = !Object.is(preferenceSource, this.#prefSource);
    const prCh = !Object.is(provider, this.#provider);
    if (!pCh && !prCh) return;
    if (pCh) {
      this.#prefSource = preferenceSource;
      this.#bindPrefs();
    }
    if (prCh) {
      this.#provider = provider;
      this.#bindProvider();
    }
    this.#sync();
  }

  readonly #onAbort = () => this.#teardown();
  #activePrefs() {
    return this.#prefSource ?? this.#defaultPref?.(this.#root?.ownerDocument);
  }
  #bindPrefs() {
    this.#prefUnsub?.();
    this.#prefUnsub = undefined;
    if (!this.#root || !this.#signal || this.#signal.aborted) return;
    this.#prefUnsub = this.#activePrefs()?.subscribe(PREF_KEYS, () => this.#sync(), this.#signal);
  }
  #bindProvider() {
    this.#providerUnsub?.();
    this.#providerUnsub = undefined;
    if (!this.#signal || this.#signal.aborted || typeof this.#provider?.subscribe !== 'function')
      return;
    try {
      this.#providerUnsub = this.#provider.subscribe(() => this.#sync(), this.#signal);
    } catch {
      this.#providerUnsub = undefined;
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
    const suspended = new Map<string, [string, string]>();
    if (this.#reservedBg) this.#restoreBg(root);
    for (const [prop, [bv, bp, av, ap]] of this.#providerInline) {
      const [cv, cp] = inlinePair(root, prop);
      if (cv === av && cp === ap) {
        suspended.set(prop, [cv, cp]);
        setInline(root, prop, bv, bp);
      }
    }
    return suspended;
  }

  #releaseLease(root: HTMLElement) {
    this.#restoreBg(root);
    const savedInline = [...this.#providerInline];
    this.#providerInline.clear();
    const old = this.#activeProvider;
    this.#activeProvider = undefined;
    if (old) {
      try {
        old.release(root);
      } catch {}
    }
    if (!this.#activeProvider) {
      for (const [prop, [bv, bp, av, ap]] of savedInline) {
        const [cv, cp] = inlinePair(root, prop);
        if (cv === av && cp === ap) setInline(root, prop, bv, bp);
      }
    }
  }

  #sync(): void {
    if (
      !this.#root ||
      !this.#signal ||
      this.#signal.aborted ||
      !this.#geometry ||
      !this.#slot ||
      !this.#readCandidates
    )
      return;
    const frame = this.#geometry.current() ?? this.#frame;
    if (!frame) return;
    const root = this.#root;
    const suspended = this.#suspendOwned(root);
    let candidates: readonly MaterialCandidate[] = [];
    let readFailed = false;
    try {
      candidates = this.#readCandidates();
    } catch {
      readFailed = true;
    }
    const view = root.ownerDocument.defaultView;
    const css = root.isConnected && view ? view.getComputedStyle(root) : null;
    const hidden = !css || css.display === 'none' || css.visibility === 'hidden';
    const competingPaint: Array<'background-image' | 'backdrop'> = [];
    if (css) {
      const bgImg = css.backgroundImage?.trim().toLowerCase() ?? 'none';
      if (bgImg && bgImg !== 'none') competingPaint.push('background-image');
      const bd = (css.backdropFilter || css.getPropertyValue('-webkit-backdrop-filter') || 'none')
        .trim()
        .toLowerCase();
      if (bd && bd !== 'none') competingPaint.push('backdrop');
    }
    const rawRadius = css ? parseFloat(css.borderTopLeftRadius || '0') : Number.NaN;
    const rawDpr = view?.devicePixelRatio ?? 1;
    const geometry = {
      width: frame.measurable && !hidden ? frame.bounds.width : 0,
      height: frame.measurable && !hidden ? frame.bounds.height : 0,
      radius: Number.isFinite(rawRadius) && rawRadius >= 0 ? rawRadius : -1,
      dpr: Number.isFinite(rawDpr) && rawDpr > 0 ? rawDpr : 1,
      axisAligned: css ? isAxisAlignedTransform(css.transform || 'none') : false,
    } as const;
    const prefSrc = this.#activePrefs();
    const readPref = <K extends MaterialPrefKey>(k: K) => {
      const v = prefSrc?.get(k);
      return typeof v === 'string' && PREF_VALUES[k].includes(v) ? v : 'unknown';
    };
    const preferences = {
      reducedTransparency: readPref('preference.reducedTransparency'),
      reducedMotion: readPref('preference.reducedMotion'),
      contrast: readPref('preference.contrast'),
      forcedColors: readPref('preference.forcedColors'),
    } as MaterialPolicyInput['preferences'];
    const provider = this.#provider;
    let providerFacts: MaterialProviderFacts | null = null;
    try {
      providerFacts = provider ? provider.facts : null;
    } catch {
      providerFacts = null;
    }
    let sourceFacts: MaterialSourceFacts | null = null;
    if (provider) {
      if (typeof provider.sourceFacts === 'function') {
        try {
          sourceFacts = provider.sourceFacts(this.#slot.source, root);
        } catch {
          sourceFacts = null;
        }
      } else if (
        providerFacts?.sourceKind &&
        providerFacts.sourceKind === this.#slot.source.kind &&
        this.#slot.source.kind !== 'owned-scene'
      ) {
        sourceFacts = {
          kind: providerFacts.sourceKind,
          current: root.isConnected,
          sameScope: true,
          excludesOwnOutput: true,
        };
      }
    }
    let paintReservation: 'ready' | 'unavailable' | undefined;
    if (this.#slot.paintReservation === 'required') {
      try {
        paintReservation =
          typeof provider?.paintReservation === 'function'
            ? provider.paintReservation(root)
            : 'unavailable';
      } catch {
        paintReservation = 'unavailable';
      }
    }
    let result = resolveMaterialPolicy({
      slot: this.#slot,
      candidates: readFailed ? [] : candidates,
      finalStyle: {
        provenance: root.isConnected && css ? 'post-patch-complete' : 'unknown',
        fill: css ? parseOpaqueCssColor(css.backgroundColor) : null,
        foreground: css ? parseOpaqueCssColor(css.color) : null,
        competingPaint,
      },
      geometry,
      preferences,
      source: sourceFacts,
      provider: providerFacts,
      ...(paintReservation ? { paintReservation } : {}),
    });
    const reapply = () => {
      for (const [p, [v, pri]] of suspended) setInline(root, p, v, pri);
    };
    if (result.decision === 'eligible' && provider && result.fallback) {
      reapply();
      if (this.#activeProvider && this.#activeProvider !== provider) this.#releaseLease(root);
      const [cv, cp] = inlinePair(root, 'background-color');
      const reuse = this.#reservedBg && cv === this.#reservedBg[2] && cp === this.#reservedBg[3];
      const bv = reuse ? this.#reservedBg![0] : cv;
      const bp = reuse ? this.#reservedBg![1] : cp;
      if (cv !== 'transparent' || cp !== '')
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
          slot: this.#slot,
          candidate,
          policy: result,
          fallback: result.fallback,
          geometry,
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
        result = Object.freeze({
          ...result,
          decision: 'opaque-fallback' as const,
          selectedBackend: null,
          selectedProfile: null,
          effectiveMotion: null,
          diagnostics: Object.freeze([...result.diagnostics, 'provider-commit-failed']),
        });
      }
    } else {
      reapply();
      this.#releaseLease(root);
    }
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
      this.#report?.(sample);
    }
  }

  #teardown(): void {
    this.#signal?.removeEventListener('abort', this.#onAbort);
    this.#prefUnsub?.();
    this.#providerUnsub?.();
    if (this.#root) this.#releaseLease(this.#root);
    this.#prefUnsub =
      this.#providerUnsub =
      this.#root =
      this.#signal =
      this.#geometry =
      this.#slot =
      this.#readCandidates =
      this.#report =
      this.#frame =
      this.#lastSample =
        undefined;
  }
}
