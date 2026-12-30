// happy-dom 15 keeps only a WeakRef to the callback of an observed node, so a garbage collection
// silently ends the observation. A browser observes until `disconnect`, and so does this.
const held = new WeakMap<object, unknown>();
const { MutationObserver } = globalThis;

if (MutationObserver && 'happyDOM' in globalThis) {
  const { observe } = MutationObserver.prototype;
  MutationObserver.prototype.observe = function (target, options) {
    observe.call(this, target, options);
    const key = Object.getOwnPropertySymbols(target).find(
      ({ description }) => description === 'mutationListeners'
    );
    if (!key) throw new Error('happy-dom keeps its observers in another place now.');
    type Observed = Record<symbol, { callback: WeakRef<object> }[]>;
    for (const listener of (target as unknown as Observed)[key]!)
      held.set(listener, listener.callback.deref());
  };
}
