import { resolveHostMode } from './PrototypePreviewer/host-mode';
import {
  siteTextRecipe,
  siteTextSurfaceStyle,
  type SiteHeroViewport,
  type SiteHeroLanguage,
} from './site-text-recipes';
import { SITE_TYPOGRAPHY_ROLES, type SiteTypographyRole } from './site-text-recipes';
import { isCompiledLeaf, prepareDemoRuntime, renderDemo } from './PrototypePreviewer/demo-renderer';
import type { DemoRenderResult, DemoSpec } from './PrototypePreviewer/demo-types';
import type { MaterializedProjectionCandidate } from './PrototypePreviewer/projection-materializer';
import type { ProjectionScopeMaterializeRequest } from './PrototypePreviewer/projection-scope';
import {
  applyProjectionThemeSurfaceStyle,
  resolveProjectionThemeSurfaceStyle,
  type ProjectionThemeSurfaceStyle,
} from './PrototypePreviewer/projection-theme';
import { releaseHostMount } from './PrototypePreviewer/runtimes/host-mount';
import { isRuntimeId } from './PrototypePreviewer/runtimes/ids';

const ROLES = new Set<string>(SITE_TYPOGRAPHY_ROLES);
const SEMANTIC_TARGETS = 'h1,h2,h3,h4,h5,h6,p,label,legend,figcaption';
const DOCS_SEMANTIC_TARGETS =
  'h1,h2,h3,h4,h5,h6,p,label,legend,figcaption,li,dt,dd,summary,th,td,caption,blockquote';
const DOCS_TARGETS = `[data-site-typography], [data-doc-flow] :is(${DOCS_SEMANTIC_TARGETS})`;
const PREVIEWER_OWNED = '[data-previewer-id]';
const NATIVE_STATUS = 'output[data-home-demo-status]';
const COMPONENT_OWNED = `${PREVIEWER_OWNED},[data-home-showcase],[data-homepage-actions],[data-library-part],[data-site-native-link],[data-site-primary-nav-link],pre,code,script,style,template`;
const CODE_OWNED = '[data-code-example], div.site-code-surface-mount, div.site-copy-mount';
const PROTOTYPE_OWNED = '[data-pui-root],[data-pui-style],[data-projection-prototype]';
const TYPOGRAPHY_SOURCE =
  '[data-typography-owner],[data-site-typography-carrier],[data-site-typography-slot]';
const PASSIVE_HEADER_FRAME =
  '.site-header-popup-surface:is([data-projection-prototype="shadcn-surface-root"],[data-projection-prototype="brutalist-surface-root"],[data-projection-prototype="duostrap-surface-root"])';
const MARKERS = [
  'data-typography-owner',
  'data-typography-runtime',
  'data-typography-family',
  'data-typography-generation',
] as const;
type Target = { native: HTMLElement; role: SiteTypographyRole };
type ScopedTarget = Target & {
  context: 'site' | 'document';
  heroLanguage: SiteHeroLanguage;
};
type View = ScopedTarget & {
  carrier: HTMLElement;
  surface: HTMLElement;
  slot: HTMLElement;
  home: HTMLElement;
};
const activeViews = new WeakMap<HTMLElement, View>();
// These are renderer-owned containers, never authored source nodes. Recording
// their source slot lets selection boundaries follow source siblings instead
// of keeping an offset into a carrier that will be moved or retired.
const selectionContainers = new WeakMap<Node, { native: HTMLElement; slot: HTMLElement }>();
let serial = 0;

export function isWithinOwnedCodeContent(node: Node): boolean {
  return node.nodeType === 1 && !!(node as Element).closest(CODE_OWNED);
}

