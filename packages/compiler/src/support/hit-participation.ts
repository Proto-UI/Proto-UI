import {
  AUTHORING_HIT_PARTICIPATION_MODES,
  type AuthoringHitParticipationMode,
} from '@proto.ui/core/internal';

export type HitParticipationMode = AuthoringHitParticipationMode;

type StyleableElement = Element & { style: CSSStyleDeclaration };

function isStyleableElement(node: Element | null | undefined): node is StyleableElement {
  return Boolean(node && 'style' in node && (node as Partial<StyleableElement>).style);
}

function assertHitParticipationMode(value: string): HitParticipationMode {
  if ((AUTHORING_HIT_PARTICIPATION_MODES as readonly string[]).includes(value)) {
    return value as HitParticipationMode;
  }
  throw new RangeError(
    `Invalid hitParticipation mode ${JSON.stringify(value)}; expected one of ${AUTHORING_HIT_PARTICIPATION_MODES.join(', ')}.`
  );
}

type HitAttributes = {
  readonly role?: string;
  readonly metaJson?: string;
  readonly insetJson?: string;
  readonly debugLabel?: string;
};

const HIT_ATTRIBUTES = {
  mode: 'data-pui-hit-participation',
  role: 'data-pui-hit-role',
  meta: 'data-pui-hit-meta',
  inset: 'data-pui-static-hit',
  debug: 'data-pui-hit-debug-label',
} as const;

/** Declarative root pointer hit-participation controller for compiled web targets. */
export class HitParticipationTarget {
  #root: StyleableElement | null = null;
  #mode: HitParticipationMode = 'participating';
  #role: string | undefined;
  #metaJson: string | undefined;
  #insetJson: string | undefined;
  #debugLabel: string | undefined;
  #savedPointerEvents: string | null = null;
  #savedAttrs = new Map<string, string | null>();
  #applied = false;

  constructor(role?: string, metaJson?: string, insetJson?: string, debugLabel?: string) {
    this.#role = role;
    this.#metaJson = metaJson;
    this.#insetJson = insetJson;
    this.#debugLabel = debugLabel;
  }

  attach(root: Element, signal: AbortSignal): void {
    this.#restore();
    if (!isStyleableElement(root)) {
      this.#root = null;
      return;
    }
    this.#root = root;
    this.#apply();
    signal.addEventListener(
      'abort',
      () => {
        if (this.#root === root) {
          this.#restore();
          this.#root = null;
        }
      },
      { once: true }
    );
  }

  sync(mode: string, role?: string): void {
    const next = assertHitParticipationMode(mode);
    if (role !== undefined) this.#role = role;
    if (this.#mode === next && (this.#applied || this.#idle())) return;
    this.#mode = next;
    this.#apply();
  }

  #idle(): boolean {
    return (
      this.#mode === 'participating' &&
      this.#role === undefined &&
      this.#metaJson === undefined &&
      this.#insetJson === undefined &&
      this.#debugLabel === undefined
    );
  }

  #apply(): void {
    const root = this.#root;
    if (!root) return;
    const attrs: Record<string, string | undefined> = {
      [HIT_ATTRIBUTES.mode]: this.#mode === 'participating' ? undefined : this.#mode,
      [HIT_ATTRIBUTES.role]: this.#role,
      [HIT_ATTRIBUTES.meta]: this.#metaJson,
      [HIT_ATTRIBUTES.inset]: this.#insetJson,
      [HIT_ATTRIBUTES.debug]: this.#debugLabel,
    };
    if (!this.#applied) {
      this.#savedPointerEvents = root.style.pointerEvents;
      for (const name of Object.values(HIT_ATTRIBUTES))
        this.#savedAttrs.set(name, root.getAttribute(name));
      this.#applied = true;
    }
    if (this.#mode === 'participating') root.style.pointerEvents = this.#savedPointerEvents ?? '';
    else root.style.pointerEvents = 'none';
    for (const [name, value] of Object.entries(attrs)) {
      if (value === undefined) root.removeAttribute(name);
      else root.setAttribute(name, value);
    }
    if (this.#idle()) this.#restore();
  }

  #restore(): void {
    const root = this.#root;
    if (!root || !this.#applied) return;
    root.style.pointerEvents = this.#savedPointerEvents ?? '';
    for (const [name, value] of this.#savedAttrs) {
      if (value === null) root.removeAttribute(name);
      else root.setAttribute(name, value);
    }
    this.#savedAttrs.clear();
    this.#savedPointerEvents = null;
    this.#applied = false;
  }
}
