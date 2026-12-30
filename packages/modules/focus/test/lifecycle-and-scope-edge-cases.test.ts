import { describe, expect, it, vi } from 'vitest';
import { CapsVault, SYS_CAP } from '@proto.ui/module-base';
import {
  FocusCenter,
  FOCUS_CENTER,
  isKeyDownSampleConsumed,
  type FocusCenterEntry,
} from '../src/center';
import {
  FOCUS_INSTANCE_TOKEN_CAP,
  FOCUS_REQUEST_FOCUS_CAP,
  FOCUS_ROOT_TARGET_CAP,
  FOCUS_SET_ENTRY_FOCUSABLE_CAP,
  FOCUS_SET_FOCUSABLE_CAP,
  FOCUS_TARGET_READY_CAP,
  type FocusSetEntryFocusable,
} from '../src/caps';
import { createFocusModule } from '../src/create';
import { projectWebFocusable } from '../src/web/entry';

function makeEntry(options: {
  instance: object;
  parent?: object | null;
  scope?: boolean;
  roving?: boolean;
  restore?: 'none' | 'previous';
  getFocused?: () => boolean;
  onFocus?: (id: string) => void;
}): FocusCenterEntry {
  return {
    instance: options.instance,
    getParent: () => options.parent ?? null,
    isFocusable: () => !options.scope && !options.roving,
    isScopeProvider: () => !!options.scope,
    isRovingProvider: () => !!options.roving,
    getFocusableConfig: () => ({ autoFocus: false, disabled: false, navParticipation: 'auto' }),
    getScopeConfig: () => ({
      trap: false,
      loop: false,
      navigation: 'tab',
      orientation: 'vertical',
      entry: 'manual',
      restore: options.restore ?? 'previous',
      entryFallback: 'none',
      emptyPolicy: 'none',
    }),
    getRovingConfig: () => ({
      loop: false,
      navigation: 'none',
      orientation: 'vertical',
      entry: 'first',
      selectOnFocus: false,
    }),
    getFacts: () =>
      ({
        focused: options.getFocused?.() ?? false,
        focusVisible: false,
        focusable: !options.scope && !options.roving,
        rovingActive: false,
      }) as ReturnType<FocusCenterEntry['getFacts']>,
    getRootTarget: () => null,
    requestFocus: () => {
      options.onFocus?.(String((options.instance as { id?: string }).id ?? 'item'));
      return 'applied';
    },
    hasPendingFocus: () => false,
    cancelPendingFocus: () => undefined,
    clearFocus: () => undefined,
    setScopeActive: () => undefined,
    pushWarning: () => undefined,
  };
}

