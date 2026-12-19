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

/** Declarative root pointer hit-participation controller for compiled web targets. */
export class HitParticipationTarget {
  #root: StyleableElement | null = null;
  #mode: HitParticipationMode = 'participating';
  #savedPointerEvents: string | null = null;
  #savedAttr: string | null = null;
  #applied = false;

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

  sync(mode: string): void {
    const next = assertHitParticipationMode(mode);
    if (this.#mode === next && (this.#applied || next === 'participating')) return;
    this.#mode = next;
    this.#apply();
  }

  #apply(): void {
    const root = this.#root;
    if (!root) return;
    if (this.#mode === 'participating') {
      this.#restore();
      return;
    }
    if (!this.#applied) {
      this.#savedPointerEvents = root.style.pointerEvents;
      this.#savedAttr = root.getAttribute('data-pui-hit-participation');
      this.#applied = true;
    }
    root.style.pointerEvents = 'none';
    root.setAttribute('data-pui-hit-participation', this.#mode);
  }

  #restore(): void {
    const root = this.#root;
    if (!root || !this.#applied) return;
    root.style.pointerEvents = this.#savedPointerEvents ?? '';
    if (this.#savedAttr === null) root.removeAttribute('data-pui-hit-participation');
    else root.setAttribute('data-pui-hit-participation', this.#savedAttr);
    this.#savedPointerEvents = null;
    this.#savedAttr = null;
    this.#applied = false;
  }
}
