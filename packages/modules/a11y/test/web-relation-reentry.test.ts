import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createA11ySemanticObjectRef,
  type A11ySemanticObjectRef,
  type A11ySemanticObjectSnapshot,
} from '@proto.ui/core';
import { createWebA11yProjectionRegistry } from '../src/web';

const attr = 'aria-labelledby';

class ReentrantRelationSource extends HTMLElement {
  static observedAttributes = [attr];
  readonly values: Array<string | null> = [];
  next: ((value: string | null) => void) | undefined;

  attributeChangedCallback(_name: string, _previous: string | null, value: string | null) {
    this.values.push(value);
    const handler = this.next;
    if (!handler) return;
    this.next = undefined;
    handler(value);
  }
}
customElements.define('test-authored-id-relation-source', ReentrantRelationSource);

const semantic = (
  ref: A11ySemanticObjectRef,
  relation?: A11ySemanticObjectRef
): A11ySemanticObjectSnapshot =>
  relation
    ? {
        objectRef: ref,
        states: {},
        actions: {},
        relations: { labelledBy: [relation] },
        relationModes: { labelledBy: 'append' },
      }
    : { objectRef: ref, states: {}, actions: {}, relations: {} };

afterEach(() => document.body.replaceChildren());

function setup() {
  const registry = createWebA11yProjectionRegistry({ idPrefix: 'only-authored-id-expected' });
  const source = document.createElement(
    'test-authored-id-relation-source'
  ) as ReentrantRelationSource;
  source.setAttribute(attr, 'host-label');
  const label = (id: string) => {
    const ref = createA11ySemanticObjectRef();
    const target = document.createElement('span');
    target.id = id;
    document.body.append(target);
    const project = registry.createProjector(() => target);
    project(semantic(ref));
    return { ref, target, project };
  };
  const peer = label('peer-label');
  const first = label('first-label');
  const last = label('last-label');
  document.body.append(source);
  const peerRef = createA11ySemanticObjectRef();
  const ownerRef = createA11ySemanticObjectRef();
  const peerOwner = registry.createProjector(() => source);
  const sourceOwner = registry.createProjector(() => source);
  peerOwner(semantic(peerRef, peer.ref));
  expect(source.getAttribute(attr)).toBe('host-label peer-label');
  source.values.length = 0;
  return { source, peer, first, last, sourceOwner, peerOwner, ownerRef };
}

describe('synchronous source relation changes while writing an authored target', () => {
  it.each(['swap', 'detach', 'host-write'] as const)(
    'does not leak ownership after reentrant %s',
    (mode) => {
      const f = setup();
      const edits: Array<string | null> = [];
      f.source.next = (value) => {
        edits.push(value);
        if (mode === 'swap') f.sourceOwner(semantic(f.ownerRef, f.last.ref));
        if (mode === 'detach') f.sourceOwner.detach?.();
        if (mode === 'host-write') f.source.setAttribute(attr, 'new-author-label');
      };
      f.sourceOwner(semantic(f.ownerRef, f.first.ref));
      const immediately = f.source.getAttribute(attr);
      f.sourceOwner.dispose?.();
      const withPeer = f.source.getAttribute(attr);
      f.peerOwner.dispose?.();
      const afterBoth = f.source.getAttribute(attr);
      const authoredIds = [f.peer.target.id, f.first.target.id, f.last.target.id];
      for (const record of [f.peer, f.first, f.last]) record.project.dispose?.();
      const afterTargetCleanup = f.source.getAttribute(attr);
      expect(edits).toEqual(['host-label peer-label first-label']);
      expect(authoredIds).toEqual(['peer-label', 'first-label', 'last-label']);
      expect({
        immediately,
        withPeer,
        afterBoth,
        afterTargetCleanup,
      }).toEqual({
        immediately:
          mode === 'swap'
            ? 'host-label peer-label last-label'
            : mode === 'detach'
              ? 'host-label peer-label'
              : 'new-author-label',
        withPeer: mode === 'host-write' ? 'new-author-label' : 'host-label peer-label',
        afterBoth: mode === 'host-write' ? 'new-author-label' : 'host-label',
        afterTargetCleanup: mode === 'host-write' ? 'new-author-label' : 'host-label',
      });
    }
  );
});

it('keeps a relation reintroduced inside the native clearance callback', () => {
  const f = setup();
  f.sourceOwner(semantic(f.ownerRef, f.first.ref));
  expect(f.source.getAttribute(attr)).toBe('host-label peer-label first-label');
  f.source.values.length = 0;
  const edits: Array<string | null> = [];
  f.source.next = (value) => {
    edits.push(value);
    f.sourceOwner(semantic(f.ownerRef, f.first.ref));
  };
  f.sourceOwner(semantic(f.ownerRef, f.last.ref));
  const immediately = f.source.getAttribute(attr);
  f.sourceOwner.dispose?.();
  const withPeer = f.source.getAttribute(attr);
  f.peerOwner.dispose?.();
  const afterBoth = f.source.getAttribute(attr);
  for (const target of [f.peer, f.first, f.last]) target.project.dispose?.();
  expect(edits).toEqual(['host-label peer-label']);
  expect(immediately).toBe('host-label peer-label first-label');
  expect(withPeer).toBe('host-label peer-label');
  expect(afterBoth).toBe('host-label');
});

