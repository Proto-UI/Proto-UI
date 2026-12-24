import { runAllSteps } from '../host/synchronous-steps';
type HostWatcher = {
  notify: () => void;
  ownStyle: () => string | null;
  ownTokens?: () => string | null;
};
const ANIMATION = ['transitionrun', 'animationstart', 'transitionend', 'animationend'];
/** Properties that an animation can change without moving or resizing anything. */
const STILL =
  /^(offset|computedOffset|easing|composite|opacity|color|fill|stroke|filter|backdropFilter|visibility|cursor|(background|outline|textDecoration|boxShadow|textShadow|caret|accent).*|border.*Color)$/;
/** What the animation can move: nothing, the boxes inside its target, or the layout around it. */
const reaches = new WeakMap<Animation, 'nothing' | 'inside' | 'layout'>();
function reach(animation: Animation) {
  let known = reaches.get(animation);
  if (!known) {
    const names = ((animation.effect as KeyframeEffect | null)?.getKeyframes?.() ?? [])
      .flatMap((frame) => Object.keys(frame))
      .filter((name) => !STILL.test(name));
    known = !names.length
      ? 'nothing'
      : names.every((name) => /^(transform|translate|scale|rotate)$/.test(name))
        ? 'inside'
        : 'layout';
    reaches.set(animation, known);
  }
  return known;
}
function holds(outer: Element, inner: Element) {
  for (let node: Element | null = inner; node; ) {
    if (node === outer) return true;
    const root = node.getRootNode();
    node =
      node.assignedSlot ??
      node.parentElement ??
      ('host' in root ? (root as ShadowRoot).host : null);
  }
  return false;
}
/** Event-driven, one scheduled frame per document and one shared observer per
 * participating document/shadow tree. A static material
 * does not retain a perpetual per-surface RAF: frames follow each other only
 * while an animation moves a part. */
const observers = new WeakMap<
  Document,
  {
    listeners: Set<() => void>;
    hostWatchers: Map<HTMLElement, Set<HostWatcher>>;
    resize: ResizeObserver | null;
    readonly revision: number;
    watchRoot(root: ShadowRoot): () => void;
    stop(): void;
  }