describe('FocusCenter & FocusModule lifecycle edge cases', () => {
  it('preserves captured previous focus owner across redundant scope re-activation', () => {
    const center = new FocusCenter();
    const triggerToken = { id: 'trigger' };
    const scopeToken = { id: 'scope' };
    const insideToken = { id: 'inside' };
    let currentFocus: object | null = triggerToken;
    const restored: string[] = [];

    const trigger = makeEntry({
      instance: triggerToken,
      getFocused: () => currentFocus === triggerToken,
      onFocus: (id) => {
        currentFocus = triggerToken;
        restored.push(id);
      },
    });
    const scope = makeEntry({
      instance: scopeToken,
      scope: true,
      restore: 'previous',
    });
    const inside = makeEntry({
      instance: insideToken,
      parent: scopeToken,
      getFocused: () => currentFocus === insideToken,
      onFocus: () => {
        currentFocus = insideToken;
      },
    });

    for (const entry of [trigger, scope, inside]) center.upsert(entry);

    // 1. Activate scope while outside trigger holds focus -> captures previous = trigger.
    center.activateScope(scope);
    // 2. Focus moves inside scope.
    currentFocus = insideToken;
    // 3. Redundant re-activation while already active must NOT overwrite previous with null.
    center.activateScope(scope);
    // 4. Deactivate restores focus to trigger.
    center.deactivateScope(scope);
    expect(restored).toEqual(['trigger']);
  });

  it('does not re-insert a detached roving provider into active entries on non-deferred focus calls', () => {
    const center = new FocusCenter();
    const outerToken = { id: 'outer' };
    const innerToken = { id: 'inner' };

    const outer = makeEntry({ instance: outerToken, scope: true });
    const inner = makeEntry({
      instance: innerToken,
      parent: outerToken,
      scope: true,
      roving: true,
    });

    center.upsert(outer);
    center.upsert(inner);
    center.activateScope(outer);
    center.activateScope(inner);
    expect((center as any).getTopActiveScope()?.instance).toBe(innerToken);

    center.detach(innerToken);
    expect((center as any).getTopActiveScope()?.instance).toBe(outerToken);

    // Non-deferred roving navigation on detached provider must not resurrect it into entries.
    expect(center.focusInRoving(inner, 'first')).toBe(false);
    expect((center as any).getTopActiveScope()?.instance).toBe(outerToken);
  });

  it('prevents disposing or disposed FocusModule from resurrecting in FOCUS_CENTER or leaking offTargetReady', () => {
    const caps = new CapsVault();
    const token = { id: 'disposing-focus' };
    const offSpy = vi.fn();
    let readyListener: (() => void) | undefined;
    caps.attachBase([
      [
        SYS_CAP,
        {
          execPhase: () => 'setup',
          domain: () => 'setup',
          protoPhase: () => 'setup',
          isDisposed: () => false,
          ensureSetup() {},
          ensureRuntime() {},
          ensureCallback() {},
          ensureNotDisposed() {},
        } as any,
      ],
      [FOCUS_INSTANCE_TOKEN_CAP, token],
      [
        FOCUS_TARGET_READY_CAP,
        (cb: () => void) => {
          readyListener = cb;
          return offSpy;
        },
      ],
    ]);

    const stateHandles = new Map<string, any>();
    const makeBoolState = (name: string, initial: boolean) => {
      let value = initial;
      const handle = {
        get: () => value,
        set: (next: boolean) => {
          value = next;
        },
        setDefault: (next: boolean) => {
          value = next;
        },
        watch: () => () => {},
      };
      stateHandles.set(name, handle);
      return handle;
    };

    const deps = {
      requirePort: (name: string) => {
        if (name === 'state') {
          return {
            watch: () => () => {},
            createObservedHandle: (h: any) => h,
            setDefault: (h: any, next: unknown) => h.setDefault(next),
            set: (h: any, next: unknown) => h.set(next),
          };
        }
        if (name === 'event') {
          return {
            on: () => ({ desc: () => ({}) }),
            onGlobal: () => ({ desc: () => ({}) }),
            getActiveKeyDownSample: () => null,
          };
        }
        throw new Error(`unexpected port ${name}`);
      },
      tryPort: () => undefined,
      requireFacade: (name: string) => {
        if (name === 'state') {
          return {
            bool: (key: string, initial: boolean) => makeBoolState(key, initial),
          };
        }
        throw new Error(`unexpected facade ${name}`);
      },
      tryFacade: () => undefined,
    } as any;

    const mod = createFocusModule({
      init: { prototypeName: 'focus-dispose-test', declarations: [] },
      caps,
      deps,
    });
    const focusable = (mod.facade as any).getFocusable();
    focusable.configure({ disabled: false });
    mod.hooks.onInstancePhase?.('alive');
    mod.hooks.onMountPhase?.('mounted', 1);
    expect((FOCUS_CENTER as any).entries.has(token)).toBe(true);

    // Transition to disposing: immediately unsubscribes offTargetReady and removes from FOCUS_CENTER.
    mod.hooks.onInstancePhase?.('disposing');
    expect(offSpy).toHaveBeenCalledTimes(1);
    expect((FOCUS_CENTER as any).entries.has(token)).toBe(false);

    // Firing caps epoch, readiness callback, or config mutation during/after disposing must NOT resurrect.
    caps.attach([[FOCUS_TARGET_READY_CAP, () => () => {}]]);
    readyListener?.();
    focusable.setDisabled(true);
    expect((FOCUS_CENTER as any).entries.has(token)).toBe(false);

    mod.hooks.onInstancePhase?.('disposed');
    caps.attach([[FOCUS_TARGET_READY_CAP, () => () => {}]]);
    expect((FOCUS_CENTER as any).entries.has(token)).toBe(false);
  });

  function createBareFocusHarness(keySample: () => object | null = () => null) {
    const caps = new CapsVault();
    caps.attachBase([
      [
        SYS_CAP,
        {
          execPhase: () => 'setup',
          domain: () => 'setup',
          protoPhase: () => 'setup',
          isDisposed: () => false,
          ensureSetup() {},
          ensureRuntime() {},
          ensureCallback() {},
          ensureNotDisposed() {},
        } as any,
      ],
    ]);

    const makeBoolState = (initial: boolean) => {
      let value = initial;
      return {
        get: () => value,
        set: (next: boolean) => {
          value = next;
        },
        setDefault: (next: boolean) => {
          value = next;
        },
        watch: () => () => {},
      };
    };

    const deps = {
      requirePort: (name: string) => {
        if (name === 'state') {
          return {
            watch: () => () => {},
            createObservedHandle: (h: any) => h,
            setDefault: (h: any, next: unknown) => h.setDefault(next),
            set: (h: any, next: unknown) => h.set(next),
          };
        }
        if (name === 'event') {
          return {
            on: () => ({ desc: () => ({}) }),
            onGlobal: () => ({ desc: () => ({}) }),
            getActiveKeyDownSample: keySample,
          };
        }
        throw new Error(`unexpected port ${name}`);
      },
      tryPort: () => undefined,
      requireFacade: (name: string) => {
        if (name === 'state') {
          return {
            bool: (_key: string, initial: boolean) => makeBoolState(initial),
          };
        }
        throw new Error(`unexpected facade ${name}`);
      },
      tryFacade: () => undefined,
    } as any;

    return { caps, deps };
  }

  it.each(['entry', 'fallback'])(
    'keeps a self entry tab stop uninterrupted across commits with the %s projector',
    (projector) => {
      const { caps, deps } = createBareFocusHarness();
      const first = document.createElement('div');
      let root = first;
      let ready!: () => void;
      caps.attach([
        [FOCUS_ROOT_TARGET_CAP, () => root],
        [FOCUS_SET_FOCUSABLE_CAP, projectWebFocusable],
        [
          FOCUS_TARGET_READY_CAP,
          (notify: () => void) => {
            ready = notify;
            return () => {};
          },
        ],
      ]);
      if (projector === 'entry') {
        const project: FocusSetEntryFocusable = (target, config, enabled) =>
          projectWebFocusable(target, enabled && config.fallback === 'self');
        caps.attach([[FOCUS_SET_ENTRY_FOCUSABLE_CAP, project]]);
      }
      const mod = createFocusModule({
        init: { prototypeName: 'focus-entry', declarations: [] },
        caps,
        deps,
      });
      const entry = mod.facade.getEntry();
      entry.configure({ strategy: 'descendant-first', fallback: 'self' });
      mod.hooks.onInstancePhase?.('alive');
      mod.hooks.onMountPhase?.('mounted', 1);
      const observer = new MutationObserver(() => {});
      try {
        expect(first.tabIndex).toBe(0);
        // Removing and restoring tabindex in one commit can still drop browser focus.
        observer.observe(first, { attributeFilter: ['tabindex'] });
        mod.hooks.afterRenderCommit?.();
        ready();
        expect(observer.takeRecords()).toHaveLength(0);

        root = document.createElement('div');
        ready();
        expect(first.hasAttribute('tabindex')).toBe(false);
        expect(root.tabIndex).toBe(0);
        entry.setDisabled(true);
        expect(root.hasAttribute('tabindex')).toBe(false);
        entry.setDisabled(false);
        expect(root.tabIndex).toBe(0);
      } finally {
        observer.disconnect();
        mod.hooks.onInstancePhase?.('disposing');
      }
    }
  );

  it('lets a key move on after its render has put focus back on the same part', () => {
    let key: object | null = null;
    const { caps, deps } = createBareFocusHarness(() => key);
    const root = document.createElement('div');
    const request = vi.fn(() => true);
    let ready!: () => void;
    caps.attach([
      [FOCUS_ROOT_TARGET_CAP, () => root],
      [FOCUS_REQUEST_FOCUS_CAP, request],
      [
        FOCUS_TARGET_READY_CAP,
        (notify: () => void) => {
          ready = notify;
          return () => {};
        },
      ],
    ]);
    const mod = createFocusModule({
      init: { prototypeName: 'focus-again', declarations: [] },
      caps,
      deps,
    });
    const part = mod.facade.getFocusable();
    mod.hooks.onInstancePhase?.('alive');
    mod.hooks.onMountPhase?.('mounted', 1);
    try {
      part.focus();
      expect(part.isFocused()).toBe(true);
      key = {};
      request.mockClear();
      ready();
      expect(request).toHaveBeenCalledTimes(1);
      expect(isKeyDownSampleConsumed(key)).toBe(false);
      // Focus that somebody asks for is the one step of this key.
      part.focusSelf();
      expect(isKeyDownSampleConsumed(key)).toBe(true);
    } finally {
      mod.hooks.onInstancePhase?.('disposing');
    }
  });

  it('removes FOCUS_CENTER entries and active scopes on disposing even after caps.resetAttached()', () => {
    const { caps, deps } = createBareFocusHarness();
    const scopeToken = { id: 'attached-scope' };
    const unrelatedToken = { id: 'unrelated-focusable' };
    const unrelatedFocus = vi.fn();
    const unrelated = makeEntry({ instance: unrelatedToken, onFocus: unrelatedFocus });
    caps.attach([[FOCUS_INSTANCE_TOKEN_CAP, scopeToken]]);

    const mod = createFocusModule({
      init: { prototypeName: 'focus-reset-attached-test', declarations: [] },
      caps,
      deps,
    });
    const scope = (mod.facade as any).getScope();
    scope.configure({ trap: true, entry: 'manual' });
    mod.hooks.onInstancePhase?.('alive');
    mod.hooks.onMountPhase?.('mounted', 1);
    scope.activate();

    try {
      expect((FOCUS_CENTER as any).entries.has(scopeToken)).toBe(true);
      expect((FOCUS_CENTER as any).activeScopes.some((r: any) => r.scope === scopeToken)).toBe(
        true
      );

      // Adapter wiring resets attached caps before terminal disposal.
      caps.resetAttached();
      mod.hooks.onInstancePhase?.('disposing');

      expect((FOCUS_CENTER as any).entries.has(scopeToken)).toBe(false);
      expect((FOCUS_CENTER as any).activeScopes.some((r: any) => r.scope === scopeToken)).toBe(
        false
      );

      // Unrelated live focusables must not remain trapped out-of-scope by the disposed scope.
      FOCUS_CENTER.upsert(unrelated);
      expect(FOCUS_CENTER.requestFocus(unrelated)).toBe(true);
      expect(unrelatedFocus).toHaveBeenCalledTimes(1);
    } finally {
      FOCUS_CENTER.remove(scopeToken);
      FOCUS_CENTER.remove(unrelatedToken);
    }
  });

  it('removes prior FOCUS_CENTER tokens on disposing when FOCUS_INSTANCE_TOKEN_CAP is swapped', () => {
    const { caps, deps } = createBareFocusHarness();
    const tokenA = { id: 'swap-token-a' };
    const tokenB = { id: 'swap-token-b' };
    caps.attach([[FOCUS_INSTANCE_TOKEN_CAP, tokenA]]);

    const mod = createFocusModule({
      init: { prototypeName: 'focus-token-swap-test', declarations: [] },
      caps,
      deps,
    });
    const scope = (mod.facade as any).getScope();
    scope.configure({ entry: 'manual' });
    mod.hooks.onInstancePhase?.('alive');
    mod.hooks.onMountPhase?.('mounted', 1);
    scope.activate();

    try {
      expect((FOCUS_CENTER as any).entries.has(tokenA)).toBe(true);
      caps.attach([[FOCUS_INSTANCE_TOKEN_CAP, tokenB]]);
      mod.hooks.onMountPhase?.('mounted', 2);
      expect((FOCUS_CENTER as any).entries.has(tokenB)).toBe(true);

      mod.hooks.onInstancePhase?.('disposing');

      expect((FOCUS_CENTER as any).entries.has(tokenA)).toBe(false);
      expect((FOCUS_CENTER as any).entries.has(tokenB)).toBe(false);
      expect((FOCUS_CENTER as any).activeScopes.some((r: any) => r.scope === tokenA)).toBe(false);
      expect((FOCUS_CENTER as any).activeScopes.some((r: any) => r.scope === tokenB)).toBe(false);
    } finally {
      FOCUS_CENTER.remove(tokenA);
      FOCUS_CENTER.remove(tokenB);
    }
  });

  it('detaches and removes fallback FOCUS_ROOT_TARGET_CAP token even after root target clears to null', () => {
    const { caps, deps } = createBareFocusHarness();
    const rootEl = document.createElement('div');
    let currentRoot: HTMLElement | null = rootEl;
    caps.attach([[FOCUS_ROOT_TARGET_CAP, () => currentRoot]]);

    const mod = createFocusModule({
      init: { prototypeName: 'focus-root-fallback-test', declarations: [] },
      caps,
      deps,
    });
    const roving = (mod.facade as any).getRoving();
    roving.configure({ orientation: 'vertical' });
    mod.hooks.onInstancePhase?.('alive');
    mod.hooks.onMountPhase?.('mounted', 1);

    try {
      expect((FOCUS_CENTER as any).entries.has(rootEl)).toBe(true);

      // Host clears root target before emitting detached / disposing.
      currentRoot = null;
      mod.hooks.onMountPhase?.('detached', 1);
      expect((FOCUS_CENTER as any).entries.has(rootEl)).toBe(false);
      expect((FOCUS_CENTER as any).detachedRovingProviders.has(rootEl)).toBe(true);

      mod.hooks.onInstancePhase?.('disposing');
      expect((FOCUS_CENTER as any).entries.has(rootEl)).toBe(false);
      expect((FOCUS_CENTER as any).detachedRovingProviders.has(rootEl)).toBe(false);
    } finally {
      FOCUS_CENTER.remove(rootEl);
    }
  });
});
