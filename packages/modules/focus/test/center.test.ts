import { describe, expect, it } from 'vitest';
import { FocusCenter, type FocusCenterEntry, type FocusRequestOutcome } from '../src/center';

function createEntry(options: {
  instance: object;
  parent?: object | null;
  scope?: boolean;
  roving?: boolean;
  focused?: string[];
  outcomes?: FocusRequestOutcome[];
  requests?: Array<{ reason?: string; preventScroll?: boolean }>;
}): FocusCenterEntry {
  return {
    instance: options.instance,
    getParent: () => options.parent ?? null,
    isFocusable: () => !options.scope && !options.roving,
    isScopeProvider: () => !!options.scope,
    isRovingProvider: () => !!options.roving,
    getFocusableConfig: () =>
      ({ disabled: false, navParticipation: 'auto' }) as ReturnType<
        FocusCenterEntry['getFocusableConfig']
      >,
    getScopeConfig: () =>
      ({ entry: 'manual', emptyPolicy: 'none' }) as ReturnType<FocusCenterEntry['getScopeConfig']>,
    getRovingConfig: () => ({ loop: false }) as ReturnType<FocusCenterEntry['getRovingConfig']>,
    getFacts: () => ({ focused: false }) as ReturnType<FocusCenterEntry['getFacts']>,
    getRootTarget: () => null,
    requestFocus: (request) => {
      options.requests?.push(request ?? {});
      const outcome = options.outcomes?.shift() ?? 'applied';
      if (outcome === 'applied') {
        options.focused?.push(String((options.instance as { id?: string }).id ?? 'item'));
      }
      return outcome;
    },
    hasPendingFocus: () => false,
    cancelPendingFocus: () => undefined,
    clearFocus: () => undefined,
    setScopeActive: () => undefined,
    pushWarning: () => undefined,
  };
}

describe('FocusCenter retained owner entry', () => {
  it('keeps retained members out of the ancestor roving set while their provider view is detached', () => {
    const center = new FocusCenter();
    const root = { id: 'root' };
    const submenu = { id: 'submenu' };
    const focused: string[] = [];
    const outer = createEntry({ instance: root, roving: true });
    const inner = createEntry({ instance: submenu, parent: root, roving: true });
    const current = createEntry({ instance: { id: 'current' }, parent: root, focused });
    const currentFacts = current.getFacts();
    current.getFacts = () => ({ ...currentFacts, focused: true });
    const item = createEntry({ instance: { id: 'inside' }, parent: submenu, focused });
    const next = createEntry({ instance: { id: 'next' }, parent: root, focused });
    for (const entry of [outer, current, inner, item, next]) center.upsert(entry);

    center.detach(submenu);
    center.focusInRoving(outer, 'next', { requireFocusedMember: true });
    expect(focused).toEqual(['next']);

    center.upsert(item);
    center.focusInRoving(outer, 'next', { requireFocusedMember: true });
    expect(focused).toEqual(['next', 'next']);

    center.upsert(inner);
    center.focusInRoving(inner, 'first');
    expect(focused).toEqual(['next', 'next', 'inside']);
  });

  it('skips programmatic-only members for scope traversal without removing roving access', () => {
    const center = new FocusCenter(),
      token = { id: 'scope' },
      focused: string[] = [];
    const scope = createEntry({ instance: token, scope: true, roving: true });
    const inactive = createEntry({ instance: { id: 'inactive' }, parent: token, focused });
    inactive.getFocusableConfig = () => ({
      autoFocus: false,
      disabled: false,
      navParticipation: 'none',
    });
    const current = createEntry({ instance: { id: 'current' }, parent: token, focused });
    center.upsert(scope);
    center.upsert(inactive);
    center.upsert(current);
    center.activateScope(scope);
    center.focusInScope(scope, 'next');
    expect(focused).toEqual(['current']);
    center.focusInRoving(scope, 'first');
    expect(focused).toEqual(['current', 'inactive']);
  });
  it('keeps a deferred roving request when a child view attaches before its provider view', () => {
    // T-FOCUS-ROVING-0001-CASE-DEFERRED-ENTRY
    const center = new FocusCenter();
    const providerToken = { id: 'provider' };
    const focused: string[] = [];
    const provider = createEntry({
      instance: providerToken,
      scope: true,
      roving: true,
    });

    center.remove(providerToken);
    center.activateScope(provider, { reason: 'keyboard' });
    expect(
      center.focusInRoving(provider, 'first', {
        entryRequest: { defer: true, reason: 'keyboard' },
      })
    ).toBe(true);

    center.detach(providerToken);

    center.upsert(
      createEntry({
        instance: { id: 'late-item' },
        parent: providerToken,
        focused,
      })
    );

    expect(focused).toEqual([]);
    center.upsert(provider);

    expect(focused).toEqual(['late-item']);
  });

  it('keeps deferred roving intent until a member focus request is applied', () => {
    // T-FOCUS-ROVING-0001-CASE-DEFERRED-ENTRY
    const center = new FocusCenter();
    const providerToken = { id: 'provider' };
    const firstItemToken = { id: 'first-item' };
    const focused: string[] = [];
    const provider = createEntry({
      instance: providerToken,
      scope: true,
      roving: true,
    });

    center.upsert(provider);
    center.upsert(
      createEntry({
        instance: firstItemToken,
        parent: providerToken,
        focused,
        outcomes: ['pending'],
      })
    );

    expect(
      center.focusInRoving(provider, 'first', {
        entryRequest: { defer: true, reason: 'keyboard' },
      })
    ).toBe(true);
    expect(focused).toEqual([]);

    center.remove(firstItemToken);
    center.upsert(
      createEntry({
        instance: { id: 'replacement-item' },
        parent: providerToken,
        focused,
      })
    );

    expect(focused).toEqual(['replacement-item']);
  });

  it('forwards target focus policies while consuming roving-only entry options', () => {
    const center = new FocusCenter();
    const providerToken = { id: 'provider' };
    const requests: Array<{ reason?: string; preventScroll?: boolean }> = [];
    const provider = createEntry({
      instance: providerToken,
      scope: true,
      roving: true,
    });

    center.upsert(provider);
    center.upsert(
      createEntry({
        instance: { id: 'item' },
        parent: providerToken,
        requests,
      })
    );
    center.focusInRoving(provider, 'first', {
      entryRequest: { defer: true, reason: 'pointer', preventScroll: true },
    });

    expect(requests).toEqual([{ reason: 'pointer', preventScroll: true }]);
  });
});