it('does not overwrite the latest projection from an update pre-clear callback', () => {
  const f = setup();
  f.sourceOwner(semantic(f.ownerRef, f.first.ref));
  expect(f.source.getAttribute(attr)).toBe('host-label peer-label first-label');
  f.source.values.length = 0;
  const edits: Array<string | null> = [];
  f.source.next = (value) => {
    edits.push(value);
    f.sourceOwner(semantic(f.ownerRef, f.last.ref));
  };
  f.sourceOwner(semantic(f.ownerRef));
  const immediately = f.source.getAttribute(attr);
  f.sourceOwner.dispose?.();
  const withPeer = f.source.getAttribute(attr);
  f.peerOwner.dispose?.();
  const afterBoth = f.source.getAttribute(attr);
  for (const target of [f.peer, f.first, f.last]) target.project.dispose?.();
  const afterTargetCleanup = f.source.getAttribute(attr);
  expect(edits).toEqual(['host-label peer-label']);
  expect({ immediately, withPeer, afterBoth, afterTargetCleanup }).toEqual({
    immediately: 'host-label peer-label last-label',
    withPeer: 'host-label peer-label',
    afterBoth: 'host-label',
    afterTargetCleanup: 'host-label',
  });
});

it.each(['update-pre-clear', 'apply-before-replace'] as const)(
  'restores unchanged ordered relation refs after a scalar-only publication in %s',
  (phase) => {
    const f = setup();
    const initial = semantic(f.ownerRef, f.first.ref);
    const ordered = (first: A11ySemanticObjectRef, last: A11ySemanticObjectRef) => ({
      ...initial,
      relations: { labelledBy: [first, last] },
    });
    const previous = ordered(f.first.ref, f.last.ref);
    const next = ordered(f.last.ref, f.first.ref);
    const nested = {
      ...(phase === 'update-pre-clear' ? previous : next),
      states: { busy: true },
    };
    f.sourceOwner(previous);
    expect(f.source.getAttribute(attr)).toBe('host-label peer-label first-label last-label');
    f.source.values.length = 0;
    f.source.next = () => f.sourceOwner(nested);
    f.sourceOwner(phase === 'update-pre-clear' ? semantic(f.ownerRef) : next);
    const immediately = f.source.getAttribute(attr);
    const busy = f.source.getAttribute('aria-busy');
    const valuesAtReturn = f.source.values.slice();
    f.sourceOwner.dispose?.();
    expect(f.source.getAttribute('aria-busy')).toBeNull();
    const withPeer = f.source.getAttribute(attr);
    f.peerOwner.dispose?.();
    const afterBoth = f.source.getAttribute(attr);
    for (const target of [f.peer, f.first, f.last]) target.project.dispose?.();
    const afterTargetCleanup = f.source.getAttribute(attr);
    const expected =
      phase === 'update-pre-clear'
        ? 'host-label peer-label first-label last-label'
        : 'host-label peer-label last-label first-label';
    expect({ immediately, busy, valuesAtReturn, withPeer, afterBoth, afterTargetCleanup }).toEqual({
      immediately: expected,
      busy: 'true',
      valuesAtReturn: ['host-label peer-label', expected],
      withPeer: 'host-label peer-label',
      afterBoth: 'host-label',
      afterTargetCleanup: 'host-label',
    });
  }
);

it('preserves an earlier relation key added during the last relation write', () => {
  const f = setup();
  const labelledBy = semantic(f.ownerRef, f.first.ref);
  f.source.next = () =>
    f.sourceOwner({
      ...labelledBy,
      relations: { ...labelledBy.relations, controls: [f.last.ref] },
    });
  f.sourceOwner(labelledBy);
  const immediateLabel = f.source.getAttribute(attr);
  const immediateControls = f.source.getAttribute('aria-controls');
  f.sourceOwner.dispose?.();
  expect(f.source.getAttribute('aria-controls')).toBeNull();
  expect(f.source.getAttribute(attr)).toBe('host-label peer-label');
  f.peerOwner.dispose?.();
  expect(f.source.getAttribute(attr)).toBe('host-label');
  for (const target of [f.peer, f.first, f.last]) target.project.dispose?.();
  expect(immediateLabel).toBe('host-label peer-label first-label');
  expect(immediateControls).toBe('last-label');
});

it('does not resurrect a projector disposed synchronously during scalar attribute writes', () => {
  const f = setup();
  const initial = { ...semantic(f.ownerRef, f.first.ref), states: { busy: false } };
  f.sourceOwner(initial);
  expect(f.source.getAttribute('aria-busy')).toBe('false');

  const origSetAttr = f.source.setAttribute.bind(f.source);
  const spy = vi.spyOn(f.source, 'setAttribute').mockImplementation((name, value) => {
    origSetAttr(name, value);
    if (name === 'aria-busy' && value === 'true') {
      f.sourceOwner.dispose?.();
    }
  });
  try {
    f.sourceOwner({ ...initial, states: { busy: true }, relations: { controls: 'panel-after' } });
  } finally {
    spy.mockRestore();
  }

  expect(f.sourceOwner.isBound?.()).toBe(false);
  expect(f.source.getAttribute('aria-busy')).toBeNull();
  expect(f.source.getAttribute('aria-controls')).toBeNull();
  f.peerOwner.dispose?.();
  for (const target of [f.peer, f.first, f.last]) target.project.dispose?.();
});