function excludedTypographyOwner(native: Element, docsOnly: boolean): Element | null {
  const explicit = native.getAttribute('data-site-typography');
  const explicitRole = explicit !== null && ROLES.has(explicit);
  const code = docsOnly ? native.closest(CODE_OWNED) : null;
  if (code) return code;
  const component = native.closest(COMPONENT_OWNED);
  if (component && !(explicitRole && native.matches(NATIVE_STATUS))) return component;
  const batch = native.closest('[data-site-typography-batch]');
  if (batch) return batch;
  let prototype = native.closest(PROTOTYPE_OWNED);
  // Compiled framework Text marks its own span as a Proto root. Source inside
  // its borrowed slot keeps the same eligibility it had before activation.
  while (prototype) {
    const source = selectionContainers.get(prototype);
    if (
      !source ||
      activeViews.get(source.native)?.surface !== prototype ||
      !source.slot.contains(native)
    )
      break;
    prototype = prototype.parentElement?.closest(PROTOTYPE_OWNED) ?? null;
  }
  // Only the existing passive Header frame is allowed to contain explicitly
  // marked native labels. An explicit marker never bypasses another actual
  // component's text owner or a preview/example island.
  if (
    prototype &&
    !(
      explicitRole &&
      native.closest('[data-site-header-panel-content]') &&
      prototype.matches(PASSIVE_HEADER_FRAME)
    )
  )
    return prototype;
  return null;
}

/** A private Proto update cannot change the native typography inventory unless
 * it crosses an admitted source boundary. Keep those cases conservatively dirty;
 * this filters notifications, never caches the collector's target identities. */
export function isPrivateTypographyMutation(record: MutationRecord): boolean {
  if (isWithinOwnedCodeContent(record.target)) return true;
  if (record.target.nodeType !== 1) return false;
  const target = record.target as Element;
  const owner = target.closest(PREVIEWER_OWNED) ?? excludedTypographyOwner(target, true);
  if (!owner?.matches(`${PREVIEWER_OWNED},${PROTOTYPE_OWNED},[data-site-native-link]`))
    return false;
  const sourceBoundary = `${PASSIVE_HEADER_FRAME},${TYPOGRAPHY_SOURCE},${NATIVE_STATUS}`;
  if (
    target.closest(sourceBoundary) ||
    // Borrowed source or an explicit native status can be elsewhere in the
    // owner, including a Header frame whose eligibility just changed.
    owner.querySelector(`${TYPOGRAPHY_SOURCE},${NATIVE_STATUS}`)
  )
    return false;
  // An outer paragraph/list item/explicit target can gain or lose eligibility
  // when an inline component adds block content, even though the component's
  // own labels remain excluded. Check every documentation candidate kind.
  // 与 docsOnly 的候选范围一致。侧栏逐个增强链接时，外层 li 不属于正文。
  if (owner.parentElement?.closest(DOCS_TARGETS)) return false;
  if (record.type === 'childList') {
    for (const node of [...record.addedNodes, ...record.removedNodes]) {
      if (node.nodeType !== 1) continue;
      const element = node as Element;
      // Current ancestry alone cannot describe a removed or moved owner, or a
      // newly inserted Header frame whose native labels are explicitly admitted.
      if (element.matches(sourceBoundary) || element.querySelector(sourceBoundary)) return false;
    }
  }
  return true;
}

/** Inventory uses native semantics, never discovers text by replacing HTML.
 * Existing Proto component content is deliberately not wrapped a second time. */
export function collectSiteTypographyTargets(root: ParentNode, docsOnly = false): Target[] {
  const candidates = Array.from(
    root.querySelectorAll<HTMLElement>(
      docsOnly ? DOCS_TARGETS : `[data-site-typography],${SEMANTIC_TARGETS}`
    )
  );
  return candidates.flatMap((native): Target[] => {
    const explicit = native.dataset.siteTypography;
    if (excludedTypographyOwner(native, docsOnly)) return [];
    const tag = native.localName;
    const role =
      explicit && ROLES.has(explicit)
        ? (explicit as SiteTypographyRole)
        : /^h[1-6]$/.test(tag)
          ? (tag as SiteTypographyRole)
          : native.matches('.starlight-aside--note > .starlight-aside__title')
            ? 'label'
            : tag === 'label' || tag === 'legend'
              ? 'label'
              : tag === 'figcaption' || tag === 'caption'
                ? 'caption'
                : tag === 'li'
                  ? 'list-item'
                  : tag === 'th'
                    ? 'table-head'
                    : tag === 'td'
                      ? 'table-cell'
                      : tag === 'blockquote'
                        ? 'quote'
                        : 'body';
    // Only phrasing content can pass through a span. Leaf paragraphs/headings
    // and authored label/legend keep native semantics; block compositions stay
    // with their separately inventoried owner instead of producing invalid DOM.
    if (
      native.querySelector(
        'p,h1,h2,h3,h4,h5,h6,div,section,article,ul,ol,li,table,fieldset,pre,dl,dt,dd,th,td,figure,details,blockquote,form,address,main,header,footer,nav,aside'
      )
    )
      return [];
    if (!native.textContent?.trim() && !activeViews.has(native)) return [];
    return [{ native, role }];
  });
}

