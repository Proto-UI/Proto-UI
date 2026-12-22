type HandleIdentityAuthority = Readonly<{
  version: 1;
  create<Fields extends object>(fields: Fields): Readonly<Fields>;
  is(value: object): boolean;
}>;

const handleKey = () => Symbol.for('@proto.ui/core/handle-identity/v1');
let resolved: HandleIdentityAuthority | undefined;

// Pure data comparisons before the first allocation must not install a registry.
export function isCoreHandle(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  if (!resolved && !Object.hasOwn(globalThis, handleKey())) return false;
  return (resolved ??= resolveHandleAuthority()).is(value);
}

/**
 * Compatible independently bundled Core copies share one handle registry, so a
 * handle from one copy keeps identity in another copy's `equals`. Registration
 * adds no property: `Object.keys`, `Reflect.ownKeys`, JSON and descriptor
 * validators see only the handle's declared data fields. The authority only
 * registers objects it allocates and never admits an arbitrary caller object.
 * This interoperability ABI is not a security boundary.
 */
function resolveHandleAuthority(): HandleIdentityAuthority {
  const key = handleKey();
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
  if (descriptor) {
    const service = descriptor.value as HandleIdentityAuthority | undefined;
    if (
      descriptor.get ||
      descriptor.set ||
      descriptor.configurable ||
      descriptor.writable ||
      !service ||
      !Object.isFrozen(service) ||
      service.version !== 1 ||
      typeof service.create !== 'function' ||
      typeof service.is !== 'function'
    )
      throw new TypeError('[Core] incompatible same-realm handle identity ABI; expected v1');
    return service;
  }
  const handles = new WeakSet<object>();
  const service: HandleIdentityAuthority = Object.freeze({
    version: 1 as const,
    create<Fields extends object>(fields: Fields): Readonly<Fields> {
      const handle = Object.freeze({ ...fields });
      handles.add(handle);
      return handle;
    },
    is(value: object) {
      return handles.has(value);
    },
  });
  Object.defineProperty(globalThis, key, { value: service });
  return service;
}

/**
 * Allocates a frozen Core handle with exactly the given data fields. Authoring
 * `equals` compares it by identity; a structurally identical plain record that
 * was not created here, such as `{ __brand: 'ContextKey', debugName }`, stays
 * ordinary data and compares by structure.
 */
export function createHandle<Fields extends object>(fields: Fields): Readonly<Fields> {
  return (resolved ??= resolveHandleAuthority()).create(fields);
}
