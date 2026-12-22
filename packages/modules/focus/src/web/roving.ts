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

function nextIndex(index: number, length: number, delta: number, loop: boolean): number | undefined {
  const next = index + delta;
  if (next >= 0 && next < length) return next;
  return loop ? (next + length) % length : undefined;
}

export function createFocusRovingProvider() {
  let root: HTMLElement | undefined;
  let config = { ...defaults };
  let readConfig: (() => RovingConfig) | undefined;
  let members = new Set<Member>();
  let abort: AbortSignal | undefined;

  const refresh = () => {
    if (abort?.aborted) return;
    if (readConfig) config = { ...config, ...(readConfig() ?? {}) };
    const list = ordered(members);
    const eligible = list.filter((member) => !member.root.matches(':disabled,[aria-disabled="true"]'));
    const selected = eligible.find((member) => member.read().selected);
    const active = eligible.find((member) => member.read().active);
    const tabStop = selected ?? active ?? eligible[0];
    for (const member of list) {
      const status = member.read();
      member.root.tabIndex = member === tabStop && !status.selected && !status.active ? 0 : status.selected || status.active ? 0 : -1;
    }
  };

  const focusAt = (index: number | undefined) => {
    const list = ordered(members);
    const member = index === undefined ? undefined : list[index];
    if (!member || !focusElement(member.root, { reason: 'keyboard' })) return false;
    refresh();
    return true;
  };

  const focusFirst = () => focusAt(0);
  const focusLast = () => focusAt(ordered(members).length - 1);
  const focusSelected = () => {
    const list = ordered(members);
    const index = list.findIndex((member) => member.read().selected);
    return focusAt(index < 0 ? undefined : index);
  };
  const move = (delta: number) => {
    const list = ordered(members);
    if (!list.length) return false;
    const current = list.findIndex((member) => member.root.matches(':focus'));
    const index = current < 0 ? (delta > 0 ? 0 : list.length - 1) : nextIndex(current, list.length, delta, config.loop);
    return focusAt(index);
  };
  const onKeyDown = (event: KeyboardEvent) => {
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
  const targetMember = (target: HTMLElement): Member | undefined => {
    for (const member of members) if (member.root === target || member.root.contains(target)) return member;
    return undefined;
  };

  return {
    attach(nextRoot: HTMLElement, signal: AbortSignal, read: () => RovingConfig) {
      root = nextRoot;
      abort = signal;
      readConfig = read;
      root.setAttribute('data-pui-focus-roving', '');
      root.addEventListener('keydown', onKeyDown, { signal });
      signal.addEventListener('abort', () => {
        root?.removeEventListener('keydown', onKeyDown);
        root?.removeAttribute('data-pui-focus-roving');
        root = undefined;
        readConfig = undefined;
        for (const member of members) member.dispose();
        members = new Set();
      }, { once: true });
      refresh();
    },
    register(root: HTMLElement, signal: AbortSignal, read: () => RovingMemberStatus) {
      const provider = root.closest<HTMLElement>('[data-pui-focus-roving]');
      if (!provider || !root.isConnected) return;
      const member: Member = { root, read, dispose: () => members.delete(member) };
      members.add(member);
      root.setAttribute('data-pui-focus-roving-member', '');
      const dispose = () => {
        members.delete(member);
        root.removeAttribute('data-pui-focus-roving-member');
        refresh();
      };
      member.dispose = dispose;
      signal.addEventListener('abort', dispose, { once: true });
      refresh();
    },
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
      const provider = root.closest<HTMLElement>('[data-pui-focus-roving]');
      const controller = provider && rovingProviders.get(provider);
      controller?.register(root, signal, read);
    },
  };
}

const rovingProviders = new WeakMap<HTMLElement, ReturnType<typeof createFocusRovingProvider>>();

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