function sourceNodes(native: HTMLElement): Node[] {
  const active = activeViews.get(native);
  return Array.from(native.childNodes).flatMap((node) =>
    node === active?.carrier ? Array.from(active.slot.childNodes) : [node]
  );
}
type SelectionBoundary = {
  node: Node;
  offset: number;
  previous: Node | null;
  next: Node | null;
  native: HTMLElement | null;
};
function captureBoundary(node: Node | null, offset: number): SelectionBoundary | null {
  if (!node) return null;
  const owner = selectionContainers.get(node);
  const edge = (child: Node | undefined, end: boolean): Node | null => {
    if (!child) return null;
    const source = selectionContainers.get(child)?.slot;
    return source ? (end ? source.lastChild : source.firstChild) : child;
  };
  return {
    node,
    offset,
    previous: edge(node.childNodes[offset - 1], true),
    next: edge(node.childNodes[offset], false),
    native: owner?.native ?? (activeViews.has(node as HTMLElement) ? (node as HTMLElement) : null),
  };
}
function resolveBoundary(
  boundary: SelectionBoundary | null
): { node: Node; offset: number } | null {
  if (!boundary) return null;
  // Prefer the same source node immediately to the right; a terminal boundary
  // follows the same source node on its left. This maps native p child offsets
  // into a new slot and maps retired slot offsets back to native p on teardown.
  for (const [sibling, after] of [
    [boundary.next, false],
    [boundary.previous, true],
  ] as const) {
    const parent = sibling?.parentNode;
    if (sibling?.isConnected && parent)
      return {
        node: parent,
        offset: Array.prototype.indexOf.call(parent.childNodes, sibling) + (after ? 1 : 0),
      };
  }
  if (boundary.native?.isConnected)
    return {
      node: activeViews.get(boundary.native)?.slot ?? boundary.native,
      offset: 0,
    };
  return boundary.node.isConnected ? { node: boundary.node, offset: boundary.offset } : null;
}
function preserveSelection(document: Document, move: () => void): void {
  const focus = document.activeElement as HTMLElement | null;
  const selection = document.getSelection();
  const anchorNode = selection?.anchorNode;
  const anchor =
    selection && anchorNode ? captureBoundary(anchorNode, selection.anchorOffset) : null;
  // Restoration requires both endpoints, even when the selection is collapsed.
  const focusNode = anchor ? selection?.focusNode : null;
  const extent = selection && focusNode ? captureBoundary(focusNode, selection.focusOffset) : null;
  move();
  if (focus?.isConnected && document.activeElement !== focus) focus.focus({ preventScroll: true });
  const nextAnchor = resolveBoundary(anchor);
  const nextExtent = resolveBoundary(extent);
  // An unchanged selection may belong to code or another independent owner.
  // Reapplying it is not a no-op in native browsers: Selection can run focus
  // steps and take focus back from a header command. Restore only changed
  // endpoints, while preserving directional source-boundary remapping.
  if (
    selection &&
    nextAnchor &&
    nextExtent &&
    (selection.anchorNode !== nextAnchor.node ||
      selection.anchorOffset !== nextAnchor.offset ||
      selection.focusNode !== nextExtent.node ||
      selection.focusOffset !== nextExtent.offset)
  ) {
    try {
      selection.setBaseAndExtent(
        nextAnchor.node,
        nextAnchor.offset,
        nextExtent.node,
        nextExtent.offset
      );
    } catch {
      /* Source changed while selecting. */
    }
  }
}

