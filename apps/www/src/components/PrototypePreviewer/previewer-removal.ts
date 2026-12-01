type Registration = { order: number; check(): void };

const bodyObservers = new WeakMap<
  HTMLElement,
  {
    observer: MutationObserver;
    registrations: Map<HTMLElement, Set<Registration>>;
    outsideBody: Set<HTMLElement>;
    nextOrder: number;
  }
>();

export function observePreviewerRemoval(
  body: HTMLElement,
  root: HTMLElement,
  check: () => void
): () => void {
  let state = bodyObservers.get(body);
  if (!state) {
    const registrations = new Map<HTMLElement, Set<Registration>>();
    const outsideBody = new Set<HTMLElement>();
    const observer = new MutationObserver((records) => {
      if (!records.some((record) => record.removedNodes.length > 0)) return;
      const affected = new Set(outsideBody);
      for (const record of records) {
        for (const node of record.removedNodes) {
          if (node.nodeType !== 1) continue;
          if (registrations.has(node as HTMLElement)) affected.add(node as HTMLElement);
          if (!node.hasChildNodes()) continue;
          const descendants = body.ownerDocument.createTreeWalker(node, NodeFilter.SHOW_ELEMENT);
          for (let child = descendants.nextNode(); child; child = descendants.nextNode())
            if (registrations.has(child as HTMLElement)) affected.add(child as HTMLElement);
        }
      }
      if (!affected.size) return;
      const checks = [...affected]
        .flatMap((root) =>
          [...(registrations.get(root) ?? [])].map((registration) => ({ root, registration }))
        )
        .sort((a, b) => a.registration.order - b.registration.order);
      for (const { root, registration } of checks) {
        if (!registrations.get(root)?.has(registration)) continue;
        try {
          registration.check();
        } catch (error) {
          // Keep one failing owner's cleanup from interrupting the other owners.
          queueMicrotask(() => {
            throw error;
          });
        }
      }
      // A connected projected preview can leave light DOM. A later removal
      // of its shadow host will not expose the preview to the body walker.
      for (const root of affected) {
        if (registrations.has(root) && !body.contains(root)) outsideBody.add(root);
        else outsideBody.delete(root);
      }
    });
    observer.observe(body, { childList: true, subtree: true });
    state = { observer, registrations, outsideBody, nextOrder: 0 };
    bodyObservers.set(body, state);
  }
  const { observer, registrations, outsideBody } = state;
  let entries = registrations.get(root);
  if (!entries) {
    entries = new Set();
    registrations.set(root, entries);
    if (!body.contains(root)) outsideBody.add(root);
  }
  const registration = { order: state.nextOrder++, check };
  entries.add(registration);
  return () => {
    if (!entries.delete(registration) || entries.size) return;
    registrations.delete(root);
    outsideBody.delete(root);
    if (registrations.size) return;
    observer.disconnect();
    bodyObservers.delete(body);
  };
}