describe('FocusCenter roving options ownership', () => {
  for (const op of ['first', 'last', 'selected'] as const) {
    for (const field of ['reason', 'preventScroll', 'defer'] as const) {
      it(`${op} does not queue stale entry after ${field} requests a newer target`, () => {
        const center = new FocusCenter();
        const providerToken = {};
        const provider = createEntry({ instance: providerToken, roving: true });
        const focused: string[] = [];
        const newer = createEntry({ instance: { id: 'newer' }, focused });
        center.upsert(provider);
        center.upsert(newer);
        const request = { defer: true, reason: 'keyboard' as const, preventScroll: false };
        let reads = 0;
        Object.defineProperty(request, field, {
          get() {
            reads++;
            center.requestFocus(newer, { reason: 'pointer', preventScroll: true });
            return field === 'reason' ? 'keyboard' : true;
          },
        });
        expect(center.focusInRoving(provider, op, { entryRequest: request })).toBe(false);
        center.upsert(createEntry({ instance: { id: 'late' }, parent: providerToken, focused }));
        expect(reads).toBe(1);
        expect(focused).toEqual(['newer']);
      });
    }
  }

  it('retains the newer empty roving request issued by an options getter', () => {
    const center = new FocusCenter();
    const providerToken = {};
    const provider = createEntry({ instance: providerToken, roving: true });
    const requests: Array<{ reason?: string; preventScroll?: boolean }> = [];
    center.upsert(provider);
    expect(
      center.focusInRoving(provider, 'first', {
        entryRequest: {
          defer: true,
          get reason(): 'keyboard' {
            center.focusInRoving(provider, 'last', {
              entryRequest: { defer: true, reason: 'pointer', preventScroll: true },
            });
            return 'keyboard';
          },
        },
      })
    ).toBe(false);
    center.upsert(createEntry({ instance: {}, parent: providerToken, requests }));
    expect(requests).toEqual([{ reason: 'pointer', preventScroll: true }]);
  });

  it('does not supersede direct native focus reported during the snapshot', () => {
    const center = new FocusCenter();
    const providerToken = {};
    const provider = createEntry({ instance: providerToken, roving: true });
    const focused: string[] = [];
    const newer = createEntry({ instance: {}, focused });
    center.upsert(provider);
    center.upsert(newer);
    expect(
      center.focusInRoving(provider, 'first', {
        entryRequest: {
          defer: true,
          get reason(): 'keyboard' {
            center.noteFocused(newer);
            return 'keyboard';
          },
        },
      })
    ).toBe(false);
    center.upsert(createEntry({ instance: { id: 'late' }, parent: providerToken, focused }));
    expect(focused).toEqual([]);
  });

  it('snapshots a non-reentrant deferred request once and preserves its native options', () => {
    const center = new FocusCenter();
    const providerToken = {};
    const provider = createEntry({ instance: providerToken, roving: true });
    const requests: Array<{ reason?: string; preventScroll?: boolean }> = [];
    let reads = 0;
    const request = {
      defer: true,
      get reason() {
        reads++;
        return 'pointer' as const;
      },
      preventScroll: true,
    };
    center.upsert(provider);
    expect(center.focusInRoving(provider, 'first', { entryRequest: request })).toBe(true);
    request.defer = false;
    request.preventScroll = false;
    center.upsert(createEntry({ instance: {}, parent: providerToken, requests }));
    expect(reads).toBe(1);
    expect(requests).toEqual([{ reason: 'pointer', preventScroll: true }]);
  });

  it('preserves a thrown options error without installing deferred intent', () => {
    const center = new FocusCenter();
    const providerToken = {};
    const provider = createEntry({ instance: providerToken, roving: true });
    const focused: string[] = [];
    const error = new Error('options');
    center.upsert(provider);
    expect(() =>
      center.focusInRoving(provider, 'first', {
        entryRequest: {
          defer: true,
          get reason(): never {
            throw error;
          },
        },
      })
    ).toThrow(error);
    center.upsert(createEntry({ instance: { id: 'late' }, parent: providerToken, focused }));
    expect(focused).toEqual([]);
  });

  it('preserves a newer deferred roving request queued synchronously during requestFocus', () => {
    const center = new FocusCenter();
    const providerToken = { id: 'provider' };
    const provider = createEntry({ instance: providerToken, roving: true });
    const focused: string[] = [];
    const item1Token = { id: 'item1' };
    const item1 = createEntry({ instance: item1Token, parent: providerToken, focused });
    item1.requestFocus = () => {
      focused.push('item1');
      center.remove(item1Token);
      center.focusInRoving(provider, 'last', {
        entryRequest: { defer: true, reason: 'keyboard' },
      });
      return 'applied';
    };
    center.upsert(provider);
    center.upsert(item1);

    center.focusInRoving(provider, 'first');

    const item2 = createEntry({ instance: { id: 'item2' }, parent: providerToken, focused });
    center.upsert(item2);
    expect(focused).toEqual(['item1', 'item2']);
  });

  it('does not let a superseded pending roving request steal focus from a newer request or resurrect a removed provider', () => {
    // (1) Reentrant focus request to another target supersedes outer pending roving intent.
    {
      const center = new FocusCenter();
      const providerToken = { id: 'provider' };
      const provider = createEntry({ instance: providerToken, roving: true });
      const focused: string[] = [];
      const other = createEntry({ instance: { id: 'other' }, focused });
      let ready = false;
      const item1 = createEntry({ instance: { id: 'item1' }, parent: providerToken, focused });
      item1.requestFocus = () => {
        if (!ready) {
          center.requestFocus(other, { reason: 'pointer' });
          return 'pending';
        }
        focused.push('item1');
        return 'applied';
      };
      center.upsert(provider);
      center.upsert(other);
      center.upsert(item1);

      expect(
        center.focusInRoving(provider, 'first', {
          entryRequest: { defer: true, reason: 'keyboard' },
        })
      ).toBe(false);
      ready = true;
      center.upsert(item1);
      expect(focused).toEqual(['other']);
    }

    // (2) Terminal removal of provider during pending request must not resurrect pendingRovingEntries.
    {
      const center = new FocusCenter();
      const providerToken = { id: 'provider' };
      const provider = createEntry({ instance: providerToken, roving: true });
      const focused: string[] = [];
      const item1 = createEntry({ instance: { id: 'item1' }, parent: providerToken, focused });
      item1.requestFocus = () => {
        center.remove(providerToken);
        return 'pending';
      };
      center.upsert(provider);
      center.upsert(item1);

      center.focusInRoving(provider, 'first', {
        entryRequest: { defer: true, reason: 'keyboard' },
      });
      // Re-registering provider later must not replay the removed provider's stale pending request.
      item1.requestFocus = () => {
        focused.push('item1');
        return 'applied';
      };
      center.upsert(provider);
      expect(focused).toEqual([]);
    }
  });

  it('falls back to lastFocusedByScope in focusInScope when current focus is outside scope members', () => {
    const center = new FocusCenter();
    const scopeToken = { id: 'scope' };
    const scope = createEntry({ instance: scopeToken, scope: true });
    const focused: string[] = [];
    let activeId: string | null = null;
    const makeItem = (id: string, parent: object | null) => {
      const entry = createEntry({ instance: { id }, parent, focused });
      entry.getFacts = () =>
        ({ focused: activeId === id }) as ReturnType<FocusCenterEntry['getFacts']>;
      const baseRequest = entry.requestFocus;
      entry.requestFocus = (req, beh) => {
        activeId = id;
        return baseRequest(req, beh);
      };
      return entry;
    };
    const m1 = makeItem('m1', scopeToken);
    const m2 = makeItem('m2', scopeToken);
    const m3 = makeItem('m3', scopeToken);
    const outside = makeItem('outside', null);
    for (const e of [scope, m1, m2, m3, outside]) center.upsert(e);

    center.activateScope(scope, { entry: 'manual' });
    activeId = 'm2';
    center.noteFocused(m2);
    // Move focus to an entry outside scope members (not in members, but focused !== null).
    activeId = 'outside';
    center.noteFocused(outside);

    expect(center.focusInScope(scope, 'next')).toBe(true);
    expect(focused).toEqual(['m3']);
  });
});
