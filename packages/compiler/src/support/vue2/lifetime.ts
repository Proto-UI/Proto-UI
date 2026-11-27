export const OMITTED_PROP = /* @__PURE__ */ Symbol('Proto UI omitted prop');

export class DisposedInstanceError extends Error {
  readonly code = 'disposed';

  constructor() {
    super('This Vue 2 component handle has been released.');
    this.name = 'DisposedInstanceError';
  }
}

export interface InputLease<Inputs> {
  active(): boolean;
  read(): Inputs;
}

export class PublishedInputs<Inputs> implements InputLease<Inputs> {
  #snapshot: { inputs: Inputs } | undefined;

  active(): boolean {
    return this.#snapshot !== undefined;
  }

  read(): Inputs {
    if (!this.#snapshot) throw new DisposedInstanceError();
    return this.#snapshot.inputs;
  }

  publish(inputs: Inputs): void {
    if (this.#snapshot) this.#snapshot.inputs = inputs;
    else this.#snapshot = { inputs };
  }

  release(): void {
    this.#snapshot = undefined;
  }
}

export type InputPresence<T> =
  | { readonly kind: 'omitted' }
  | { readonly kind: 'present'; readonly value: T };

export const omittedInput: InputPresence<never> = Object.freeze({ kind: 'omitted' });

export function presentInput<T>(value: T): InputPresence<T> {
  return Object.freeze({ kind: 'present', value });
}
