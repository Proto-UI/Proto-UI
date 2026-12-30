import {
  isWebFocusTargetActive,
  projectWebFocusable as projectFocusable,
} from '@proto.ui/adapter-base';
import type { FocusEntryConfig } from '@proto.ui/core';
import {
  composedParentElement,
  hasPotentialScopeDescendant,
  hasWebComponentScopeDescendant,
  logicalSlotNodes,
  sampleWebComponentScopeTargets,
} from '../focus-scope-targets';
import { isWebComponentNativeFocusCandidate as isNativelyFocusable } from '../native-focus-candidate';
import {
  getWebComponentPortalProjectionForOrigin,
  isWebComponentPortaled,
  isWebComponentPortalTargetOwnedBy,
} from '../portal-mount';
import {
  ENTRY_STYLESHEET_ATTRS,
  XHTML_NS,
  animationAffectsEntryEligibility,
  bumpEntryStyleEpoch,
  collectEntryStyleDependencies,
  invalidatesEntryRadioGroup,
  invalidatesEntryStyles,
  isPaintOnlyStyleChange,
  isEntryStylesheetElement,
  listenToEntryEvents,
  propertyAffectsEntryEligibility,
} from './focus-entry-selector';
import { watchEntryStyleInvalidation, watchLateAttachShadow } from './focus-entry-window-watches';

export { projectFocusable };

export function resolveFocusEntryTarget(
  container: HTMLElement,
  config: { strategy: 'self' | 'descendant-first'; fallback: 'self' | 'none' }
): HTMLElement | null {
  if (config.strategy === 'descendant-first') {
    const descendant = sampleWebComponentScopeTargets(
      container,
      isNativelyFocusable,
      'next',
      undefined,
      undefined,
      true
    ).targets.find((target) => target !== container);
    if (descendant) return descendant;
  }

  if (config.fallback === 'self') return container;
  return null;
}

