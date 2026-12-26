import type { AuthoringHost } from '../authoring.ts';
import type { Prototype } from '../prototype.ts';

type Install = (
  def: Parameters<Prototype['setup']>[0],
  bind: (child: Prototype) => Prototype,
  host: AuthoringHost
) => ReturnType<Prototype['setup']>;

// Only original declarations register. A bound wrapper, like a legacy prototype,
// is a complete setup in its own right, even when encountered as a child.
const installers = new WeakMap<Prototype, Install>();

export function registerAuthoringPrototype(proto: Prototype, install: Install) {
  installers.set(proto, install);
}

/** Bind host capabilities outside the shared authored module, including its children. */
export function bindAuthoring(proto: Prototype, host: AuthoringHost): Prototype {
  if (!installers.has(proto)) throw new TypeError('[Authoring] expected an authored prototype');
  const bound = new WeakMap<Prototype, Prototype>();
  function bind(source: Prototype): Prototype {
    const install = installers.get(source);
    if (!install) return source;
    const saved = bound.get(source);
    if (saved) return saved;
    const result: Prototype = { ...source, setup: (def) => install(def, bind, host) };
    bound.set(source, result);
    return result;
  }
  return bind(proto);
}

/** Adapters accept mixed generations and must preserve an explicit host. */
export function bindUnboundAuthoring<T extends Prototype<any, any>>(
  proto: T,
  host: AuthoringHost
): T {
  return installers.has(proto) ? (bindAuthoring(proto, host) as T) : proto;
}
