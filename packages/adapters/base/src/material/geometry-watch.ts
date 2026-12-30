import { isGlassLayer } from './glass-layer';
import { runAllSteps } from '../host/synchronous-steps';
type HostWatcher = {
  host: HTMLElement;
  notify: () => void;
  scene: () => Element | null;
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
function holds(outer: Node, inner: Node) {
  for (let node: Node | null = inner; node; ) {
    if (node === outer) return true;
    const root = node.getRootNode();
    node =
      (node as Partial<Element>).assignedSlot ??
      node.parentNode ??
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
    listeners: Set<HostWatcher>;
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
  ownTokenSnapshot?: () => string | null,
  /** The element whose content is the backdrop of the host. Without one every change counts. */
  scene: () => Element | null = () => null
) {
  const doc = host.ownerDocument,
    win = doc.defaultView!;
  let shared = observers.get(doc);
  if (!shared) {
    const listeners = new Set<HostWatcher>(),
      hostWatchers = new Map<HTMLElement, Set<HostWatcher>>();
    let frame: number | null = null;
    /** Runs until the browser has finished the frame in which this watcher has drawn. */
    let finishing: number | null = null;
    let revision = 0;
    /** What has changed since the last frame. */
    let dirty = new Set<Node>();
    /**
     * A backdrop is made of its own scene and of what holds the scene. Anything else on the page
     * neither shows in it nor styles it, unless it is a style sheet. A host outside its scene, such
     * as a popup in a portal, can have another box as its backdrop, so there every change counts.
     */
    const touched = (host: HTMLElement, scene: Element | null, changed: ReadonlySet<Node>) =>
      !scene ||
      !holds(scene, host) ||
      [...changed].some(
        (node) =>
          holds(node, scene) ||
          holds(scene, node) ||
          holds(node, host) ||
          (node.nodeType === 1 ? (node as Element) : node.parentElement)?.closest(
            'head, style, link'
          )
      );
    const schedule = (changed: Iterable<Node> = [doc]) => {
      if (!listeners.size) return;
      for (const node of changed) dirty.add(node);
      if (frame !== null || finishing !== null) return;
      frame = win.requestAnimationFrame(() => {
        frame = null;
        // Frame callbacks run in the order in which they were asked for. Asking again only after
        // this frame puts the watcher behind every motion that asked during it, so that the glass
        // is drawn at the place where the part is shown and not at the one of the frame before.
        finishing = win.setTimeout(() => {
          finishing = null;
          if (dirty.size) schedule([]);
        });
        const seen = dirty;
        dirty = new Set();
        const due = [...listeners].filter(({ host, scene }) => touched(host, scene(), seen));
        runAllSteps(
          due.map((watcher) => () => {
            if (listeners.has(watcher)) watcher.notify();
          })
        );
        // Follows a running animation frame by frame, and stops with it.
        const next = moving();
        if (next.length) schedule(next);
      });
    };
    const everything = () => schedule();
    const onEvent = (event: Event) => schedule([(event.target as Node | null) ?? doc]);
    /** The elements that a running animation moves together with a part, or whose layout it changes. */
    const moving = () =>
      [doc, ...roots.keys()].flatMap((root) =>
        (root.getAnimations?.() ?? []).flatMap((animation) => {
          const target = (animation.effect as KeyframeEffect | null)?.target;
          if (animation.playState !== 'running' || !target) return [];
          const what = reach(animation);
          return what === 'layout' ||
            (what === 'inside' && [...hostWatchers.keys()].some((host) => holds(target, host)))
            ? [target]
            : [];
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
      const foreign = records.filter(
        (record) =>
          !(
            record.type === 'childList' &&
            [...record.addedNodes, ...record.removedNodes].every(isGlassLayer)
          ) &&
          !isGlassLayer(record.target) &&
          !matchesOwnAttribute(record, 'data-pui-style', (w) => w.ownTokens) &&
          !matchesOwnAttribute(record, 'style', (w) => w.ownStyle)
      );
      if (foreign.length) {
        revision++;
        schedule(foreign.map(({ target }) => target));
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
    const resize = win.ResizeObserver
      ? new win.ResizeObserver((entries) => schedule(entries.map(({ target }) => target)))
      : null;
    win.addEventListener('resize', everything);
    win.addEventListener('scroll', onEvent, true);
    for (const event of ANIMATION) doc.addEventListener(event, onEvent, true);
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
            root.addEventListener(event, onEvent, true);
          record = {
            users: 0,
            stop() {
              observer.disconnect();
              for (const event of ['scroll', 'slotchange', ...ANIMATION])
                root.removeEventListener(event, onEvent, true);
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
        if (finishing !== null) win.clearTimeout(finishing);
        mutation.disconnect();
        for (const root of roots.values()) root.stop();
        roots.clear();
        resize?.disconnect();
        win.removeEventListener('resize', everything);
        win.removeEventListener('scroll', onEvent, true);
        for (const event of ANIMATION) doc.removeEventListener(event, onEvent, true);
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
  const watcher: HostWatcher = { host, notify, scene, ownStyle, ownTokens: ownTokenSnapshot };
  refreshRoots();
  entry.listeners.add(watcher);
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
    entry.listeners.delete(watcher);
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