it('does not overwrite a newer snapshot applied reentrantly during scalar writes', () => {
  const f = setup();
  const initial = { ...semantic(f.ownerRef, f.first.ref), states: { busy: false } };
  f.sourceOwner(initial);

  let reentered = false;
  const origSetAttr = f.source.setAttribute.bind(f.source);
  const spy = vi.spyOn(f.source, 'setAttribute').mockImplementation((name, value) => {
    origSetAttr(name, value);
    if (!reentered && name === 'aria-busy' && value === 'true') {
      reentered = true;
      f.sourceOwner({
        ...initial,
        states: { busy: false },
        relations: { controls: 'newer-panel' },
      });
    }
  });
  try {
    f.sourceOwner({
      ...initial,
      states: { busy: true },
      relations: { controls: 'stale-panel' },
    });
  } finally {
    spy.mockRestore();
  }

  expect(f.source.getAttribute('aria-busy')).toBe('false');
  expect(f.source.getAttribute('aria-controls')).toBe('newer-panel');
  f.sourceOwner.dispose?.();
  f.peerOwner.dispose?.();
  for (const target of [f.peer, f.first, f.last]) target.project.dispose?.();
});

it.each(['retire', 'replace'] as const)(
  'keeps the ordered reference group atomic when a later ID write triggers %s of an earlier target',
  (mode) => {
    const registry = createWebA11yProjectionRegistry({ idPrefix: 'ordered-reentry' });
    const source = document.body.appendChild(document.createElement('div'));
    const first = document.body.appendChild(document.createElement('span'));
    first.id = 'ordered-first-' + mode;
    const firstRef = createA11ySemanticObjectRef();
    const secondRef = createA11ySemanticObjectRef();
    const otherRef = createA11ySemanticObjectRef();
    const sourceRef = createA11ySemanticObjectRef();
    const firstProjector = registry.createProjector(() => first);
    firstProjector(semantic(firstRef));

    let changed = false;
    const tag = 'test-ordered-reference-target-' + mode;
    class LaterTarget extends HTMLElement {
      static observedAttributes = ['id'];
      attributeChangedCallback(_name: string, _old: string | null, id: string | null) {
        if (!id || changed) return;
        changed = true;
        if (mode === 'retire') firstProjector.detach?.();
        else firstProjector(semantic(otherRef));
      }
    }
    customElements.define(tag, LaterTarget);
    const second = document.body.appendChild(document.createElement(tag));
    const secondProjector = registry.createProjector(() => second);
    secondProjector(semantic(secondRef));
    const sourceProjector = registry.createProjector(() => source);
    const group = { ...semantic(sourceRef), relations: { labelledBy: [firstRef, secondRef] } };
    sourceProjector(group);
    const immediate = source.getAttribute(attr);
    if (mode === 'retire') firstProjector.reactivate?.();
    firstProjector(semantic(firstRef));
    const restored = source.getAttribute(attr);
    const expected = first.id + ' ' + second.id;
    // An authored order change still publishes both current references, not their prior order.
    sourceProjector({ ...group, relations: { labelledBy: [secondRef, firstRef] } });
    const reversed = source.getAttribute(attr);
    const reverseExpected = second.id + ' ' + first.id;
    sourceProjector.dispose?.();
    firstProjector.dispose?.();
    secondProjector.dispose?.();
    expect({ changed, immediate, restored, reversed, retired: source.getAttribute(attr) }).toEqual({
      changed: true,
      immediate: null,
      restored: expected,
      reversed: reverseExpected,
      retired: null,
    });
  }
);

it('does not republish an obsolete ordered group after a synchronous target retirement during replacement', () => {
  const f = setup();
  const first = {
    ...semantic(f.ownerRef, f.first.ref),
    relations: { labelledBy: [f.first.ref, f.last.ref] },
  };
  f.sourceOwner(first);
  expect(f.source.getAttribute(attr)).toBe('host-label peer-label first-label last-label');
  f.source.next = () => f.first.project.detach?.();
  f.sourceOwner({ ...first, relations: { labelledBy: [f.last.ref, f.first.ref] } });
  const immediate = f.source.getAttribute(attr);

  f.first.project.reactivate?.();
  f.first.project(semantic(f.first.ref));
  const restored = f.source.getAttribute(attr);
  f.sourceOwner.dispose?.();
  f.peerOwner.dispose?.();
  for (const target of [f.peer, f.first, f.last]) target.project.dispose?.();
  expect({ immediate, restored, retired: f.source.getAttribute(attr) }).toEqual({
    immediate: 'host-label peer-label',
    restored: 'host-label peer-label last-label first-label',
    retired: 'host-label',
  });
});