>();
export function observeMaterialGeometry(
  host: HTMLElement,
  changed: (externalRevision: number) => void,
  ownStyle: () => string | null,
  ownTokenSnapshot?: () => string | null
) {
  const doc = host.ownerDocument,
    win = doc.defaultView!;
  let shared = observers.get(doc);
  if (!shared) {
    const listeners = new Set<() => void>(),
      hostWatchers = new Map<HTMLElement, Set<HostWatcher>>();
    let frame: number | null = null;
    let revision = 0;
    const schedule = () => {
      if (!listeners.size || frame !== null) return;
      frame = win.requestAnimationFrame(() => {
        frame = null;
        runAllSteps(
          [...listeners].map((fn) => () => {
            if (listeners.has(fn)) fn();
          })
        );
        // Follows a running animation frame by frame, and stops with it.
        if (moving()) schedule();
      });
    };
    const moving = () =>
      [doc, ...roots.keys()].some((root) =>
        root.getAnimations?.().some((animation) => {
          const target = (animation.effect as KeyframeEffect | null)?.target;
          if (animation.playState !== 'running' || !target) return false;
          const what = reach(animation);
          return (
            what === 'layout' ||
            (what === 'inside' && [...hostWatchers.keys()].some((host) => holds(target, host)))
          );
        })
      );
    const matchesOwnAttribute = (
      record: MutationRecord,
      attribute: 'data-pui-style' | 'style',
      pick: (watcher: HostWatcher) => (() => string | null) | undefined
    ) => {
      if (record.type !== 'attributes' || record.attributeName !== attribute) return false;
      const set = hostWatchers.get(record.target as HTMLElement);
      if (!set?.size) return false;
      const current = (record.target as HTMLElement).getAttribute(attribute);
      for (const watcher of set) {
        const read = pick(watcher);
        if (read && read() === current) return true;
      }
      return false;
    };
    const onMutation = (records: MutationRecord[]) => {
      let failed = false;
      let failure: unknown;
      // Adoption invalidates a document resource lease at mutation delivery.
      // The old window may never get another animation frame. Notify only
      // migrated hosts now; ordinary geometry still coalesces below.
      if (records.some((record) => record.type === 'childList' && record.removedNodes.length))
        for (const [watchedHost, set] of [...hostWatchers]) {
          if (watchedHost.ownerDocument === doc) continue;
          for (const watcher of [...set]) {
            if (!set.has(watcher)) continue;
            try {
              watcher.notify();
            } catch (error) {
              if (!failed) failure = error;
              failed = true;
            }
          }
        }
      if (
        records.some(
          (record) =>
            !matchesOwnAttribute(record, 'data-pui-style', (w) => w.ownTokens) &&
            !matchesOwnAttribute(record, 'style', (w) => w.ownStyle)
        )
      ) {
        revision++;
        schedule();
      }
      // One provider's cleanup failure cannot strand other migrated hosts or
      // suppress still-live geometry work. Preserve the original error after.
      if (failed) throw failure;
    };
    const mutationOptions: MutationObserverInit = {
      attributes: true,
      attributeFilter: [
        'style',
        'class',
        'data-pui-style',
        'data-theme',
        'data-pui-material-carrier',
        'hidden',
        'slot',
        'name',
        'media',
        'disabled',
        'href',
        'rel',
        'type',
      ],
      childList: true,
      characterData: true,
      subtree: true,
    };
    const mutation = new win.MutationObserver(onMutation);
    mutation.observe(doc.documentElement, mutationOptions);
    const roots = new Map<ShadowRoot, { users: number; stop(): void }>();
    const resize = win.ResizeObserver ? new win.ResizeObserver(schedule) : null;
    win.addEventListener('resize', schedule);
    win.addEventListener('scroll', schedule, true);
    for (const event of ANIMATION) doc.addEventListener(event, schedule, true);
    shared = {
      listeners,
      hostWatchers,
      resize,
      get revision() {
        return revision;
      },
      watchRoot(root) {
        let record = roots.get(root);
        if (!record) {
          const observer = new win.MutationObserver(onMutation);
          observer.observe(root, mutationOptions);
          for (const event of ['scroll', 'slotchange', ...ANIMATION])
            root.addEventListener(event, schedule, true);
          record = {
            users: 0,
            stop() {
              observer.disconnect();
              for (const event of ['scroll', 'slotchange', ...ANIMATION])
                root.removeEventListener(event, schedule, true);
            },
          };
          roots.set(root, record);
        }
        const lease = record;
        lease.users++;
        return () => {
          if (--lease.users === 0) {
            lease.stop();
            roots.delete(root);
          }
        };
      },
      stop() {
        if (frame !== null) win.cancelAnimationFrame(frame);
        mutation.disconnect();
        for (const root of roots.values()) root.stop();
        roots.clear();
        resize?.disconnect();
        win.removeEventListener('resize', schedule);
        win.removeEventListener('scroll', schedule, true);
        for (const event of ANIMATION) doc.removeEventListener(event, schedule, true);
      },
    };
    observers.set(doc, shared);
  }
  const entry = shared;
  let retired = false;
  const rootLeases = new Map<ShadowRoot, () => void>();
  function refreshRoots() {
    const next = new Set<ShadowRoot>();
    for (let element: Element | null = host; element; ) {
      const root = element.getRootNode();
      if (root instanceof win.ShadowRoot) next.add(root);
      element =
        element.assignedSlot ??
        element.parentElement ??
        (root instanceof win.ShadowRoot ? root.host : null);
    }
    for (const [root, release] of rootLeases)
      if (!next.has(root)) {
        release();
        rootLeases.delete(root);
      }
    for (const root of next) if (!rootLeases.has(root)) rootLeases.set(root, entry.watchRoot(root));
  }
  const notify = () => {
    if (retired) return;
    if (host.ownerDocument === doc) refreshRoots();
    changed(entry.revision);
  };
  const watcher: HostWatcher = { notify, ownStyle, ownTokens: ownTokenSnapshot };
  refreshRoots();
  entry.listeners.add(notify);
  let set = entry.hostWatchers.get(host);
  if (!set) {
    set = new Set();
    entry.hostWatchers.set(host, set);
    entry.resize?.observe(host);
  }
  set.add(watcher);
  return () => {
    if (retired) return;
    retired = true;
    entry.listeners.delete(notify);
    const currentSet = entry.hostWatchers.get(host);
    if (currentSet) {
      currentSet.delete(watcher);
      if (currentSet.size === 0) {
        entry.hostWatchers.delete(host);
        entry.resize?.unobserve(host);
      }
    }
    for (const release of rootLeases.values()) release();
    rootLeases.clear();
    if (!entry.listeners.size) {
      entry.stop();
      observers.delete(doc);
    }
  };
}
