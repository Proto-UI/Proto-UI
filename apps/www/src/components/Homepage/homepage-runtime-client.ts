import {
  createHomepageLocaleSelect,
  parseHomepageLocale,
  type HomepageLocale,
} from './homepage-locale-select';
import { SITE_TYPOGRAPHY_MEDIA_QUERIES } from '../site-text-recipes';
import {
  headerButtonProps,
  headerSelectControlProps,
  headerIconButtonLayout,
} from '../site-header-control-recipes';
import { homeActionIcon, prepareHomeActionGlyph } from './home-action-icons';
import {
  linkSurfaceProps,
  navbarLinkContext,
  navbarLinkTextStyle,
  linkSurfaceLayout,
  linkTextProps,
  appendSiteLinkGlyph,
} from '../site-link-recipes';
import { siteTypographyParticipant } from '../site-typography';
import { headerSurfaceParticipant } from '../site-header-surface';
import { bindNativeLinkFacts } from '../site-native-link-facts';
import { siteLinkAppearance, siteLinkEmphasis, siteLinkIcon } from '../site-native-controls';
import { initSiteHeaderDisclosure, type SiteHeaderDisclosure } from '../site-header-disclosure';
import { homepageDemoParticipant } from './homepage-demo-participant';
import {
  applySiteLibraryFamily,
  requireSiteLibraryFamily,
  type SiteLibraryFamily,
} from '../site-library-family';
import { searchCommandParticipant } from '../site-search-commands';
import {
  resolveProjectionPart,
  type ProjectionFamilyId,
  type SharedBaseFamilyId,
} from '../PrototypePreviewer/projection-families';
import { PREFERRED_ADAPTER_EVENT, PREFERRED_ADAPTER_KEY } from '../adapter-preference-key';
import {
  collectPrototypeIds,
  type DemoNode,
  type DemoSpec,
  type DemoSetupContext,
} from '../PrototypePreviewer/demo-types';
import {
  PROJECTION_FOCUS_KEYS,
  type ProjectionCompositionControls,
} from '../PrototypePreviewer/projection-composition';
import {
  materializeProjectionCandidate,
  restoreProjectionControlFocus,
  type MaterializedProjectionCandidate,
} from '../PrototypePreviewer/projection-materializer';
import {
  createProjectionScopeController,
  type ProjectionScopeSnapshot,
} from '../PrototypePreviewer/projection-scope';
import {
  resolveProjectionThemeSurfaceStyle,
  watchProjectionThemeSurfaceStyle,
} from '../PrototypePreviewer/projection-theme';
import { AdapterIds, isRuntimeId, type RuntimeId } from '../PrototypePreviewer/runtimes/ids';

const LABELS: Record<RuntimeId, string> = {
  wc: 'Web Components',
  react: 'React',
  vue: 'Vue',
  vue2: 'Vue 2',
};
const ANCHOR_ATTRIBUTES = [
  'href',
  'target',
  'rel',
  'title',
  'aria-label',
  'aria-current',
  'aria-describedby',
  'aria-labelledby',
  'data-site-link-icon',
  'data-home-action-icon',
  'download',
  'hreflang',
  'data-home-locale',
  'data-home-brand',
] as const;
type Group = {
  root: HTMLElement;
  mount: HTMLElement;
  fallback: HTMLElement;
  ownerId: string;
  links: HTMLAnchorElement[];
  theme: boolean;
  runtime: boolean;
  menu?: boolean;
  locale?: HomepageLocale;
  disclosure?: SiteHeaderDisclosure;
};
type HomepageHandle = { destroy(): Promise<void>; getSnapshot(): ProjectionScopeSnapshot };

/** Bind exactly one protocol event channel; native and WC projected clicks must not double-fire. */
function bindThemeButton(
  context: DemoSetupContext,
  runtime: RuntimeId,
  isActive: () => boolean,
  label: string
): () => void {
  const button = context.refs['home-theme'];
  if (!button) return () => {};
  const document = button.ownerDocument;
  const window = document.defaultView;
  const provider = () =>
    (window as (Window & { StarlightTheme?: { toggle(): void } }) | null)?.StarlightTheme;
  const onClick = () => {
    if (isActive()) provider()?.toggle();
  };
  const listener = (event: Event) => {
    if (window && event instanceof window.CustomEvent && event.target === button) onClick();
  };
  if (runtime === 'wc') button.addEventListener('click', listener);
  else context.api.setProps('home-theme', { onClick });
  const update = () => {
    const dark = document.documentElement.dataset.theme === 'dark';
    // Title is a Website-owned annotation. The accessible name is host slot text
    // because Button does not declare arbitrary DOM attributes as props.
    button.setAttribute('title', label);
    button.setAttribute('aria-pressed', String(dark));
  };
  update();
  document.addEventListener('starlight-theme:change', update);
  let alive = true;
  return () => {
    if (!alive) return;
    alive = false;
    button.removeEventListener('click', listener);
    document.removeEventListener('starlight-theme:change', update);
    if (runtime !== 'wc') context.api.setProps('home-theme', { onClick: () => {} });
  };
}

