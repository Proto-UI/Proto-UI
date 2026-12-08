import { describe, expect, it, vi } from 'vitest';
import { CapsVault, SYS_CAP } from '@proto.ui/module-base';
import { FocusCenter, FOCUS_CENTER, type FocusCenterEntry } from '../src/center';
import { FOCUS_INSTANCE_TOKEN_CAP, FOCUS_TARGET_READY_CAP } from '../src/caps';
import { createFocusModule } from '../src/create';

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
});
