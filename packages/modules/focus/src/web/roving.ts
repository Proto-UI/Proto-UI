import { focusElement } from './index.ts';

export type RovingNavigation = 'none' | 'tab' | 'arrow' | 'tab+arrow';
export type RovingOrientation = 'vertical' | 'horizontal' | 'both';
export type RovingEntry = 'first' | 'selected' | 'active' | 'manual';

export interface RovingConfig {
  navigation?: RovingNavigation;
  orientation?: RovingOrientation;
  entry?: RovingEntry;
  loop?: boolean;
  selectOnFocus?: boolean;
}

export interface RovingMemberStatus {
  selected?: boolean;
  active?: boolean;
}

type Member = {
  root: HTMLElement;
  read: () => RovingMemberStatus;
  dispose: () => void;
};

const defaults: Required<RovingConfig> = {
  navigation: 'none',
  orientation: 'both',
  entry: 'first',
  loop: false,
  selectOnFocus: false,
};

function ordered(members: Iterable<Member>): Member[] {
  return [...members].sort((a, b) => {
    if (a.root === b.root) return 0;
    const relation = a.root.compareDocumentPosition(b.root);
    return relation & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
}

function isEligible(member: Member): boolean {
  return (
    member.root.isConnected &&
    !member.root.matches(':disabled,[aria-disabled="true"]') &&
    !member.root.closest('[inert]')
  );
}

function nextIndex(
  index: number,
  length: number,
  delta: number,
  loop: boolean
): number | undefined {
  if (length <= 0) return undefined;
  const next = index + delta;
  if (next >= 0 && next < length) return next;
  return loop ? ((next % length) + length) % length : undefined;
}

export function createFocusRovingProvider() {
  let root: HTMLElement | undefined;
  let config: Required<RovingConfig> = { ...defaults };
  let readConfig: (() => RovingConfig) | undefined;
  let members = new Set<Member>();
  let abort: AbortSignal | undefined;
  let lastFocused: Member | undefined;
  let selecting = false;

  const syncConfig = () => {
    if (readConfig) config = { ...config, ...(readConfig() ?? {}) };
  };

  const resolveTabStop = (eligible: readonly Member[]): Member | undefined => {
    if (!eligible.length) return undefined;
    const focused = eligible.find((member) => member.root.matches(':focus'));
    const tracked = lastFocused && eligible.includes(lastFocused) ? lastFocused : undefined;
    const active = eligible.find((member) => member.read().active);
    const selected = eligible.find((member) => member.read().selected);
    switch (config.entry) {
      case 'manual':
        return focused ?? tracked ?? active ?? selected;
      case 'selected':
        return focused ?? tracked ?? selected ?? active ?? eligible[0];
      case 'active':
        return focused ?? tracked ?? active ?? selected ?? eligible[0];
      case 'first':
      default:
        return focused ?? tracked ?? active ?? eligible[0];
    }
  };

  const refresh = () => {
    if (abort?.aborted) return;
    syncConfig();
    const list = ordered(members);
    const eligible = list.filter(isEligible);
    if (lastFocused && !eligible.includes(lastFocused)) lastFocused = undefined;
    const tabStop = resolveTabStop(eligible);
    for (const member of list) {
      // The attribute, not the `tabIndex` property: a DOM implementation may read
      // `tabIndex = -1` as "no tabindex" and drop the member from every order but
      // the one the provider keeps.
      const tabIndex = member === tabStop ? '0' : '-1';
      if (member.root.getAttribute('tabindex') !== tabIndex)
        member.root.setAttribute('tabindex', tabIndex);
    }
  };

  const maybeSelectOnFocus = (member: Member) => {
    syncConfig();
    if (!config.selectOnFocus || selecting || !isEligible(member) || member.read().selected) return;
    selecting = true;
    try {
      member.root.click();
    } finally {
      selecting = false;
    }
  };

  const focusMember = (member: Member | undefined): boolean => {
    if (!member || !isEligible(member)) return false;
    const wasFocused = member.root.matches(':focus');
    if (!focusElement(member.root, { reason: 'keyboard' })) return false;
    lastFocused = member;
    refresh();
    if (wasFocused || !root?.contains(member.root)) maybeSelectOnFocus(member);
    return true;
  };

  const focusEligibleAt = (eligible: readonly Member[], index: number | undefined): boolean => {
    if (index === undefined || index < 0 || index >= eligible.length) return false;
    return focusMember(eligible[index]);
  };

  const focusFirst = () => {
    syncConfig();
    const eligible = ordered(members).filter(isEligible);
    return focusEligibleAt(eligible, 0);
  };

  const focusLast = () => {
    syncConfig();
    const eligible = ordered(members).filter(isEligible);
    return focusEligibleAt(eligible, eligible.length - 1);
  };

  const focusSelected = () => {
    syncConfig();
    const eligible = ordered(members).filter(isEligible);
    const index = eligible.findIndex((member) => member.read().selected);
    if (index >= 0) return focusEligibleAt(eligible, index);
    return config.entry === 'manual' ? false : focusEligibleAt(eligible, 0);
  };

  const move = (delta: number) => {
    syncConfig();
    const list = ordered(members);
    const eligible = list.filter(isEligible);
    if (!eligible.length) return false;
    let current = eligible.findIndex((member) => member.root.matches(':focus'));
    if (current < 0 && lastFocused) current = eligible.indexOf(lastFocused);
    if (current < 0) {
      const focusedInAll = list.findIndex((member) => member.root.matches(':focus'));
      if (focusedInAll >= 0) {
        const orderedAfter =
          delta > 0
            ? list.slice(focusedInAll + 1).find(isEligible)
            : [...list.slice(0, focusedInAll)].reverse().find(isEligible);
        if (orderedAfter) return focusMember(orderedAfter);
        if (config.loop) return focusEligibleAt(eligible, delta > 0 ? 0 : eligible.length - 1);
        return false;
      }
      current = eligible.findIndex((member) => member.read().active);
    }
    const index =
      current < 0
        ? delta > 0
          ? 0
          : eligible.length - 1
        : nextIndex(current, eligible.length, delta, config.loop);
    return focusEligibleAt(eligible, index);
  };

  const targetMember = (target: HTMLElement): Member | undefined => {
    for (const member of members)
      if (member.root === target || member.root.contains(target)) return member;
    return undefined;
  };

  const onFocusIn = (event: FocusEvent) => {
    if (abort?.aborted) return;
    const member = event.target instanceof HTMLElement ? targetMember(event.target) : undefined;
    if (!member || !members.has(member) || !isEligible(member)) return;
    lastFocused = member;
    refresh();
    maybeSelectOnFocus(member);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    syncConfig();
    if (config.navigation !== 'arrow' && config.navigation !== 'tab+arrow') return;
    const member = event.target instanceof HTMLElement ? targetMember(event.target) : undefined;
    if (!member || !members.has(member)) return;
    const horizontal = config.orientation === 'horizontal' || config.orientation === 'both';
    const vertical = config.orientation === 'vertical' || config.orientation === 'both';
    let handled = event.key === 'Home' ? focusFirst() : event.key === 'End' ? focusLast() : false;
    if (!handled && horizontal && event.key === 'ArrowRight') handled = move(1);
    if (!handled && horizontal && event.key === 'ArrowLeft') handled = move(-1);
    if (!handled && vertical && event.key === 'ArrowDown') handled = move(1);
    if (!handled && vertical && event.key === 'ArrowUp') handled = move(-1);
    if (handled) event.preventDefault();
  };

  return {
    attach(nextRoot: HTMLElement, signal: AbortSignal, read: () => RovingConfig) {
      root = nextRoot;
      abort = signal;
      readConfig = read;
      root.setAttribute('data-pui-focus-roving', '');
      root.addEventListener('keydown', onKeyDown, { signal });
      root.addEventListener('focusin', onFocusIn, { signal });
      signal.addEventListener(
        'abort',
        () => {
          root?.removeEventListener('keydown', onKeyDown);
          root?.removeEventListener('focusin', onFocusIn);
          root?.removeAttribute('data-pui-focus-roving');
          root = undefined;
          readConfig = undefined;
          lastFocused = undefined;
          for (const member of members) member.dispose();
          members = new Set();
        },
        { once: true }
      );
      refresh();
    },
    register(memberRoot: HTMLElement, signal: AbortSignal, read: () => RovingMemberStatus) {
      const provider = memberRoot.closest<HTMLElement>('[data-pui-focus-roving]');
      if (!provider || !memberRoot.isConnected) return;
      const member: Member = { root: memberRoot, read, dispose: () => members.delete(member) };
      members.add(member);
      memberRoot.setAttribute('data-pui-focus-roving-member', '');
      const Observer = memberRoot.ownerDocument?.defaultView?.MutationObserver ?? MutationObserver;
      const observer = new Observer(() => refresh());
      observer.observe(memberRoot, {
        attributes: true,
        attributeFilter: ['disabled', 'aria-disabled', 'inert'],
      });
      const dispose = () => {
        observer.disconnect();
        if (lastFocused === member) lastFocused = undefined;
        members.delete(member);
        memberRoot.removeAttribute('data-pui-focus-roving-member');
        refresh();
      };
      member.dispose = dispose;
      signal.addEventListener('abort', dispose, { once: true });
      refresh();
      // A host may publish the status of a member after it connects: a custom element
      // renders what its owner says once the tree is in the document. Resolve the tab
      // stop again when that commit settles.
      queueMicrotask(refresh);
    },
    refresh,
    focusFirst,
    focusLast,
    focusNext: () => move(1),
    focusPrev: () => move(-1),
    focusSelected,
    configure(patch: RovingConfig) {
      config = { ...config, ...patch };
      refresh();
    },
  };
}

export function createFocusRovingMember() {
  return {
    attach(root: HTMLElement, signal: AbortSignal, read: () => RovingMemberStatus) {
      if (signal.aborted) return;
      const controller = nearestProvider(root);
      if (controller && root.isConnected) {
        controller.register(root, signal, read);
        return;
      }
      // Child refs can attach before the provider in the same host commit.
      // Resolve again once the tree is connected, using the current view's lease.
      queueMicrotask(() => {
        if (!signal.aborted && root.isConnected)
          nearestProvider(root)?.register(root, signal, read);
      });
    },
  };
}

const rovingProviders = new WeakMap<HTMLElement, ReturnType<typeof createFocusRovingProvider>>();

function nearestProvider(root: HTMLElement) {
  const provider = root.closest<HTMLElement>('[data-pui-focus-roving]');
  return provider && rovingProviders.get(provider);
}

export function createRegisteredFocusRovingProvider() {
  const provider = createFocusRovingProvider();
  const attach = provider.attach;
  return {
    ...provider,
    attach(root: HTMLElement, signal: AbortSignal, read: () => RovingConfig) {
      rovingProviders.set(root, provider);
      attach(root, signal, read);
      signal.addEventListener('abort', () => rovingProviders.delete(root), { once: true });
    },
  };
}