export function createWebComponentFocusEntryObserver() {
  let entryObserver: MutationObserver | null = null;
  let entryImageObserver: MutationObserver | null = null;
  let entryExternalStyleObserver: MutationObserver | null = null;
  let entryRadioGroupObserver: MutationObserver | null = null;
  let entryResizeObserver: ResizeObserver | null = null;
  let stopEntryRadioStateWatch: (() => void) | null = null;
  let stopEntryImageStateWatch: (() => void) | null = null;
  let stopEntryAttachShadowWatch: (() => void) | null = null;
  let entryStyleWatch: ReturnType<typeof watchEntryStyleInvalidation> = null;
  let stopEntryMotionWatch: (() => void) | null = null;
  let stopEntrySlotWatch: (() => void) | null = null;
  let stopEntryUpgradeWatch: (() => void) | null = null;
  let entryObserverGeneration = 0;

  const disconnectEntryTreeObservers = () => {
    entryObserver?.disconnect();
    entryImageObserver?.disconnect();
    entryExternalStyleObserver?.disconnect();
    entryRadioGroupObserver?.disconnect();
    entryResizeObserver?.disconnect();
    stopEntryRadioStateWatch?.();
    stopEntryImageStateWatch?.();
    stopEntrySlotWatch?.();
    stopEntryMotionWatch?.();
    stopEntryRadioStateWatch =
      stopEntryImageStateWatch =
      stopEntrySlotWatch =
      stopEntryMotionWatch =
        null;
  };

  const stop = () => {
    entryObserverGeneration += 1;
    disconnectEntryTreeObservers();
    entryObserver =
      entryImageObserver =
      entryExternalStyleObserver =
      entryRadioGroupObserver =
        null;
    entryResizeObserver = null;
    stopEntryAttachShadowWatch?.();
    entryStyleWatch?.dispose();
    entryStyleWatch = null;
    stopEntryUpgradeWatch?.();
    stopEntryAttachShadowWatch = stopEntryUpgradeWatch = null;
  };

  const setEntryFocusable = (target: HTMLElement, config: FocusEntryConfig, enabled: boolean) => {
    stop();
    if (!enabled) {
      projectFocusable(target, false);
      return;
    }

    const observerGeneration = entryObserverGeneration;
    const isCurrentEntryObservation = () =>
      entryObserverGeneration === observerGeneration && entryObserver !== null;
    let projectedTargetTabIndex = target.getAttribute('tabindex');
    const projectEntry = () => {
      // A host selected as the substituted Tab stop must remain a valid
      // focus target for the duration of that focus. Once focus leaves,
      // the ordinary descendant-first result is restored immediately.
      const usesSelf =
        isWebFocusTargetActive(target) ||
        (config.fallback === 'self' &&
          (config.strategy === 'self' ||
            !hasWebComponentScopeDescendant(target, isNativelyFocusable)));
      projectFocusable(target, usesSelf);
      projectedTargetTabIndex = target.getAttribute('tabindex');
    };
    const projectCurrent = () => {
      if (isCurrentEntryObservation()) projectEntry();
    };
    projectEntry();
    // Entry policy can be projected before descendant custom elements
    // restore their tabindex on reveal. Track the same DOM inputs used
    // by the resolver, without requesting focus or manufacturing facts.
    const Observer = target.ownerDocument.defaultView?.MutationObserver;
    if (config.strategy === 'descendant-first' && Observer) {
      const view = target.ownerDocument.defaultView;
      const Resize = view?.ResizeObserver;
      if (Resize) entryResizeObserver = new Resize(projectCurrent);
      // The late-attach watch below is installed once but must always
      // consult the currently observed region, so the root set lives
      // outside observeTree() and is refreshed on every resample
      // instead of being captured from the first scan.
      const observedRoots = new Set<Node>();
      let entryRelationalSubjects = new Set<Element>();
      let observeLocalSelectorInputs = false;
      let hasExternalStyleInputs = false;
      let selectsInlineStyle = true;
      let dormant = false;
      let pendingEntryRefresh: boolean | undefined;
      const scheduleEntrySample = (refresh: boolean) => {
        if (pendingEntryRefresh !== undefined) {
          pendingEntryRefresh ||= refresh;
          return;
        }
        pendingEntryRefresh = refresh;
        // Other observers can still write in this delivery. Sample
        // their final DOM together before the next rendering step.
        queueMicrotask(() => {
          const rebuild = pendingEntryRefresh;
          pendingEntryRefresh = undefined;
          if (!isCurrentEntryObservation()) return;
          if (rebuild) refreshTree();
          else projectEntry();
        });
      };
      const belongsToObservedEntryTree = (node: Node) => {
        for (const root of observedRoots) {
          if (root === node || root.contains(node)) return true;
        }
        return false;
      };
      const pendingUpgrades = new Map<string, [(() => void) | null]>();
      stopEntryUpgradeWatch = () => {
        for (const subscription of pendingUpgrades.values()) subscription[0] = null;
        pendingUpgrades.clear();
      };
      const observeTree = () => {
        if (!isCurrentEntryObservation()) return;
        disconnectEntryTreeObservers();
        // Native inert ancestry already makes this entry unavailable to
        // the resolver. Framework staging and modal backgrounds can
        // mutate extensively while inert; none of those descendants or
        // stylesheet rules can make this region eligible. Retain only
        // the live composed chain until its native barrier is removed.
        const ancestors: Element[] = [];
        for (
          let ancestor: Element | null = target;
          ancestor;
          ancestor = composedParentElement(ancestor)
        )
          ancestors.push(ancestor);
        dormant = ancestors.some((ancestor) => ancestor.hasAttribute('inert'));
        if (dormant) {
          observedRoots.clear();
          entryRelationalSubjects.clear();
          observeLocalSelectorInputs = false;
          hasExternalStyleInputs = false;
          entryStyleWatch?.dispose();
          entryStyleWatch = null;
          stopEntryAttachShadowWatch?.();
          stopEntryAttachShadowWatch = null;
          stopEntryUpgradeWatch?.();
          const parents = new Set<Node>();
          const slotRoots = new Set<EventTarget>();
          for (const ancestor of ancestors) {
            observedRoots.add(ancestor);
            // A slotted node's physical parent can differ from the
            // composed one. Observe both movement and reassignment.
            const parent = ancestor.parentNode;
            if (parent) parents.add(parent);
            if (parent?.nodeType === 11) slotRoots.add(parent);
            if (ancestor.parentElement?.shadowRoot)
              slotRoots.add(ancestor.parentElement.shadowRoot);
          }
          for (const ancestor of observedRoots) {
            entryObserver?.observe(ancestor, {
              attributeFilter: ['inert', 'slot', 'name'],
              attributeOldValue: true,
              childList: parents.delete(ancestor),
            });
          }
          for (const parent of parents) entryObserver?.observe(parent, { childList: true });
          stopEntrySlotWatch = listenToEntryEvents(slotRoots, ['slotchange'], refreshTree);
          return;
        }
        if (view && !entryStyleWatch)
          entryStyleWatch = watchEntryStyleInvalidation(view, (inlineOnly) => {
            // DOM and stylesheet invalidation can share one observer
            // checkpoint. Keep the graph rebuild coalesced.
            if (!inlineOnly) scheduleEntrySample(true);
            else projectCurrent();
          });
        let hasArea = false;
        const externalSlots = new Set<HTMLSlotElement>();
        const radioTrees = new Set<Document | ShadowRoot>();
        const mediaRoots = new Set<Document | ShadowRoot>([target.ownerDocument]);
        const radioNames = new Set<string>();
        const radioFormIds = new Set<string>();
        const options: MutationObserverInit = {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
          attributeOldValue: true,
          attributeFilter: [
            'tabindex',
            'disabled',
            'aria-disabled',
            'hidden',
            'inert',
            'aria-hidden',
            'href',
            'contenteditable',
            'controls',
            'type',
            'open',
            'usemap',
            'src',
            'srcset',
            'slot',
            'name',
            'form',
            'checked',
            // Reflected constraint/default attributes can change
            // :required, :read-only, validity and placeholder styling
            // without input/change events or a resize.
            'required',
            'readonly',
            'min',
            'max',
            'step',
            'minlength',
            'maxlength',
            'pattern',
            'multiple',
            'value',
            'placeholder',
            'id',
            'class',
            'style',
          ],
        };
        // attachShadow() itself produces no light-tree record, so a
        // descendant custom element that upgrades (or otherwise attaches
        // an open root) after observation starts would keep the host
        // fallback forever. Upgrade notifications are the bounded
        // readiness signal: resample once per newly defined name.
        const registry = target.ownerDocument.defaultView?.customElements;
        const watchUpgrade = (element: Element, includeBuiltIn = false) => {
          const name = element.localName.includes('-')
            ? element.localName
            : includeBuiltIn
              ? element.getAttribute('is')
              : null;
          if (!registry || !name?.includes('-') || pendingUpgrades.has(name) || registry.get(name))
            return;
          const subscription: [() => void] = [
            () => {
              pendingUpgrades.delete(name);
              refreshTree();
            },
          ];
          pendingUpgrades.set(name, subscription);
          registry.whenDefined(name).then(
            () => subscription.pop()?.(),
            () => subscription.pop()
          );
        };
        observedRoots.clear();
        const observe = (root: HTMLElement | ShadowRoot) => {
          if (observedRoots.has(root)) return;
          observedRoots.add(root);
          const element = root.nodeType === 1 ? (root as HTMLElement) : null;
          if (root.nodeType === 11) mediaRoots.add(root as ShadowRoot);
          entryObserver?.observe(root, options);
          if (element) entryResizeObserver?.observe(element);
          hasArea ||= element?.localName === 'area' || !!root.querySelector('area');
          const slots = [...root.querySelectorAll<HTMLSlotElement>('slot')];
          if (element?.localName === 'slot') slots.push(element as HTMLSlotElement);
          for (const slot of slots) {
            if (slot.namespaceURI !== XHTML_NS) continue;
            externalSlots.add(slot);
            // Reuse the resolver's exact logical assignment, including
            // owned projections and the first same-name slot. Observe
            // assigned branches before proving a static rule unrelated.
            for (const node of logicalSlotNodes(slot))
              if (node.nodeType === 1) observe(node as HTMLElement);
          }
          // A portal stays logically beneath its origin marker while its
          // physical projection lives elsewhere (normally document.body).
          // Follow those markers so eligibility mutations in the moved
          // branch participate in the same refreshable observation graph.
          const originWalker = target.ownerDocument.createTreeWalker(
            root,
            view!.NodeFilter.SHOW_COMMENT
          );
          let originMarker: Node | null;
          while ((originMarker = originWalker.nextNode())) {
            const projection = getWebComponentPortalProjectionForOrigin(originMarker);
            if (projection) observe(projection);
          }
          // Radio-group ownership never crosses a Document/ShadowRoot
          // boundary. Observe only trees containing a relevant named
          // radio instead of every document hosting a Focus Entry.
          const radios = [...root.querySelectorAll<HTMLInputElement>('input[type="radio"][name]')];
          if (element?.matches('input[type="radio"][name]'))
            radios.push(element as HTMLInputElement);
          for (const radio of radios) {
            radioNames.add(radio.name);
            const formId = radio.getAttribute('form') || radio.form?.id;
            if (formId) radioFormIds.add(formId);
            const tree = radio.getRootNode();
            if (tree.nodeType === 9 || (tree.nodeType === 11 && !!(tree as ShadowRoot).host))
              radioTrees.add(tree as Document | ShadowRoot);
          }
          if (element?.shadowRoot) observe(element.shadowRoot);
          for (const descendant of root.querySelectorAll<HTMLElement>('*')) {
            entryResizeObserver?.observe(descendant);
            if (descendant.shadowRoot) observe(descendant.shadowRoot);
            else watchUpgrade(descendant);
          }
        };
        observe(target);
        const hasSlottedEntryContent = externalSlots.size > 0;
        // Named radio peers and image-map images can depend on inline
        // style outside the entry's observed DOM, including ancestors.
        hasExternalStyleInputs = hasArea || radioTrees.size > 0;
        entryStyleWatch?.observeInline(hasExternalStyleInputs);
        entryExternalStyleObserver ??= new Observer((records) => {
          if (!isCurrentEntryObservation()) return;
          let needsSample = false;
          for (const record of records) {
            // Keep each record's old value so an A -> B -> A delivery
            // still invalidates the entry.
            if (
              record.type === 'attributes' &&
              record.oldValue ===
                (record.target as Element).getAttributeNS(
                  record.attributeNamespace,
                  record.attributeName!
                )
            )
              continue;
            if (!selectsInlineStyle && isPaintOnlyStyleChange(record)) continue;
            const inEntryTree = belongsToObservedEntryTree(record.target);
            // Rebuilding a narrowed subject graph takes priority over
            // sampling, even if an external record arrived first.
            if (inEntryTree && observeLocalSelectorInputs) {
              if (records.some(invalidatesEntryStyles)) bumpEntryStyleEpoch(view!);
              scheduleEntrySample(true);
              return;
            }
            needsSample ||= !inEntryTree || invalidatesEntryStyles(record);
            if (needsSample) continue;
            for (const subject of entryRelationalSubjects) {
              if (!subject.contains(record.target)) continue;
              needsSample = true;
              break;
            }
          }
          if (needsSample) {
            if (records.some(invalidatesEntryStyles)) bumpEntryStyleEpoch(view!);
            scheduleEntrySample(false);
          }
        });
        // The entry region can itself be slotted or nested below
        // selector-bearing ancestors outside its owned subtree. Their
        // Arbitrary author attributes can participate in descendant
        // selectors, so observe every attribute on only this bounded
        // composed chain instead of guessing a global allowlist.
        const externalAncestors = ancestors.slice(1);
        const externalStyleRoots = new Set<ShadowRoot>();
        const motionTargets = new Set(ancestors);
        const shadowAnimationTargets = new Set<EventTarget>(
          [...observedRoots].filter((root) => root.nodeType === 11)
        );
        // Owned portals retain logical ancestry while their stylesheet
        // scope follows the physical projection's containing root.
        for (const root of observedRoots) {
          const physicalRoot = root.getRootNode();
          if (
            physicalRoot.nodeType === 11 &&
            !!(physicalRoot as ShadowRoot).host &&
            !observedRoots.has(physicalRoot)
          ) {
            externalStyleRoots.add(physicalRoot as ShadowRoot);
            mediaRoots.add(physicalRoot as ShadowRoot);
          }
        }
        for (const externalAncestor of externalAncestors) {
          // Container-query eligibility can change solely because a
          // composed ancestor crosses a size threshold. Reuse the
          // view-epoch observer over this already bounded chain.
          entryResizeObserver?.observe(externalAncestor);
          entryObserver?.observe(externalAncestor, {
            attributes: true,
            attributeOldValue: true,
          });
          const externalRoot = externalAncestor.getRootNode();
          if (
            externalRoot.nodeType === 11 &&
            !!(externalRoot as ShadowRoot).host &&
            !observedRoots.has(externalRoot)
          ) {
            externalStyleRoots.add(externalRoot as ShadowRoot);
            mediaRoots.add(externalRoot as ShadowRoot);
          }
          if (externalAncestor.namespaceURI === XHTML_NS && externalAncestor.localName === 'slot')
            externalSlots.add(externalAncestor as HTMLSlotElement);
        }
        const [
          mediaQueries,
          relationalDependency,
          siblingSubjects,
          relationalSubjects,
          positionParents,
          filteredPositionParents,
          hasInputStateStyleDependency,
          observesArbitraryEntryAttributes,
          selectorsReadInlineStyle,
        ] =
          // CSS can change eligibility, but cannot create a native Tab
          // candidate in a decorative-only subtree. Keep the DOM,
          // upgrade, late-root and portal watches live; their ordinary
          // rebuild restores the current CSS graph when one appears.
          // Slotted content, image maps and radio peers can depend on
          // state outside this bounded subtree, so retain their full
          // dependency scan even when the current sample is empty.
          hasExternalStyleInputs || hasSlottedEntryContent || hasPotentialScopeDescendant(target)
            ? collectEntryStyleDependencies(
                view!,
                mediaRoots,
                target,
                externalAncestors,
                !!entryResizeObserver && !hasExternalStyleInputs,
                observedRoots,
                !hasExternalStyleInputs
              )
            : ([
                [],
                0,
                new Set<Element>(),
                new Set<Element>(),
                new Set<Node>(),
                new Map<Element | ShadowRoot, boolean>(),
                false,
                false,
                false,
              ] as const);
        selectsInlineStyle = selectorsReadInlineStyle;
        observeLocalSelectorInputs = observesArbitraryEntryAttributes;
        entryRelationalSubjects = relationalSubjects;
        for (const parent of positionParents) {
          const filtered = filteredPositionParents.has(parent as Element | ShadowRoot);
          if (filtered || !belongsToObservedEntryTree(parent))
            entryObserver?.observe(
              parent,
              filtered && observedRoots.has(parent)
                ? { ...options, attributeFilter: undefined }
                : { childList: true, attributes: true, attributeOldValue: true }
            );
        }
        // A filtered position can be gated by selectors above its
        // parent, including the physical chain of an owned portal.
        const filteredPositionAncestors = new Set<Element>();
        for (const parent of filteredPositionParents.keys()) {
          let followsPortal =
            parent.nodeType === 1 && isWebComponentPortaled(parent as HTMLElement);
          for (
            let ancestor = parent.parentElement;
            ancestor && (followsPortal || belongsToObservedEntryTree(ancestor));
            ancestor = ancestor.parentElement
          ) {
            if (filteredPositionAncestors.has(ancestor)) break;
            filteredPositionAncestors.add(ancestor);
            followsPortal ||= isWebComponentPortaled(ancestor as HTMLElement);
            if (!filteredPositionParents.has(ancestor))
              entryObserver?.observe(
                ancestor,
                observedRoots.has(ancestor)
                  ? { ...options, attributeFilter: undefined }
                  : { attributes: true, attributeOldValue: true }
              );
          }
        }
        const externalStyleOptions = {
          childList: true,
          subtree: true,
          attributes: true,
          attributeOldValue: true,
        };
        if (observeLocalSelectorInputs)
          for (const root of observedRoots)
            entryExternalStyleObserver.observe(root, externalStyleOptions);
        for (const subject of entryRelationalSubjects)
          entryExternalStyleObserver.observe(subject, externalStyleOptions);
        const siblingStateTargets = new Set<EventTarget>();
        const observeSibling = (sibling: Element) => {
          if (siblingStateTargets.has(sibling)) return;
          siblingStateTargets.add(sibling);
          entryObserver?.observe(sibling, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeOldValue: true,
          });
        };
        // The positional subject can also change its own membership,
        // including through attributes outside the entry allowlist.
        for (const [parent, watchesDefinition] of filteredPositionParents) {
          for (const sibling of parent.children) {
            observeSibling(sibling);
            if (!watchesDefinition) continue;
            watchUpgrade(sibling, true);
            for (const descendant of sibling.querySelectorAll('*')) watchUpgrade(descendant, true);
          }
        }
        for (const subject of siblingSubjects) {
          if (subject.parentNode && !positionParents.has(subject.parentNode))
            entryObserver?.observe(subject.parentNode, {
              childList: true,
            });
          let sibling = subject.previousElementSibling;
          while (sibling) {
            observeSibling(sibling);
            sibling = sibling.previousElementSibling;
          }
        }
        if (relationalDependency === 1) {
          for (const ancestor of externalAncestors) {
            if (
              ancestor === target.ownerDocument.body ||
              ancestor === target.ownerDocument.documentElement
            )
              continue;
            entryExternalStyleObserver.observe(ancestor, externalStyleOptions);
          }
        }
        if (relationalDependency === 2) {
          entryExternalStyleObserver.observe(
            target.ownerDocument.documentElement,
            externalStyleOptions
          );
        }
        const stopEntryResizeEvents = listenToEntryEvents([view!], ['resize'], projectCurrent);
        // A form change bubbles through Window too. Only media query
        // changes are environmental invalidations for every entry.
        const stopEntryMediaEvents = listenToEntryEvents(mediaQueries, ['change'], projectCurrent);
        const onFormReset = (event: Event) => {
          const form = event.composedPath()[0];
          if (!(form instanceof view!.HTMLFormElement)) return;
          const filteredParents = [...filteredPositionParents.keys()];
          if (
            [...form.elements].some(
              (control) =>
                belongsToObservedEntryTree(control) ||
                filteredParents.some((parent) => parent.contains(control))
            )
          )
            queueMicrotask(projectCurrent);
        };
        const stopFormResetEvents = listenToEntryEvents(
          new Set<EventTarget>([target.ownerDocument, target.getRootNode(), ...observedRoots]),
          ['reset'],
          onFormReset
        );
        const stopSiblingStateEvents = listenToEntryEvents(
          siblingStateTargets,
          ['toggle'],
          projectCurrent
        );
        // Keyboard modality can change :focus-visible matching on an
        // already-focused external selector subject without focus or DOM
        // mutation. Capture keydown so fallback projection is current
        // before the browser performs substituted Tab traversal.
        let keyboardTraversalPending = false;
        let keyboardTraversalTimer = 0;
        const onKeyboardModality = (event: Event) => {
          const key = event as KeyboardEvent;
          if (key.key === 'Tab' && !key.altKey && !key.ctrlKey && !key.metaKey) {
            keyboardTraversalPending = true;
            if (keyboardTraversalTimer) view!.clearTimeout(keyboardTraversalTimer);
            keyboardTraversalTimer = view!.setTimeout(() => {
              keyboardTraversalTimer = 0;
              keyboardTraversalPending = false;
              projectCurrent();
            });
          }
          projectCurrent();
        };
        const stopKeyboardModalityEvents = listenToEntryEvents(
          [target.ownerDocument],
          ['keydown'],
          onKeyboardModality
        );
        const projectionEvents = [
          'transitionstart',
          'transitionend',
          'transitioncancel',
          'animationstart',
          'animationend',
          'animationcancel',
          'toggle',
          'input',
          'change',
          'pointerover',
          'pointerout',
          'focusin',
          'focusout',
        ];
        const eligibilityAnimations = new Set<Animation>();
        let eligibilityAnimationFrame = 0;
        const sampleEligibilityAnimations = () => {
          eligibilityAnimationFrame = 0;
          for (const animation of eligibilityAnimations) {
            if (animation.playState === 'finished' || animation.playState === 'idle')
              eligibilityAnimations.delete(animation);
          }
          if (!eligibilityAnimations.size || !isCurrentEntryObservation()) return;
          projectCurrent();
          eligibilityAnimationFrame = view!.requestAnimationFrame(sampleEligibilityAnimations);
        };
        const trackEligibilityAnimation = (event: AnimationEvent) => {
          const eventTarget = event.composedPath()[0];
          if (!(eventTarget instanceof view!.Element)) return;
          const animations = eventTarget.getAnimations();
          const named = animations.filter(
            (animation) =>
              (animation as Animation & { animationName?: string }).animationName ===
              event.animationName
          );
          // The animationstart event and the Web Animations list can be
          // observed on adjacent browser checkpoints. If the named CSS
          // animation is not exposed yet, conservatively inspect every
          // animation on the event target.
          for (const animation of named.length ? named : animations) {
            if (animationAffectsEntryEligibility(animation)) eligibilityAnimations.add(animation);
          }
          if (eligibilityAnimations.size && !eligibilityAnimationFrame)
            eligibilityAnimationFrame = view!.requestAnimationFrame(sampleEligibilityAnimations);
        };
        let seen: { event: Event; first: EventTarget | null } | null = null;
        const onProjectionEvent = (event: Event) => {
          // Every ancestor is listened to, so one dispatch comes by once for each of them.
          if (seen?.event === event && seen.first !== event.currentTarget) return;
          seen = { event, first: event.currentTarget };
          // Keep the substituted fallback stable while the browser is
          // consuming the same Tab default action. The subsequent task
          // resamples after focus-visible/focus state settles.
          if (keyboardTraversalPending && (event.type === 'focusin' || event.type === 'focusout'))
            return;
          const transition = event.type.startsWith('transition');
          if (transition) {
            const propertyName = (event as TransitionEvent).propertyName;
            if (!propertyAffectsEntryEligibility(propertyName)) return;
          }
          if (
            transition ||
            ((event.type === 'input' || event.type === 'change') &&
              !hasInputStateStyleDependency &&
              !hasSlottedEntryContent)
          ) {
            const path = event.composedPath();
            const origin = path[0];
            if (event.isTrusted && !hasExternalStyleInputs && origin instanceof view!.Element) {
              let related = path.includes(target) || belongsToObservedEntryTree(origin);
              // Portals and slotted regions can have physical or composed
              // ancestors outside the container. Consult their live paths.
              for (const root of observedRoots) {
                if (related) break;
                if (isWebComponentPortalTargetOwnedBy(root, origin)) {
                  related = true;
                  break;
                }
                let ancestor: Node | null = root;
                while (ancestor) {
                  if (ancestor === origin) {
                    related = true;
                    break;
                  }
                  ancestor =
                    (ancestor as Node & { assignedSlot?: HTMLSlotElement | null }).assignedSlot ??
                    ancestor.parentNode ??
                    (ancestor.nodeType === 11 && 'host' in ancestor
                      ? (ancestor as ShadowRoot).host
                      : null);
                }
              }
              if (!related) return;
            }
          }
          if (event.type === 'animationstart') trackEligibilityAnimation(event as AnimationEvent);
          projectCurrent();
        };
        const stopProjectionEvents = listenToEntryEvents(
          motionTargets,
          projectionEvents,
          onProjectionEvent
        );
        const stopShadowAnimationEvents = listenToEntryEvents(
          shadowAnimationTargets,
          [
            'transitionstart',
            'transitionend',
            'transitioncancel',
            'animationstart',
            'animationend',
            'animationcancel',
          ],
          onProjectionEvent
        );
        const onExternalStyleEvent = (event: Event) => {
          if (isEntryStylesheetElement(event.composedPath()[0] as Node)) refreshTree();
        };
        const stopExternalStyleEvents = listenToEntryEvents(
          externalStyleRoots,
          ['load', 'error'],
          onExternalStyleEvent
        );
        stopEntryMotionWatch = () => {
          if (eligibilityAnimationFrame) view!.cancelAnimationFrame(eligibilityAnimationFrame);
          eligibilityAnimationFrame = 0;
          eligibilityAnimations.clear();
          stopEntryResizeEvents();
          stopEntryMediaEvents();
          stopFormResetEvents();
          stopSiblingStateEvents();
          if (keyboardTraversalTimer) view!.clearTimeout(keyboardTraversalTimer);
          keyboardTraversalTimer = 0;
          keyboardTraversalPending = false;
          stopKeyboardModalityEvents();
          stopProjectionEvents();
          stopShadowAnimationEvents();
          stopExternalStyleEvents();
        };
        if (externalStyleRoots.size > 0) {
          for (const root of externalStyleRoots) {
            entryExternalStyleObserver.observe(root, {
              ...externalStyleOptions,
              characterData: true,
              attributeFilter: ENTRY_STYLESHEET_ATTRS,
            });
          }
        }
        if (externalSlots.size > 0) {
          stopEntrySlotWatch = listenToEntryEvents(externalSlots, ['slotchange'], () =>
            scheduleEntrySample(true)
          );
        }
        // An already-upgraded descendant can still attach an open root
        // later (from a method, timer, or state transition), which is
        // invisible to both DOM mutation records and upgrade watches.
        // While this region is observed, wrap the window's attachShadow
        // with a reference-counted watch that resamples once a late open
        // root lands inside an already-observed root.
        stopEntryAttachShadowWatch ??= watchLateAttachShadow(
          target.ownerDocument.defaultView,
          belongsToObservedEntryTree,
          refreshTree
        );
        // Both entry resolvers consult document-level image-map bindings.
        // Only regions with areas need this extra observation; unrelated
        // document mutations must not resample ordinary entry regions.
        if (hasArea) {
          entryImageObserver ??= new Observer((records) => {
            if (!isCurrentEntryObservation()) return;
            const containsImage = (node: Node) =>
              node.nodeType === 1 &&
              ((node as Element).localName === 'img' || !!(node as Element).querySelector('img'));
            if (
              records.some((record) =>
                record.type === 'childList'
                  ? [...record.addedNodes, ...record.removedNodes].some(containsImage)
                  : containsImage(record.target)
              )
            )
              projectEntry();
          });
          entryImageObserver.observe(target.ownerDocument, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: [
              'usemap',
              'src',
              'srcset',
              'hidden',
              'inert',
              'aria-hidden',
              'open',
              'class',
              'style',
            ],
          });
          for (const image of target.ownerDocument.querySelectorAll('img[usemap]'))
            entryResizeObserver?.observe(image);
          const onImageState = (event: Event) => {
            const image = event.target;
            if (
              isCurrentEntryObservation() &&
              !!image &&
              typeof image === 'object' &&
              (image as Node).nodeType === 1 &&
              (image as Element).localName === 'img' &&
              (image as Element).hasAttribute('usemap')
            )
              projectEntry();
          };
          stopEntryImageStateWatch = listenToEntryEvents(
            [target.ownerDocument],
            ['load', 'error'],
            onImageState
          );
        }
        // Native radio checkedness is property state: a click on a group
        // member outside this entry region, or a form reset, need not
        // produce any MutationObserver record. Observe only the DOM
        // trees that own named radios in the region and re-evaluate
        // after the native state transition has settled.
        if (radioTrees.size > 0) {
          entryRadioGroupObserver = new Observer((records) => {
            if (!isCurrentEntryObservation()) return;
            if (
              records.some(
                (record) =>
                  !belongsToObservedEntryTree(record.target) &&
                  invalidatesEntryRadioGroup(record, radioNames, radioFormIds)
              )
            ) {
              refreshTree();
            }
          });
          for (const tree of radioTrees) {
            entryRadioGroupObserver.observe(tree, {
              subtree: true,
              childList: true,
              attributes: true,
              attributeOldValue: true,
              attributeFilter: ['name', 'form', 'type', 'disabled', 'id'],
            });
          }
          const eventOrigin = (event: Event) => event.composedPath()[0] ?? event.target;
          const onRadioState = (event: Event) => {
            const origin = eventOrigin(event);
            if (
              !origin ||
              typeof origin !== 'object' ||
              (origin as Node).nodeType !== 1 ||
              (origin as Element).namespaceURI !== XHTML_NS
            )
              return;
            const element = origin as HTMLInputElement;
            if (
              event.type === 'change'
                ? element.localName !== 'input' || element.type !== 'radio' || !element.name
                : element.localName !== 'form'
            )
              return;
            queueMicrotask(projectCurrent);
          };
          stopEntryRadioStateWatch = listenToEntryEvents(
            radioTrees,
            ['change', 'reset'],
            onRadioState
          );
        }
      };
      function refreshTree() {
        if (!isCurrentEntryObservation()) return;
        projectEntry();
        observeTree();
      }
      entryObserver = new Observer((records) => {
        if (!isCurrentEntryObservation()) return;
        if (
          records.some((record) => {
            if (record.type !== 'attributes') {
              if (!dormant) return true;
              for (const node of record.addedNodes) if (observedRoots.has(node)) return true;
              for (const node of record.removedNodes) if (observedRoots.has(node)) return true;
              return false;
            }
            const current = (record.target as Element).getAttributeNS(
              record.attributeNamespace,
              record.attributeName!
            );
            // Same-valued writes do not change this selector input.
            // Check each record: a later B -> A in an A -> B -> A batch
            // or an author callback's separate mutation still refreshes.
            if (record.oldValue === current) return false;
            if (!dormant && !selectsInlineStyle && isPaintOnlyStyleChange(record)) return false;
            return (
              record.target !== target ||
              record.attributeNamespace !== null ||
              record.attributeName !== 'tabindex' ||
              current !== projectedTargetTabIndex
            );
          })
        ) {
          // Ignore unchanged attributes and the Adapter's projected target value.
          // A delegated surface can also receive an author/runtime write;
          // a different value must be resampled and restored exactly once.
          // New native descendants can own open roots. A single DOM
          // subtree observation never crosses those boundaries.
          if (records.some(invalidatesEntryStyles)) bumpEntryStyleEpoch(view!);
          scheduleEntrySample(true);
        }
      });
      observeTree();
    }
  };

  return { setEntryFocusable, stop };
}