/** One renderer/framework root and runtime preparation for an entire scope.
 * Each passive carrier is moved as an opaque subtree; no VDOM update is ever
 * issued while carriers are borrowed. They return to their original batch
 * parent before renderer.destroy(), in original order, on every exit path. */
export function siteTypographyParticipant(
  root: HTMLElement,
  options: { docsOnly?: boolean; ownerId?: string } = {}
) {
  const document = root.ownerDocument;
  const ownerId = options.ownerId ?? `site-typography-${++serial}`;
  let alive = true;
  let committed: ScopedTarget[] = [];
  let committedCompact = false;
  let committedHeroViewport: SiteHeroViewport = 'medium';
  const compact = () => document.defaultView?.matchMedia('(max-width: 47.999rem)').matches === true;
  const heroViewport = (): SiteHeroViewport =>
    document.defaultView?.matchMedia('(min-width: 80rem)').matches === true
      ? 'wide'
      : document.defaultView?.matchMedia('(min-width: 40rem)').matches === true
        ? 'medium'
        : 'small';
  const targets = (): ScopedTarget[] =>
    collectSiteTypographyTargets(root, options.docsOnly).map((target) => ({
      ...target,
      // Match the native fallback's inherited HTML language, not the operating
      // system, detected font or text contents. An authored lang override wins.
      heroLanguage:
        target.role === 'slogan' && target.native.matches(':lang(zh)') ? 'zh' : 'default',
      context:
        options.docsOnly &&
        target.native.closest('main[data-pagefind-body]') &&
        !target.native.closest('[data-homepage-runtime],aside,.starlight-aside')
          ? 'document'
          : 'site',
    }));
  let sourceRevision = 0;
  let sourceSnapshot:
    | { targets: ScopedTarget[]; nodes: Node[][]; compact: boolean; heroViewport: SiteHeroViewport }
    | undefined;
  return {
    root,
    // A participant-local revision, independent of the page's runtime/family
    // generation. Native source nodes are compared by identity, never copied.
    getSourceRevision() {
      const next = targets();
      const nodes = next.map(({ native }) => sourceNodes(native));
      const isCompact = compact();
      const heroScale = heroViewport();
      const previous = sourceSnapshot;
      if (
        !previous ||
        previous.compact !== isCompact ||
        previous.heroViewport !== heroScale ||
        next.length !== previous.targets.length ||
        next.some(
          ({ native, role, context, heroLanguage }, index) =>
            native !== previous.targets[index]!.native ||
            role !== previous.targets[index]!.role ||
            context !== previous.targets[index]!.context ||
            heroLanguage !== previous.targets[index]!.heroLanguage ||
            nodes[index]!.length !== previous.nodes[index]!.length ||
            nodes[index]!.some((node, offset) => node !== previous.nodes[index]![offset])
        )
      ) {
        sourceSnapshot = { targets: next, nodes, compact: isCompact, heroViewport: heroScale };
        sourceRevision++;
      }
      return sourceRevision;
    },
    needsRefresh() {
      if (!alive) return false;
      const next = targets();
      return (
        compact() !== committedCompact ||
        heroViewport() !== committedHeroViewport ||
        next.length !== committed.length ||
        next.some(
          (target, index) =>
            target.native !== committed[index]?.native ||
            target.role !== committed[index]?.role ||
            target.context !== committed[index]?.context ||
            target.heroLanguage !== committed[index]?.heroLanguage ||
            activeViews.get(target.native)?.carrier.parentElement !== target.native ||
            Array.from(target.native.childNodes).some(
              (node) => node !== activeViews.get(target.native)?.carrier
            )
        )
      );
    },
    async materialize(
      request: ProjectionScopeMaterializeRequest
    ): Promise<MaterializedProjectionCandidate> {
      const runtime = request.selection.runtimeId;
      const family = request.selection.projectionFamilyId;
      if (
        !isRuntimeId(runtime) ||
        (family !== 'shadcn' && family !== 'brutalist' && family !== 'duostrap')
      )
        throw new Error('[SiteTypography] Unsupported projection selection.');
      const prototypeId = `${family}-text-root`;
      let selected = targets();
      const isCompact = compact();
      const heroScale = heroViewport();
      const host = document.createElement('span');
      host.dataset.siteTypographyBatch = ownerId;
      host.hidden = true;
      host.setAttribute('aria-hidden', 'true');
      // Staging contains no source text, IDs, controls or duplicate SEO copy.
      document.body.append(host);
      let renderer: DemoRenderResult | undefined;
      let batch: HTMLElement | undefined;
      let views: View[] = [];
      let disposed = false;
      let theme: ProjectionThemeSurfaceStyle;
      const applyTheme = () => {
        // Typography uses the same selected-family map as ordinary controls,
        // previews and portals; no second system-font override after staging.
        for (const view of views)
          applyProjectionThemeSurfaceStyle(view.surface, theme, 'replace-batch');
      };
      const restoreNative = () => {
        if (!views.some((view) => activeViews.get(view.native) === view)) return;
        preserveSelection(document, () => {
          for (const view of views) {
            if (activeViews.get(view.native) !== view) continue;
            // A source author may already have replaced textContent/innerHTML.
            // Never restore detached old copy over that newer native content.
            if (view.carrier.parentElement === view.native)
              view.carrier.replaceWith(...Array.from(view.slot.childNodes));
            activeViews.delete(view.native);
            for (const marker of MARKERS) view.native.removeAttribute(marker);
          }
        });
      };
      const dispose = async () => {
        if (disposed) return;
        disposed = true;
        restoreNative();
        // Keep the renderer's teardown order without reconnecting an already
        // restored batch. Appending the carriers would produce this same suffix.
        if (batch) {
          let tail = batch.lastChild;
          let index = views.length - 1;
          while (index >= 0 && tail === views[index]!.carrier) {
            tail = tail.previousSibling;
            index--;
          }
          if (index >= 0) for (const view of views) batch.append(view.carrier);
        }
        try {
          if (renderer) await renderer.destroy();
          else releaseHostMount(host);
        } finally {
          host.remove();
        }
      };
      try {
        theme = resolveProjectionThemeSurfaceStyle(family, root);
        if (selected.length) {
          const hostMode = resolveHostMode(undefined, root);
          const compiled =
            hostMode === 'compiler' ? true : await isCompiledLeaf(runtime, prototypeId);
          if (!alive) throw new Error('[SiteTypography] Scope was disposed during preparation.');
          const ready = prepareDemoRuntime(runtime, compiled);
          if (compiled || hostMode === 'compiler') await ready;
          else
            await Promise.all([
              ready,
              import('./PrototypePreviewer/prototype-modules').then(({ loadPrototype }) =>
                loadPrototype(prototypeId)
              ),
            ]);
          if (!alive) throw new Error('[SiteTypography] Scope was disposed during preparation.');
          // Native document targets can arrive while the renderer modules load.
          selected = targets();
        }
        if (selected.length === 0)
          return {
            host,
            scope: host,
            activate() {
              committed = [];
              committedCompact = isCompact;
              committedHeroViewport = heroScale;
            },
            setLocked() {},
            setThemeSurfaceStyle() {},
            dispose,
          };
        const demo: DemoSpec = {
          type: 'demo',
          root: {
            kind: 'box',
            tag: 'span',
            ref: 'typography-batch',
            children: selected.map(({ native, role, context, heroLanguage }, index) => ({
              kind: 'box',
              tag: 'span',
              ref: `carrier-${index}`,
              attrs: { 'data-site-typography-carrier': '' },
              children: [
                {
                  kind: 'proto',
                  prototypeId,
                  rootTag: 'span',
                  // These native semantic owners are block reading units. WC
                  // host fallback and inline React/Vue spans must not choose
                  // different line boxes; labels/legends remain legal inline.
                  className: native.matches(
                    'h1,h2,h3,h4,h5,h6,p,figcaption,li,dt,dd,th,td,caption,blockquote'
                  )
                    ? 'block'
                    : undefined,
                  ref: `surface-${index}`,
                  props: {
                    ...siteTextRecipe(role, family, isCompact, context, heroScale, heroLanguage),
                    // This native status sits on the Bootstrap navbar, whose
                    // ink must reach its real Text owner after passive refresh.
                    ...(family === 'duostrap' &&
                    native.matches('.site-header > output[data-homepage-runtime-status]')
                      ? { tone: 'inherit' as const }
                      : {}),
                  },
                  surfaceStyle: { ...theme, ...siteTextSurfaceStyle(role, context) },
                  children: [
                    {
                      kind: 'box',
                      tag: 'span',
                      ref: `slot-${index}`,
                      attrs: { 'data-site-typography-slot': '' },
                    },
                  ],
                },
              ],
            })),
          },
          setup(context) {
            batch = context.refs['typography-batch'];
            views = selected.map((target, index) => {
              const carrier = context.refs[`carrier-${index}`];
              const surface = context.refs[`surface-${index}`];
              const slot = context.refs[`slot-${index}`];
              if (!carrier || !surface || !slot)
                throw new Error('[SiteTypography] Missing prepared inline slot.');
              surface.dataset.typographyPrototype = prototypeId;
              surface.dataset.typographyRole = target.role;
              surface.dataset.typographyRuntime = runtime;
              surface.dataset.typographyFamily = family;
              surface.dataset.typographyGeneration = String(request.generation);
              for (const container of [carrier, surface, slot])
                selectionContainers.set(container, { native: target.native, slot });
              return { ...target, carrier, surface, slot, home: batch! };
            });
          },
        };
        renderer = await renderDemo({
          runtime,
          hostMode: resolveHostMode(undefined, root),
          host,
          demo,
          isCurrent: () => alive && !disposed,
        });
        if (!batch || views.length !== selected.length)
          throw new Error('[SiteTypography] Renderer did not prepare the whole batch.');
        applyTheme();
        return {
          host,
          scope: batch,
          activate() {
            if (disposed) throw new Error('[SiteTypography] Cannot activate a disposed batch.');
            // Publication rollback may already have restored this exact owner
            // before the controller reactivates its retained composite. Moving
            // the same source again disturbs native selection and forces layout.
            const pending = views.filter(
              (view) =>
                view.native.isConnected &&
                (activeViews.get(view.native) !== view ||
                  view.native.childNodes.length !== 1 ||
                  view.native.firstChild !== view.carrier ||
                  view.native.dataset.typographyOwner !== ownerId ||
                  view.native.dataset.typographyRuntime !== runtime ||
                  view.native.dataset.typographyFamily !== family ||
                  view.native.dataset.typographyGeneration !== String(request.generation))
            );
            if (pending.length)
              preserveSelection(document, () => {
                for (const view of pending) {
                  const previous = activeViews.get(view.native);
                  const content = sourceNodes(view.native);
                  view.slot.append(...content);
                  // Leave a retired carrier under its own hidden batch, not in
                  // native semantic content. It has no source nodes to duplicate.
                  if (previous && previous !== view) {
                    previous.home.append(previous.carrier);
                  }
                  view.native.append(view.carrier);
                  activeViews.set(view.native, view);
                  view.native.dataset.typographyOwner = ownerId;
                  view.native.dataset.typographyRuntime = runtime;
                  view.native.dataset.typographyFamily = family;
                  view.native.dataset.typographyGeneration = String(request.generation);
                }
              });
            committed = selected;
            committedCompact = isCompact;
            committedHeroViewport = heroScale;
          },
          // Passive text must remain selectable/clickable during preparation.
          setLocked() {},
          setThemeSurfaceStyle(next: ProjectionThemeSurfaceStyle) {
            theme = next;
            applyTheme();
          },
          dispose,
        };
      } catch (error) {
        await dispose();
        throw error;
      }
    },
    destroy() {
      alive = false;
      sourceSnapshot = undefined;
    },
  };
}
