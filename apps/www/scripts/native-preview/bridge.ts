/** The part of a demo's setup context that a native engine can serve. A setup that needs more throws
 * here, both in the check at build time and in the page, and never runs with a missing effect. */

export interface Engine {
  setProps(ref: string, json: string): void;
  setText(ref: string, text: string): void;
}

export interface BridgeTarget {
  /** The text of each box with a ref, as the demo writes it. */
  readonly texts: Readonly<Record<string, string>>;
  readonly document: { readonly documentElement: { readonly lang: string } };
  readonly engine: Engine;
}

type Callback = (detail: unknown) => void;

const refuse = (path: string): never => {
  throw new Error(`setup() uses ${path}, which a native preview does not have.`);
};

/** An object that names every member it lacks. */
function only<T extends object>(path: string, members: T): T {
  return new Proxy(members, {
    get: (target, key) =>
      Object.hasOwn(target, key) || typeof key === 'symbol'
        ? Reflect.get(target, key)
        : refuse(`${path}.${key}`),
    set: (target, key, value) =>
      Object.hasOwn(target, key)
        ? Reflect.set(target, key, value)
        : refuse(`${path}.${String(key)}`),
  });
}

export function createBridge({ texts, document, engine }: BridgeTarget) {
  const callbacks = new Map<string, Map<string, Callback>>();
  const refs = new Proxy(
    {},
    {
      get(_, ref) {
        if (typeof ref === 'symbol') return undefined;
        const box = only(`refs.${ref}`, {
          ownerDocument: document,
          get textContent() {
            return current[ref] ?? '';
          },
          set textContent(text: string) {
            if (!Object.hasOwn(texts, ref)) refuse(`refs.${ref}.textContent`);
            current[ref] = String(text);
            engine.setText(ref, current[ref]!);
          },
        });
        return box;
      },
    }
  );
  const current = Object.assign(Object.create(null) as Record<string, string>, texts);
  const api = only('api', {
    setProps(ref: string, next: Record<string, unknown>) {
      const values = Object.create(null) as Record<string, unknown>;
      const own = callbacks.get(ref) ?? new Map<string, Callback>();
      for (const [name, value] of Object.entries(next)) {
        if (typeof value === 'function') own.set(name, value as Callback);
        else {
          own.delete(name);
          values[name] = value ?? null;
        }
      }
      callbacks.set(ref, own);
      if (Object.keys(values).length) engine.setProps(ref, JSON.stringify(values));
    },
  });
  return {
    context: { refs, api, host: only('host', { ownerDocument: document }) },
    /** Delivers a signal such as `click` to the callback that the setup gave as `onClick`. */
    signal(ref: string, name: string, detail: unknown) {
      if (name) callbacks.get(ref)?.get(`on${name[0]!.toUpperCase()}${name.slice(1)}`)?.(detail);
    },
  };
}
