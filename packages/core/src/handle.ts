const HANDLE_IDENTITY = Symbol('@proto.ui/core/handle-identity');

/**
 * Freezes a newly allocated Core handle and marks it as an identity value.
 *
 * The marker is a non-enumerable symbol key, so it adds no data field and no
 * string such as `__brand` can forge it. Authoring `equals` compares any object
 * with an own symbol key by reference, so a marked handle never compares by
 * structure.
 */
export function freezeHandle<Handle extends object>(handle: Handle): Readonly<Handle> {
  Object.defineProperty(handle, HANDLE_IDENTITY, { value: true });
  return Object.freeze(handle);
}