export function createHomepageContent(
  group: Group,
  runtime: RuntimeId,
  isActive: () => boolean,
  family: SiteLibraryFamily = 'shadcn'
): DemoSpec {
  if (group.locale) return createHomepageLocaleSelect(group.locale, family, runtime, isActive).demo;
  const children: DemoNode[] = group.links.map((link, index) => {
    const actionIcon = homeActionIcon(link.dataset.homeActionIcon);
    const announcement =
      (siteLinkAppearance(link) === 'pill' || siteLinkAppearance(link) === 'text') &&
      !!link.closest('.homepage-hero__eyebrow');
    const attrs: Record<string, string> = {};
    for (const name of ANCHOR_ATTRIBUTES) {
      const value = link.getAttribute(name);
      if (value !== null) attrs[name] = value;
    }
    return {
      kind: 'box',
      tag: 'a',
      ref: `home-link-${index}`,
      attrs: {
        ...attrs,
        'data-site-link-enhanced': 'true',
        // Carry the resolved appearance, including context-inferred brand/nav/text.
        // The native anchor keeps focus; its passive Surface owns focus paint.
        'data-site-link-appearance': siteLinkAppearance(link),
      },
      className: 'site-native-link home-runtime-link',
      children: [
        {
          kind: 'proto',
          prototypeId: `${family}-surface-root`,
          ref: `home-link-surface-${index}`,
          surfaceStyle: {
            ...linkSurfaceLayout(
              family,
              siteLinkAppearance(link),
              siteLinkEmphasis(link),
              undefined,
              false,
              navbarLinkContext(link)
            ),
            // The native announcement already owns its pill padding and minimum
            // height. Its passive inner Surface must not add a second line box.
            ...(announcement ? { minHeight: '0', marginBottom: '0' } : {}),
          },
          props: {
            ...linkSurfaceProps(
              family,
              siteLinkAppearance(link),
              siteLinkEmphasis(link),
              {
                hovered: false,
                pressed: false,
                focusVisible: false,
                current:
                  link.hasAttribute('aria-current') &&
                  link.getAttribute('aria-current') !== 'false',
              },
              navbarLinkContext(link)
            ),
          },
          children:
            siteLinkIcon(link) !== 'none'
              ? [{ kind: 'box', tag: 'span', ref: `home-link-glyph-${index}` }]
              : [
                  {
                    kind: 'proto',
                    prototypeId: `${family}-text-root`,
                    rootTag: 'span',
                    ref: `home-link-text-${index}`,
                    surfaceStyle: {
                      ...navbarLinkTextStyle(
                        family,
                        siteLinkAppearance(link),
                        navbarLinkContext(link)
                      ),
                      // Keep the authored announcement's cold-frame metrics while
                      // the passive Text still owns its family and fact feedback.
                      ...(announcement
                        ? {
                            fontFamily: 'inherit',
                            fontSize: 'inherit',
                            fontWeight: 'inherit',
                            lineHeight: 'inherit',
                            letterSpacing: 'inherit',
                          }
                        : {}),
                    },
                    props: {
                      ...linkTextProps(
                        siteLinkAppearance(link),
                        {
                          hovered: false,
                          pressed: false,
                          focusVisible: false,
                          current:
                            link.hasAttribute('aria-current') &&
                            link.getAttribute('aria-current') !== 'false',
                        },
                        family,
                        undefined,
                        false,
                        navbarLinkContext(link)
                      ),
                    },
                    children: [
                      link.textContent?.trim() || link.getAttribute('aria-label') || 'Link',
                    ],
                  },
                  ...(actionIcon
                    ? [
                        {
                          kind: 'box' as const,
                          tag: 'span' as const,
                          ref: `home-action-glyph-${index}`,
                          attrs: { 'aria-hidden': 'true' },
                          children:
                            actionIcon === 'arrow-right'
                              ? [
                                  {
                                    kind: 'proto' as const,
                                    prototypeId: 'lucide-arrow-right-icon',
                                    rootTag: 'span' as const,
                                    props: { size: 18 },
                                  },
                                ]
                              : [],
                        },
                      ]
                    : []),
                ],
        },
      ],
    };
  });
  if (group.theme)
    children.push({
      kind: 'proto',
      prototypeId: resolveProjectionPart(family, 'button', 'root').prototypeId,
      ref: 'home-theme',
      surfaceStyle: headerIconButtonLayout(),
      props: {
        ...headerButtonProps(
          family,
          group.root.dataset.homepageThemeIcon === 'true' ? 'icon' : 'default'
        ),
      },
      children:
        group.root.dataset.homepageThemeIcon === 'true'
          ? [
              {
                kind: 'box',
                className: 'site-header-theme-icon',
                attrs: { 'aria-hidden': 'true' },
              },
              {
                kind: 'box',
                className: 'home-theme-accessible-label',
                children: [group.root.dataset.homepageThemeLabel || 'Toggle theme'],
              },
            ]
          : [group.root.dataset.homepageThemeLabel || 'Toggle theme'],
    });
  if (group.menu)
    children.push({
      kind: 'proto',
      prototypeId: resolveProjectionPart(family, 'button', 'root').prototypeId,
      ref: 'home-menu',
      surfaceStyle: headerIconButtonLayout(),
      props: headerButtonProps(family),
      children: [
        { kind: 'box', className: 'site-header-menu-icon', attrs: { 'aria-hidden': 'true' } },
        {
          kind: 'box',
          className: 'home-theme-accessible-label',
          children: [group.root.dataset.homepageMenuLabel || 'Navigation and settings'],
        },
      ],
    });
  return {
    type: 'demo',
    root: { kind: 'box', className: 'home-runtime-actions', children },
    setup(context) {
      const cleanupTheme = bindThemeButton(
        context,
        runtime,
        isActive,
        group.root.dataset.homepageThemeLabel || 'Toggle theme'
      );
      const menuButton = context.refs['home-menu'];
      const unbindMenu = menuButton && group.disclosure?.bindButton(menuButton);
      const toggleMenu = () => {
        if (isActive()) group.disclosure?.toggle();
      };
      const onMenuClick = (event: Event) => {
        if (
          event.target === menuButton &&
          event instanceof (context.host.ownerDocument.defaultView?.CustomEvent ?? CustomEvent)
        )
          toggleMenu();
      };
      if (menuButton) {
        menuButton.setAttribute(
          'title',
          group.root.dataset.homepageMenuLabel || 'Navigation and settings'
        );
        if (runtime === 'wc') menuButton.addEventListener('click', onMenuClick);
        else context.api.setProps('home-menu', { onClick: toggleMenu });
      }
      const cleanupLinkFacts = group.links.map((_link, index) => {
        const link = context.refs[`home-link-${index}`] as HTMLAnchorElement | undefined;
        if (!link) return () => {};
        const icon = siteLinkIcon(group.links[index]!);
        if (icon !== 'none') appendSiteLinkGlyph(context.refs[`home-link-glyph-${index}`]!, icon);
        const actionIcon = homeActionIcon(group.links[index]!.dataset.homeActionIcon);
        if (icon === 'none' && actionIcon)
          prepareHomeActionGlyph(context.refs[`home-action-glyph-${index}`]!, actionIcon);
        return bindNativeLinkFacts(
          link,
          (facts) => {
            context.api.setProps(`home-link-surface-${index}`, {
              ...linkSurfaceProps(
                family,
                siteLinkAppearance(group.links[index]!),
                siteLinkEmphasis(group.links[index]!),
                facts,
                navbarLinkContext(group.links[index]!)
              ),
            });
            if (context.refs[`home-link-text-${index}`])
              context.api.setProps(`home-link-text-${index}`, {
                ...linkTextProps(
                  siteLinkAppearance(group.links[index]!),
                  facts,
                  family,
                  undefined,
                  false,
                  navbarLinkContext(group.links[index]!)
                ),
              });
          },
          { isActive }
        );
      });
      const listeners: Array<{ link: Element; listener: EventListener }> = [];
      for (const link of context.host.querySelectorAll<HTMLAnchorElement>('a[href]')) {
        const listener: EventListener = () => {
          // Staged generations are already inert at the reveal boundary.
          // Ignore stale preference side effects without taking link activation.
          if (!isActive()) return;
          const locale = link.getAttribute('data-home-locale');
          if (!locale) return;
          try {
            link.ownerDocument.defaultView?.localStorage.setItem('preferred-locale', locale);
          } catch {
            /* Optional preference. */
          }
          link.ownerDocument.cookie = `preferred-locale=${encodeURIComponent(locale)}; path=/; max-age=31536000; SameSite=Lax`;
        };
        link.addEventListener('click', listener);
        listeners.push({ link, listener });
      }
      return () => {
        cleanupTheme();
        for (const cleanup of cleanupLinkFacts) cleanup();
        unbindMenu?.();
        menuButton?.removeEventListener('click', onMenuClick);
        if (menuButton && runtime !== 'wc')
          context.api.setProps('home-menu', { onClick: () => {} });
        for (const { link, listener } of listeners) link.removeEventListener('click', listener);
      };
    },
  };
}

