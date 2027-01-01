import type { PresencePhase } from './index';

/** A plain length: CSS px, root text sizes and a share of the box it refers to. */
type Length = Readonly<{ px: number; rootText: number; ownBox?: number; containingBlock?: number }>;
type Translation = readonly [Length, Length];
type Endpoint = Readonly<{
  opacity?: number;
  top?: Length;
  translate?: Translation | Readonly<{ cases: Readonly<Record<string, Translation>> }>;
}>;
type Easing = readonly [number, number, number, number];
type Channel = keyof Endpoint;

/** The names of the translations that hold, where an end has more than one. */
export type PresencePathCases = Readonly<{ closedCase?: string; enteredCase?: string }>;

export type PresencePathDeclaration = Readonly<{
  closed: Endpoint;
  entered: Endpoint;
  easing?: Easing;
  channelEasing?: Readonly<Partial<Record<Channel, Easing>>>;
}>;

type Move = {
  readonly animation: Animation;
  readonly from: readonly number[];
  readonly to: readonly number[];
  /** Where this way began before it was turned back, so that a second turn is as short. */
  readonly start: readonly number[];
  readonly factor: number;
};

const lengthNumbers = (length: Length) => [
  length.px,
  length.rootText,
  length.ownBox ?? length.containingBlock ?? 0,
];
const numbers: Record<Channel, (end: Endpoint, name: string | undefined) => number[] | undefined> =
  {
    opacity: (end) => [end.opacity!],
    top: (end) => lengthNumbers(end.top!),
    translate: ({ translate }, name) => {
      if (!('cases' in translate!)) return translate!.flatMap(lengthNumbers);
      if (name === undefined || !Object.hasOwn(translate.cases, name)) return;
      return translate.cases[name]!.flatMap(lengthNumbers);
    },
  };
const css = (value: readonly number[]): string =>
  value.length === 1
    ? String(value[0])
    : value.length === 3
      ? `calc(${value[0]}px + ${value[1]}rem + ${value[2]! * 100}%)`
      : `${css(value.slice(0, 3))} ${css(value.slice(3))}`;
const same = (a: readonly number[], b: readonly number[]) => a.every((v, i) => v === b[i]);

/** A path that the browser never finishes, for example in a hidden page, still ends. */
const LATE_MS = 1000;

/**
 * Leads one view along its path with the animations of the browser.
 *
 * A change of mind goes back from where the view is, in the time that it needed to get there. The
 * style of the part takes over once the view has entered. A phase keeps the cases that it began
 * with, and one without a translation for its case ends at once.
 */
export class PresencePath {
  readonly #root: HTMLElement;
  readonly #path: PresencePathDeclaration;
  readonly #moves = new Map<Channel, Move>();
  #duration = 0;

  constructor(root: HTMLElement, path: PresencePathDeclaration) {
    this.#root = root;
    this.#path = path;
  }

  #stop() {
    for (const { animation } of this.#moves.values()) animation.cancel();
    this.#moves.clear();
  }

  enter(phase: PresencePhase, duration: number, cases: PresencePathCases = {}) {
    if (phase === 'present') this.#stop();
    if (
      (phase !== 'mounting' && phase !== 'unmounting') ||
      typeof this.#root.animate !== 'function'
    )
      return;
    const { closed, entered, easing = [0.2, 0, 0, 1], channelEasing } = this.#path;
    const channels = Object.keys(closed) as Channel[];
    const values = (end: Endpoint, name: string | undefined) =>
      channels.map((channel) => numbers[channel](end, name));
    const ends = [values(closed, cases.closedCase), values(entered, cases.enteredCase)];
    if (ends.flat().includes(undefined)) return this.#stop();
    const [source, target] = (phase === 'mounting' ? ends : ends.reverse()) as number[][][];
    const moves = this.#root.ownerDocument.defaultView?.matchMedia?.(
      '(prefers-reduced-motion: no-preference)'
    ).matches;
    this.#duration = moves ? duration : 0;
    for (const [index, channel] of channels.entries()) {
      const to = target![index]!;
      const last = this.#moves.get(channel);
      let from: readonly number[] = source![index]!;
      let start = from;
      let factor = 1;
      if (last) {
        const done = last.animation.effect?.getComputedTiming().progress ?? 1;
        from = last.from.map((value, i) => value + (last.to[i]! - value) * done);
        start = from;
        if (done < 1 && same(last.start, to)) {
          factor = Math.min(1, Math.abs(done * last.factor + 1 - last.factor));
          start = last.to;
        }
      }
      const animation = this.#root.animate(
        { [channel]: [css(from), css(to)] },
        {
          duration: this.#duration * factor,
          easing: `cubic-bezier(${channelEasing?.[channel] ?? easing})`,
          fill: 'both',
          composite: channel === 'translate' ? 'add' : 'replace',
        }
      );
      last?.animation.cancel();
      this.#moves.set(channel, { animation, from, to, start, factor });
    }
  }

  /** Calls `done` once the view is where it goes. The result takes the request back. */
  settled(done: () => void): () => void {
    let waits = true;
    const end = () => {
      if (!waits) return;
      waits = false;
      clearTimeout(late);
      done();
    };
    const late = setTimeout(end, Math.max(LATE_MS, this.#duration * 2));
    // A cancelled animation rejects: another phase has begun, which asks for itself.
    Promise.all([...this.#moves.values()].map(({ animation }) => animation.finished)).then(
      end,
      () => {}
    );
    return () => {
      waits = false;
      clearTimeout(late);
    };
  }
}
