export function createWebOverlayTargetHost(
  el: HTMLElement,
  getCurrentElement: () => HTMLElement | null
) {
  const root = () => {
    const current = getCurrentElement();
    return current === el && current.isConnected ? current : null;
  };
  // Keep the native HTMLElement interface check and its error realm across adoption.
  const view = el.ownerDocument.defaultView;
  const getter = (proto: object | null, key: string) =>
    proto ? Object.getOwnPropertyDescriptor(proto, key)?.get : undefined;
  const readHtmlTitle = getter(
    view?.HTMLElement.prototype ?? (typeof HTMLElement < 'u' ? HTMLElement.prototype : null),
    'title'
  );
  const readOwnerDocument = getter(
    view?.Node.prototype ?? (typeof Node < 'u' ? Node.prototype : null),
    'ownerDocument'
  );
  const NativeTypeError = view?.TypeError ?? TypeError;
  return {
    root,
    resolve(candidate: unknown): object | null {
      const current = root();
      if (!current || !readHtmlTitle || !readOwnerDocument) return null;
      try {
        readHtmlTitle.call(candidate);
      } catch (error) {
        if (error instanceof NativeTypeError) return null;
        throw error;
      }
      return readOwnerDocument.call(candidate) === readOwnerDocument.call(current)
        ? (candidate as HTMLElement)
        : null;
    },
  };
}