/** The showcase needs parts that Liquid Glass lacks, although whole pages can wear it. */
const HOMEPAGE_FAMILIES = ['shadcn', 'brutalist', 'duostrap'] as const;
const FAMILY_LABELS = { shadcn: 'Shadcn', brutalist: 'Brutalist', duostrap: 'Duostrap' } as const;

function requireHomepageFamily(value: unknown): SiteLibraryFamily {
  const family = HOMEPAGE_FAMILIES.find((candidate) => candidate === value);
  if (family) return family;
  throw new Error(`[Homepage] unsupported family: ${String(value)}`);
}

/** One atomic controller for homepage actions, real PUI controls, and the live example. */
export function initHomepageRuntime(root: HTMLElement): HomepageHandle | undefined {
  const ownedRoot = root as HTMLElement & { __homepageRuntime__?: HomepageHandle };
  if (ownedRoot.__homepageRuntime__) return ownedRoot.__homepageRuntime__;
  const document = root.ownerDocument;
  const initCleanups: Array<() => void> = [];
  try {
    const disclosure = root.hasAttribute('data-site-header')
      ? initSiteHeaderDisclosure(root)
      : undefined;
    if (disclosure) initCleanups.push(() => disclosure.destroy());
    const groups: Group[] = Array.from(
      document.querySelectorAll<HTMLElement>('[data-homepage-actions]')
    )
      .filter((group) => {
        if (!group.hasAttribute('data-homepage-locale')) return true;
        if (parseHomepageLocale(group.dataset.homepageLocale || '')) return true;
        console.error('[HomepageRuntime] Invalid locale metadata; retained its recovery Select.');
        return false;
      })
      .map((group, index) => {
        const mount = group.querySelector<HTMLElement>('[data-homepage-mount]');
        const fallback = group.querySelector<HTMLElement>('[data-homepage-fallback]');
        if (!mount || !fallback)
          throw new Error('[HomepageRuntime] action group requires an SSR fallback and mount.');
        const ownerId = `homepage-${group.id || index}`;
        mount.dataset.projectionOwner = ownerId;
        return {
          root: group,
          mount,
          fallback,
          ownerId,
          links: group.dataset.homepageLocale
            ? []
            : Array.from(fallback.querySelectorAll<HTMLAnchorElement>('a[href]')),
          ...(group.dataset.homepageLocale
            ? { locale: parseHomepageLocale(group.dataset.homepageLocale) }
            : {}),
          theme: !!fallback.querySelector('[data-homepage-theme]'),
          runtime: group.dataset.homepageControls === 'runtime',
          menu: !!fallback.querySelector('[data-homepage-menu]'),
          disclosure,
        };
      });
    const selectorGroup = groups.find((group) => group.runtime);
    if (!selectorGroup || groups.filter((group) => group.runtime).length !== 1)
      throw new Error('[HomepageRuntime] exactly one page runtime selector is required.');
    let initialRuntime: RuntimeId = 'wc';
    try {
      const stored = document.defaultView?.localStorage.getItem(PREFERRED_ADAPTER_KEY);
      if (isRuntimeId(stored)) initialRuntime = stored;
    } catch {
      /* Optional preference. */
    }
    const headerSurface = headerSurfaceParticipant(root);
    const demo = homepageDemoParticipant(document, {
      retry: () => retrySwitch(),
      cancel: () => cancelSwitch(),
      restoreFocus: () =>
        restoreProjectionControlFocus(
          selectorGroup.mount,
          PROJECTION_FOCUS_KEYS.runtime,
          controller.getSnapshot().generation
        ),
    });
    if (demo) initCleanups.push(() => void demo.destroy());
    const searchRoot = root.querySelector<HTMLElement>('site-search');
    const search = searchRoot ? searchCommandParticipant(searchRoot) : null;
    const initialFamily = requireSiteLibraryFamily(demo?.initialFamily ?? 'shadcn');
    const typography = siteTypographyParticipant(document.body, { ownerId: 'homepage-typography' });
    initCleanups.push(() => typography.destroy());
    let desiredFamily: SiteLibraryFamily = initialFamily;
    let activeFamily: SiteLibraryFamily = initialFamily;
    let desiredComponent: SharedBaseFamilyId = demo?.initialComponent ?? 'button';
    let committedComponent = desiredComponent;
    let destroyed = false;
    let epoch = 0;
    let desiredRuntime = initialRuntime;
    let retryCancellation = false;
    let failedIntent: {
      runtime: RuntimeId;
      family: SiteLibraryFamily;
      component: SharedBaseFamilyId;
    } | null = null;
    let pendingRuntimePreference: Readonly<{ runtime: RuntimeId }> | undefined;
    let activeCandidates: MaterializedProjectionCandidate[] = [];
    let activeTypography: MaterializedProjectionCandidate | undefined;
    // A control switch request is applied after the control's own close
    // handback, so the outgoing generation's open portals are sealed in the
    // request's own turn. The page transaction owns every participant, so one
    // request seals the candidates this control does not own.
    const sealOutgoingPortals = (): void => {
      for (const candidate of activeCandidates) candidate.sealExternalPortals?.();
    };
    let typographyEpoch = 0;
    let failedTypographyRevision: number | undefined;
    let typographyRefresh: Promise<void> | undefined;
    const staged = new Map<
      number,
      {
        candidates: MaterializedProjectionCandidate[];
        component: SharedBaseFamilyId;
        typography: MaterializedProjectionCandidate;
        rolledBack: boolean;
        retainedTypography?: MaterializedProjectionCandidate;
      }
    >();
    const pendingRollbacks = new Set<() => Promise<void>>();
    const status = root.querySelector<HTMLElement>('[data-homepage-runtime-status]');
    const setStatus = (
      state: 'loading' | 'ready' | 'error',
      runtime: RuntimeId,
      maskRuntime: RuntimeId = runtime
    ) => {
      root.dataset.runtimeState = state;
      root.dataset.runtime = runtime;
      root.setAttribute('aria-busy', String(state === 'loading'));
      demo?.setStatus(state, runtime, maskRuntime);
      if (status)
        status.textContent = `${LABELS[runtime]} · ${root.dataset[`status${state[0]!.toUpperCase()}${state.slice(1)}`] || state}`;
    };
    const controls = (family: SiteLibraryFamily): ProjectionCompositionControls => ({
      runtime: {
        label: root.dataset.runtimeLabel || 'Page runtime',
        ...headerSelectControlProps(family),
        options: AdapterIds.map((value) => ({ value, label: LABELS[value] })),
        onValueChange: requestRuntime,
      },
      family: {
        label: root.dataset.familyLabel || demo?.root.dataset.familyLabel || 'Page library',
        ...headerSelectControlProps(family),
        options: HOMEPAGE_FAMILIES.map((value) => ({ value, label: FAMILY_LABELS[value] })),
        onValueChange: requestFamily,
      },
      component: {
        label: demo?.root.dataset.pickerLabel || 'Component',
        options: [{ value: 'button', label: 'Button' }],
        onValueChange: (value) => requestComponent(value as SharedBaseFamilyId),
      },
    });
    // The retained typography view is the native owner of its source. A failed
    // or superseded publication leaves the failed generation's carrier in the
    // native content, and retiring that batch would strip the source text
    // instead of restoring the committed carrier. Hand the ownership back
    // before the failed batch is revoked. A passive refresh can still cover
    // sources or viewport changes made while the failed batch was preparing.
    const restoreRetainedTypography = (retained: MaterializedProjectionCandidate | undefined) => {
      if (!retained) return;
      try {
        retained.activate();
      } catch (error) {
        // The retained batch was already retired. Leave the passive refresh
        // able to install a current owner for this source.
        console.error('[HomepageRuntime] failed to restore the retained typography batch.', error);
      }
    };
    const controller = createProjectionScopeController({
      initialSelection: { runtimeId: initialRuntime, projectionFamilyId: initialFamily },
      async materialize(request) {
        // A page selection supersedes any passive refresh of its retained view.
        typographyEpoch++;
        const runtime = request.selection.runtimeId as RuntimeId;
        const family = requireSiteLibraryFamily(request.selection.projectionFamilyId);
        const component = desiredComponent;
        const work = groups.map(async (group) => {
          if (!group.links.length && !group.theme && !group.menu && !group.runtime && !group.locale)
            throw new Error('[HomepageRuntime] action groups must not be empty.');
          const content = createHomepageContent(
            group,
            runtime,
            () =>
              !destroyed &&
              controller.getSnapshot().phase === 'ready' &&
              controller.getSnapshot().generation === request.generation,
            family
          );
          const used = new Set<string>();
          collectPrototypeIds(content.root, used);
          const ids = [...used];
          return materializeProjectionCandidate(request, {
            mount: group.mount,
            ownerId: group.ownerId,
            componentId: 'button',
            controls: controls(family),
            controlIds: group.runtime ? ['runtime', 'family'] : [],
            sealOutgoingPortals,
            content: {
              demo: content,
              recipe: { id: group.ownerId, prototypeIds: ids, rootPrototypeId: ids[0] ?? null },
            },
          });
        });
        if (demo)
          work.push(
            materializeProjectionCandidate(request, {
              mount: demo.mount,
              ownerId: demo.ownerId,
              componentId: component,
              controls: controls(family),
              controlIds: [],
              sealOutgoingPortals,
              content: demo.createContent(
                family,
                runtime,
                () =>
                  !destroyed &&
                  controller.getSnapshot().phase === 'ready' &&
                  controller.getSnapshot().generation === request.generation,
                () => !destroyed && controller.getSnapshot().generation === request.generation
              ),
            })
          );
        if (headerSurface) work.push(headerSurface.materialize(request));
        // Homepage commits the public Search Dialog and opener in the same generation.
        const searchWork = search?.materialize(request);
        let preparedSearchDialog: MaterializedProjectionCandidate | undefined;
        const searchDialogWork =
          search?.root.dataset.searchComposition === 'command-dialog'
            ? search.materializeDialog(request).then((candidate) => {
                preparedSearchDialog = candidate;
                return candidate;
              })
            : undefined;
        let preparedTypography: MaterializedProjectionCandidate | undefined;
        const typographyWork = typography.materialize(request).then((candidate) => {
          preparedTypography = candidate;
          return candidate;
        });
        const outcomes = await Promise.allSettled([
          ...work,
          ...(searchWork ? [searchWork] : []),
          ...(searchDialogWork ? [searchDialogWork] : []),
          typographyWork,
        ]);
        const candidates = outcomes.flatMap((outcome) =>
          outcome.status === 'fulfilled'
            ? Array.isArray(outcome.value)
              ? outcome.value
              : [outcome.value]
            : []
        );
        const failure = outcomes.find((outcome) => outcome.status === 'rejected');
        if (failure?.status === 'rejected') {
          await Promise.allSettled(candidates.map((candidate) => candidate.dispose()));
          throw failure.reason;
        }
        staged.set(request.generation, {
          candidates,
          component,
          typography: preparedTypography!,
          rolledBack: false,
        });
        let disposed = false;
        return {
          activate() {
            for (const candidate of candidates) candidate.activate();
          },
          setLocked(locked: boolean) {
            for (const candidate of candidates) candidate.setLocked?.(locked);
          },
          async dispose() {
            if (disposed) return;
            disposed = true;
            const entry = staged.get(request.generation);
            staged.delete(request.generation);
            if (entry?.rolledBack && !destroyed) {
              // The controller has synchronously reactivated the retained
              // composite, including its current Typography batch, before this
              // disposal. Keep a source-ownership fallback in case an earlier
              // interactive activation threw, still before any batch is retired.
              restoreRetainedTypography(entry.retainedTypography);
              // The retained generation has already reactivated and hidden/inerted
              // these failed staging hosts. Seal external portals immediately and
              // release passive framework roots one per macrotask. The failed
              // Search Dialog must retire its focus scope before the controller
              // unlocks the retained Dialog and asks it to restore owned focus.
              for (const candidate of candidates) candidate.sealExternalPortals?.();
              const deferredCandidates = candidates.filter(
                (candidate) => candidate !== preparedSearchDialog
              );
              let index = 0;
              let activeDisposal: Promise<unknown> | undefined;
              let flushPromise: Promise<void> | undefined;
              const flushRemaining = (): Promise<void> => {
                if (flushPromise) return flushPromise;
                const remaining = deferredCandidates.slice(index);
                index = deferredCandidates.length;
                flushPromise = Promise.allSettled([
                  ...(activeDisposal ? [activeDisposal] : []),
                  ...remaining.map((candidate) => candidate.dispose()),
                ]).then(() => {
                  pendingRollbacks.delete(flushRemaining);
                });
                return flushPromise;
              };
              pendingRollbacks.add(flushRemaining);
              const drainNext = () => {
                if (flushPromise || index >= deferredCandidates.length) {
                  pendingRollbacks.delete(flushRemaining);
                  return;
                }
                const nextCandidate = deferredCandidates[index++]!;
                const current = Promise.resolve(nextCandidate.dispose()).catch(() => undefined);
                activeDisposal = current;
                void current.finally(() => {
                  if (activeDisposal === current) activeDisposal = undefined;
                  if (!flushPromise && index < deferredCandidates.length) setTimeout(drainNext, 0);
                  else pendingRollbacks.delete(flushRemaining);
                });
              };
              try {
                await preparedSearchDialog?.dispose();
              } finally {
                // Passive disposal must not consume the modal's recovery turn.
                // It still runs when critical cleanup reports a failure.
                setTimeout(drainNext, 0);
              }
              return;
            }
            const results = await Promise.allSettled(
              candidates.map((candidate) => candidate.dispose())
            );
            const failed = results.find((result) => result.status === 'rejected');
            if (failed?.status === 'rejected') throw failed.reason;
          },
        };
      },
      prepareCommit(commit) {
        const prepared = staged.get(commit.generation);
        if (!prepared) throw new Error('[HomepageRuntime] prepared page generation is missing.');
        const next = prepared.candidates;
        const family = requireSiteLibraryFamily(commit.selection.projectionFamilyId);
        const theme = resolveProjectionThemeSurfaceStyle(family, root);
        for (const candidate of next) candidate.setThemeSurfaceStyle(theme);
        const demoPublication = demo?.prepareCommit(commit, prepared.component);
        const headerPublication = headerSurface?.prepareCommit(commit);
        const searchPublication = search?.prepareCommit(commit);
        const previous = activeCandidates;
        const previousFamily = activeFamily;
        const previousComponent = committedComponent;
        const previousSiteMarkers = [
          document.documentElement,
          ...document.querySelectorAll<HTMLElement>('[data-site-family-scope]'),
        ].map((element) => ({ element, value: element.getAttribute('data-site-library-family') }));
        const hidden = groups.map((group) => group.fallback.hidden);
        const previousAttributes = [
          'data-runtime-generation',
          'data-family',
          'data-runtime-state',
          'data-runtime',
          'aria-busy',
        ].map((name) => [name, root.getAttribute(name)] as const);
        const previousStatus = status?.textContent ?? null;
        // The typography owner the committed generation keeps. A passive refresh
        // may replace it while this publication is prepared, so the rollback
        // restores the owner that is actually current instead of the one that
        // was current when the preparation started.
        let retainedTypography: MaterializedProjectionCandidate | undefined;
        let published = false;
        return {
          publish() {
            // A reader can use native fallback navigation while async code is
            // loading. Carry focus to the same destination before hiding it.
            const localeFocus = groups.find(
              (group) => group.locale && group.fallback.contains(document.activeElement)
            );
            const nativeFocus = groups.flatMap((group) => {
              const index = group.links.findIndex((link) => link === document.activeElement);
              return index < 0 ? [] : [{ group, index }];
            })[0];
            retainedTypography = activeTypography;
            published = true;
            activeCandidates = next;
            activeTypography = prepared.typography;
            activeFamily = family;
            committedComponent = prepared.component;
            for (const group of groups) group.fallback.hidden = true;
            root.dataset.runtimeGeneration = String(commit.generation);
            root.dataset.family = family;
            applySiteLibraryFamily(document, family);
            demoPublication?.publish();
            headerPublication?.publish();
            searchPublication?.publish();
            setStatus('ready', commit.selection.runtimeId as RuntimeId);
            disclosure?.enhance();
            if (localeFocus) {
              localeFocus.mount
                .querySelector<HTMLElement>(
                  '[data-projection-generation-state="active"] [data-demo-ref="home-locale-trigger"]'
                )
                ?.focus({ preventScroll: true });
            }
            if (nativeFocus) {
              nativeFocus.group.mount
                .querySelector<HTMLElement>(
                  `[data-projection-generation-state="active"] [data-demo-ref="home-link-${nativeFocus.index}"]`
                )
                ?.focus({ preventScroll: true });
            }
          },
          rollback() {
            prepared.rolledBack = true;
            // This failed generation is terminal; it will never be activated
            // again. Remove its owned wrappers from layout before restoring the
            // retained view and native Selection. Ordinary preparing generations
            // remain fully laid out, and modal disposal still owns focus release.
            for (const candidate of prepared.candidates)
              candidate.host.style.setProperty('display', 'none', 'important');
            // The committed generation keeps the typography owner it actually
            // holds now. A published generation replaced that owner with its
            // own candidate; a generation that never published never did.
            const committedTypography = published ? retainedTypography : activeTypography;
            activeCandidates = previous;
            activeTypography = committedTypography;
            activeFamily = previousFamily;
            committedComponent = previousComponent;
            groups.forEach((group, index) => {
              group.fallback.hidden = hidden[index]!;
            });
            for (const [name, value] of previousAttributes) {
              if (value === null) root.removeAttribute(name);
              else root.setAttribute(name, value);
            }
            for (const { element, value } of previousSiteMarkers) {
              if (value === null) element.removeAttribute('data-site-library-family');
              else element.setAttribute('data-site-library-family', value);
            }
            if (status) status.textContent = previousStatus;
            demoPublication?.rollback();
            headerPublication?.rollback();
            searchPublication?.rollback();
            // The controller immediately reactivates the retained composite.
            // Its last participant restores typography after the interactive
            // hosts, avoiding a Selection layout flush against the failed view.
            // Disposal retains a synchronous fallback before source retirement.
            prepared.retainedTypography = committedTypography;
          },
        };
      },
      restoreFocus(key, commit, origin) {
        const mount =
          key === PROJECTION_FOCUS_KEYS.runtime || key === PROJECTION_FOCUS_KEYS.family
            ? selectorGroup.mount
            : demo?.mount;
        if (mount) restoreProjectionControlFocus(mount, key, commit.generation, origin);
      },
    });
    const publishRuntimePreference = (
      snapshot: ProjectionScopeSnapshot,
      intent: typeof pendingRuntimePreference
    ) => {
      if (
        !intent ||
        pendingRuntimePreference !== intent ||
        snapshot.phase !== 'ready' ||
        snapshot.generation === 0 ||
        snapshot.selection.runtimeId !== intent.runtime
      )
        return;
      // Consume before storage/event side effects can reenter. The preference
      // belongs to this successful runtime intent, not an individual request.
      pendingRuntimePreference = undefined;
      try {
        document.defaultView?.localStorage.setItem(PREFERRED_ADAPTER_KEY, intent.runtime);
      } catch {
        /* Optional preference. */
      }
      document.dispatchEvent(
        new CustomEvent(PREFERRED_ADAPTER_EVENT, {
          detail: { adapter: intent.runtime, source: root },
        })
      );
    };
    const observe = (promise: Promise<ProjectionScopeSnapshot>) => {
      const attempted = {
        runtime: desiredRuntime,
        family: desiredFamily,
        component: desiredComponent,
      };
      failedIntent = null;
      retryCancellation = false;
      const preferenceIntent = pendingRuntimePreference;
      const requestEpoch = ++epoch;
      setStatus('loading', desiredRuntime);
      void promise
        .then((snapshot) => {
          if (destroyed || requestEpoch !== epoch) return;
          desiredRuntime = snapshot.selection.runtimeId as RuntimeId;
          desiredFamily = requireSiteLibraryFamily(snapshot.selection.projectionFamilyId);
          desiredComponent = committedComponent;
          setStatus('ready', desiredRuntime);
          onTypographyChange();
          publishRuntimePreference(snapshot, preferenceIntent);
        })
        .catch((error) => {
          if (destroyed || requestEpoch !== epoch) return;
          const snapshot = controller.getSnapshot();
          desiredRuntime = snapshot.selection.runtimeId as RuntimeId;
          desiredFamily = requireSiteLibraryFamily(snapshot.selection.projectionFamilyId);
          desiredComponent = committedComponent;
          failedIntent = attempted;
          setStatus('error', desiredRuntime, attempted.runtime);
          console.error(
            '[HomepageRuntime] retained previous generation or native SSR links.',
            error
          );
          onTypographyChange();
          // A failed family/component request may retain a runtime that already
          // committed while its older request was still awaiting retirement.
          publishRuntimePreference(snapshot, preferenceIntent);
          if (pendingRuntimePreference === preferenceIntent) pendingRuntimePreference = undefined;
        });
    };
    function retrySwitch(): void {
      if (destroyed) return;
      if (retryCancellation) {
        cancelSwitch();
        return;
      }
      if (!failedIntent) return;
      const intent = failedIntent;
      desiredRuntime = intent.runtime;
      desiredFamily = intent.family;
      desiredComponent = intent.component;
      pendingRuntimePreference = { runtime: intent.runtime };
      const snapshot = controller.getSnapshot();
      if (
        snapshot.phase === 'idle' &&
        intent.runtime === snapshot.selection.runtimeId &&
        intent.family === snapshot.selection.projectionFamilyId
      ) {
        observe(controller.start());
      } else {
        if (snapshot.phase === 'idle') void controller.start().catch(() => {});
        observe(
          controller.request(
            { runtimeId: intent.runtime, projectionFamilyId: intent.family },
            { force: true }
          )
        );
      }
    }
    function cancelSwitch(): void {
      if (destroyed || controller.getSnapshot().generation === 0) return;
      const cancelledEpoch = ++epoch;
      failedIntent = null;
      pendingRuntimePreference = undefined;
      void controller
        .cancelPending()
        .then((snapshot) => {
          if (destroyed || cancelledEpoch !== epoch) return;
          desiredRuntime = snapshot.selection.runtimeId as RuntimeId;
          desiredFamily = requireSiteLibraryFamily(snapshot.selection.projectionFamilyId);
          desiredComponent = committedComponent;
          retryCancellation = false;
          setStatus('ready', desiredRuntime);
        })
        .catch((error) => {
          if (!destroyed && cancelledEpoch === epoch) {
            retryCancellation = true;
            setStatus('error', desiredRuntime);
          }
          console.error('[HomepageRuntime] Failed to restore retained preview.', error);
        });
    }
    const selectorFocusRequest = (focusKey: string) => {
      const active = document.activeElement;
      if (!active) return undefined;
      const portal = active.closest('[data-projection-owner][data-projection-generation]');
      const ownsFocus =
        selectorGroup.mount.contains(active) ||
        (portal?.getAttribute('data-projection-owner') === selectorGroup.ownerId &&
          portal.getAttribute('data-projection-generation') ===
            String(controller.getSnapshot().generation));
      return ownsFocus ? { focusKey, focusOrigin: active } : undefined;
    };
    function requestRuntime(runtime: RuntimeId): void {
      if (destroyed || runtime === desiredRuntime) return;
      desiredRuntime = runtime;
      pendingRuntimePreference = { runtime };
      observe(
        controller.request(
          { runtimeId: runtime, projectionFamilyId: desiredFamily },
          {
            force: desiredComponent !== committedComponent,
            ...selectorFocusRequest(PROJECTION_FOCUS_KEYS.runtime),
          }
        )
      );
    }
    function requestFamily(value: ProjectionFamilyId): void {
      if (destroyed) return;
      const family = requireHomepageFamily(value);
      if (family === desiredFamily) return;
      desiredFamily = family;
      observe(
        controller.request(
          { runtimeId: desiredRuntime, projectionFamilyId: family },
          {
            force: desiredComponent !== committedComponent,
            ...selectorFocusRequest(PROJECTION_FOCUS_KEYS.family),
          }
        )
      );
    }
    function requestComponent(component: SharedBaseFamilyId): void {
      if (destroyed || component === desiredComponent) return;
      desiredComponent = component;
      observe(
        controller.request(
          { runtimeId: desiredRuntime, projectionFamilyId: desiredFamily },
          {
            force: true,
            focusKey: PROJECTION_FOCUS_KEYS.component,
            focusOrigin: document.activeElement,
          }
        )
      );
    }
    const onAdapterChange = (event: Event) => {
      const detail = (event as CustomEvent<{ adapter?: unknown; source?: unknown }>).detail;
      if (detail?.source === root || !isRuntimeId(detail?.adapter) || destroyed) return;
      pendingRuntimePreference = undefined;
      if (detail.adapter === desiredRuntime) return;
      // The runtime switch request is applied asynchronously, so the outgoing
      // generation's open portals are sealed in this event's own turn. A popup
      // that stays interactive until the deferred request lands is a reachable
      // stale surface of the generation that is leaving.
      sealOutgoingPortals();
      desiredRuntime = detail.adapter;
      if (controller.getSnapshot().phase === 'idle') {
        void controller.start().catch(() => {});
      }
      observe(
        controller.request(
          { runtimeId: desiredRuntime, projectionFamilyId: desiredFamily },
          { force: desiredComponent !== committedComponent }
        )
      );
    };
    document.addEventListener(PREFERRED_ADAPTER_EVENT, onAdapterChange);
    initCleanups.push(() => document.removeEventListener(PREFERRED_ADAPTER_EVENT, onAdapterChange));
    const stopThemes = (['shadcn', 'brutalist', 'duostrap'] as const).map((family) => {
      const stop = watchProjectionThemeSurfaceStyle(family, root, (theme) => {
        if (destroyed || family !== activeFamily) return;
        // All participants share the page's theme input. Nested language/social
        // mounts inherit a retained Surface's explicit old theme until this
        // transaction finishes, so they must never become theme sources.
        for (const candidate of activeCandidates) candidate.setThemeSurfaceStyle(theme);
      });
      initCleanups.push(stop);
      return stop;
    });
    let destroyPromise: Promise<void> | undefined;
    const destroy = () =>
      (destroyPromise ??= (async () => {
        destroyed = true;
        pendingRuntimePreference = undefined;
        epoch++;
        typographyEpoch++;
        observer.disconnect();
        for (const media of typographyMedia)
          media.removeEventListener('change', onTypographyChange);
        typography.destroy();
        disclosure?.destroy();
        for (const stop of stopThemes) stop();
        document.removeEventListener(PREFERRED_ADAPTER_EVENT, onAdapterChange);
        document.removeEventListener('astro:before-swap', onBeforeSwap);
        activeCandidates = [];
        activeTypography = undefined;
        await controller.destroy();
        await Promise.allSettled(Array.from(pendingRollbacks, (flush) => flush()));
        await demo?.destroy();
        await typographyRefresh;
        staged.clear();
        for (const group of groups) group.fallback.hidden = false;
        delete ownedRoot.__homepageRuntime__;
      })());
    const onBeforeSwap = () => {
      void destroy();
    };
    const onTypographyChange = () => {
      const snapshot = controller.getSnapshot();
      if (
        destroyed ||
        typographyRefresh ||
        snapshot.phase !== 'ready' ||
        !typography.needsRefresh()
      )
        return;
      const candidates = activeCandidates;
      const previous = activeTypography;
      if (!previous) return;
      const index = candidates.indexOf(previous);
      if (index < 0) return;
      const sourceRevision = typography.getSourceRevision();
      if (sourceRevision === failedTypographyRevision) return;
      const refreshEpoch = ++typographyEpoch;
      typographyRefresh = (async () => {
        let candidate: Awaited<ReturnType<typeof typography.materialize>> | undefined;
        let recheck = false;
        try {
          candidate = await typography.materialize(snapshot);
          const current = controller.getSnapshot();
          if (
            destroyed ||
            refreshEpoch !== typographyEpoch ||
            current.phase !== 'ready' ||
            current.generation !== snapshot.generation ||
            activeCandidates !== candidates ||
            activeTypography !== previous ||
            sourceRevision !== typography.getSourceRevision()
          ) {
            recheck = true;
            return;
          }
          candidate.setThemeSurfaceStyle(resolveProjectionThemeSurfaceStyle(activeFamily, root));
          try {
            candidate.activate();
          } catch (error) {
            previous.activate();
            throw error;
          }
          // The page candidate owns this same array. Its rollback, theme updates
          // and eventual disposal therefore retain the latest passive batch.
          // Interactive participants and the page snapshot never change here.
          candidates[index] = candidate;
          activeTypography = candidate;
          failedTypographyRevision = undefined;
          candidate = undefined;
          recheck = true;
          try {
            await previous.dispose();
          } catch (error) {
            console.error('[HomepageRuntime] failed to retire previous typography batch.', error);
          }
        } catch (error) {
          if (!destroyed && refreshEpoch === typographyEpoch) {
            failedTypographyRevision = sourceRevision;
            recheck = sourceRevision !== typography.getSourceRevision();
            console.error('[HomepageRuntime] retained previous typography batch.', error);
          }
        } finally {
          try {
            await candidate?.dispose();
          } catch (error) {
            console.error('[HomepageRuntime] failed to dispose prepared typography batch.', error);
          } finally {
            typographyRefresh = undefined;
            // Source/viewport changes made during preparation need one more pass.
            if (recheck) onTypographyChange();
          }
        }
      })();
    };
    const typographyMedia = document.defaultView
      ? SITE_TYPOGRAPHY_MEDIA_QUERIES.map((query) => document.defaultView!.matchMedia(query))
      : [];
    for (const media of typographyMedia) {
      media.addEventListener('change', onTypographyChange);
      initCleanups.push(() => media.removeEventListener('change', onTypographyChange));
    }
    const observer = new MutationObserver(() => {
      if (!root.isConnected) void destroy();
      else onTypographyChange();
    });
    // HTML language can be inherited from the document element as well as an
    // authored subtree. Keep the passive Text recipe in step with native :lang.
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-site-typography', 'lang'],
    });
    initCleanups.push(() => observer.disconnect());
    document.addEventListener('astro:before-swap', onBeforeSwap);
    initCleanups.push(() => document.removeEventListener('astro:before-swap', onBeforeSwap));
    ownedRoot.__homepageRuntime__ = { destroy, getSnapshot: () => controller.getSnapshot() };
    observe(controller.start());
    return ownedRoot.__homepageRuntime__;
  } catch (error) {
    for (const cleanup of initCleanups.reverse()) {
      try {
        cleanup();
      } catch {
        // Preserve the original initialization failure.
      }
    }
    throw error;
  }
}
