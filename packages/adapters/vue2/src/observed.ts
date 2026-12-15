export type Vue2Observable = (value: object) => object;
type Vue2ObserverConstructor = new (...args: never[]) => object;
const observerConstructors = new WeakMap<Vue2Observable, Vue2ObserverConstructor>();

export function isVue2Observed(input: object, observable: Vue2Observable | undefined): boolean {
  const descriptor = Object.getOwnPropertyDescriptor(input, '__ob__');
  if (
    !descriptor ||
    descriptor.enumerable ||
    !Object.hasOwn(descriptor, 'value') ||
    typeof observable !== 'function'
  )
    return false;

  let Observer = observerConstructors.get(observable);
  if (!Observer) {
    // Consult this component's own runtime, never the input's constructor.
    const probe = observable({});
    const observed = Object.getOwnPropertyDescriptor(probe, '__ob__')?.value as object | undefined;
    const constructor = observed && Object.getPrototypeOf(observed)?.constructor;
    if (typeof constructor !== 'function') return false;
    Observer = constructor as Vue2ObserverConstructor;
    observerConstructors.set(observable, Observer);
  }
  const observer = descriptor.value as object | null;
  return (
    observer instanceof Observer &&
    Object.getOwnPropertyDescriptor(observer, 'value')?.value === input
  );
}

/** Vue 2 augments arrays in place. Only unwrap dense data arrays from this runtime. */
export function createVue2ArraySnapshot(observable: Vue2Observable | undefined) {
  const cache = new WeakMap<unknown[], unknown[]>();
  let arrayPrototype: object | undefined;
  return (value: unknown): unknown => {
    if (!Array.isArray(value) || !observable || !isVue2Observed(value, observable)) return value;
    arrayPrototype ??= Object.getPrototypeOf(observable([]));
    // The only non-index keys allowed are length and the verified __ob__ marker.
    if (
      Object.getPrototypeOf(value) !== arrayPrototype ||
      Reflect.ownKeys(value).length !== value.length + 2
    )
      return value;

    const items: unknown[] = [];
    for (let i = 0; i < value.length; i++) {
      const desc = Object.getOwnPropertyDescriptor(value, i);
      if (!desc?.enumerable || !Object.hasOwn(desc, 'value')) return value;
      items.push(desc.value);
    }
    // Raw props are compared by identity. Preserve the snapshot until an item changes.
    const previous = cache.get(value);
    if (previous?.length === items.length && items.every((item, i) => Object.is(item, previous[i])))
      return previous;
    cache.set(value, items);
    return items;
  };
}
