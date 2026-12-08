import { describe, expect, it } from 'vitest';
import { createA11ySemanticObjectRef } from '@proto.ui/core';
import { applyWebA11ySnapshot, clearWebA11ySnapshot, createWebA11yProjector } from '../src/web';

describe('module-a11y web projector', () => {
  it('keeps stateless scalar writes, heading cleanup and appended relations in order', () => {
    const writes: Array<[string, string | null]> = [];
    class SnapshotTarget extends HTMLElement {
      static observedAttributes = [
        'role',
        'aria-expanded',
        'aria-controls',
        'data-pui-a11y-actions',
        'aria-level',
        'aria-labelledby',
      ];
      attributeChangedCallback(name: string, _previous: string | null, value: string | null) {
        writes.push([name, value]);
      }
    }
    customElements.define('x-stateless-a11y-snapshot-target', SnapshotTarget);
    const target = document.createElement('x-stateless-a11y-snapshot-target');
    target.setAttribute('aria-labelledby', 'consumer-label');
    const previous = {
      objectRef: createA11ySemanticObjectRef(),
      role: 'heading',
      level: 2,
      states: {},
      actions: {},
      relations: { labelledBy: 'previous-label' },
      relationModes: { labelledBy: 'append' as const },
    };
    applyWebA11ySnapshot(target, previous);
    expect(target.getAttribute('aria-labelledby')).toBe('consumer-label previous-label');
    writes.length = 0;

    applyWebA11ySnapshot(
      target,
      {
        ...previous,
        role: 'button',
        level: undefined,
        states: { expanded: true },
        actions: { press: {} },
        relations: { labelledBy: 'current-label', controls: 'next-target' },
      },
      previous
    );

    expect(writes).toEqual([
      ['role', 'button'],
      ['aria-expanded', 'true'],
      ['aria-controls', 'next-target'],
      ['data-pui-a11y-actions', 'press'],
      ['aria-level', null],
      ['aria-labelledby', 'consumer-label current-label'],
    ]);
  });

  it('projects boolean multiple selection and retires only its owned attribute', () => {
    const target = document.createElement('div');
    target.setAttribute('aria-multiselectable', 'false');
    const project = createWebA11yProjector(target);
    const snapshot = {
      objectRef: createA11ySemanticObjectRef(),
      role: 'grid',
      states: { multiSelectable: true as unknown },
      actions: {},
      relations: {},
    };
    project(snapshot);
    expect(target.getAttribute('aria-multiselectable')).toBe('true');
    project({ ...snapshot, states: { multiSelectable: false } });
    expect(target.getAttribute('aria-multiselectable')).toBe('false');
    project({ ...snapshot, states: { multiSelectable: 'yes' } });
    expect(target.hasAttribute('aria-multiselectable')).toBe(false);
    project(snapshot);
    project.dispose?.();
    expect(target.getAttribute('aria-multiselectable')).toBe('false');
  });
  it('rebinds heading role and level without leaving stale attributes', () => {
    const first = document.createElement('div');
    const second = document.createElement('div');
    let target: HTMLElement | null = first;
    const project = createWebA11yProjector(() => target);
    const objectRef = createA11ySemanticObjectRef();

    project({
      objectRef,
      role: 'heading',
      id: undefined,
      name: undefined,
      description: undefined,
      states: {},
      actions: {},
      relations: {},
      tree: undefined,
      level: 2,
    });
    expect(first.getAttribute('role')).toBe('heading');
    expect(first.getAttribute('aria-level')).toBe('2');

    target = null;
    project({
      objectRef,
      role: 'heading',
      id: undefined,
      name: undefined,
      description: undefined,
      states: {},
      actions: {},
      relations: {},
      tree: undefined,
      level: 4,
    });
    expect(first.hasAttribute('role')).toBe(false);
    expect(first.hasAttribute('aria-level')).toBe(false);

    target = second;
    project({
      objectRef,
      role: 'heading',
      id: undefined,
      name: undefined,
      description: undefined,
      states: {},
      actions: {},
      relations: {},
      tree: undefined,
      level: 4,
    });
    expect(second.getAttribute('role')).toBe('heading');
    expect(second.getAttribute('aria-level')).toBe('4');

    project({
      objectRef,
      role: 'button',
      id: undefined,
      name: undefined,
      description: undefined,
      states: {},
      actions: {},
      relations: {},
      tree: undefined,
      level: 2,
    });
    expect(second.getAttribute('role')).toBe('button');
    expect(second.hasAttribute('aria-level')).toBe(false);

    project({
      objectRef,
      role: 'heading',
      id: undefined,
      name: undefined,
      description: undefined,
      states: {},
      actions: {},
      relations: {},
      tree: undefined,
      level: 0,
    });
    expect(second.hasAttribute('aria-level')).toBe(false);

    project({
      role: 'heading',
      objectRef,
      id: undefined,
      name: undefined,
      description: undefined,
      states: {},
      actions: {},
      relations: {},
      tree: undefined,
      level: 4,
    });
    expect(second.getAttribute('aria-level')).toBe('4');
  });

  it('preserves a host-owned aria-level when no coherent level was projected', () => {
    const target = document.createElement('div');
    target.setAttribute('aria-level', '7');
    const project = createWebA11yProjector(target);

    const objectRef = createA11ySemanticObjectRef();
    project({
      role: 'button',
      id: undefined,
      objectRef,
      name: undefined,
      description: undefined,
      states: {},
      actions: {},
      relations: {},
      tree: undefined,
      level: 2,
    });
    expect(target.getAttribute('aria-level')).toBe('7');
    project.clearHeadingLevel?.();

    expect(target.getAttribute('aria-level')).toBe('7');
  });

  it('shares the lazy default projection registry across createWebA11yProjector calls', () => {
    const source = document.createElement('div');
    const label = document.createElement('span');
    const sourceRef = createA11ySemanticObjectRef();
    const labelRef = createA11ySemanticObjectRef();
    const projectSource = createWebA11yProjector(source);
    const projectLabel = createWebA11yProjector(label);
    try {
      projectLabel({ objectRef: labelRef, states: {}, actions: {}, relations: {} });
      projectSource({
        objectRef: sourceRef,
        states: {},
        actions: {},
        relations: { labelledBy: [labelRef] },
      });
      expect(label.id).toMatch(/^pui-a11y-/);
      expect(source.getAttribute('aria-labelledby')).toBe(label.id);
    } finally {
      projectSource.dispose?.();
      projectLabel.dispose?.();
    }
    expect(source.hasAttribute('aria-labelledby')).toBe(false);
    expect(label.hasAttribute('id')).toBe(false);
  });

  it('clears stateless snapshot attributes while preserving host appended tokens', () => {
    const target = document.createElement('div');
    target.setAttribute('aria-labelledby', 'host-label');
    const snapshot = {
      objectRef: createA11ySemanticObjectRef(),
      role: 'heading',
      level: 3,
      states: { expanded: true, rowCount: 4, posInSet: 2 },
      actions: { press: {} },
      relations: { labelledBy: 'owned-label', controls: 'panel-1' },
      relationModes: { labelledBy: 'append' as const },
    };
    applyWebA11ySnapshot(target, snapshot);
    expect(target.getAttribute('role')).toBe('heading');
    expect(target.getAttribute('aria-level')).toBe('3');
    expect(target.getAttribute('aria-rowcount')).toBe('4');
    expect(target.getAttribute('aria-posinset')).toBe('2');
    expect(target.getAttribute('aria-labelledby')).toBe('host-label owned-label');
    expect(target.getAttribute('aria-controls')).toBe('panel-1');

    clearWebA11ySnapshot(target, snapshot);
    expect(target.hasAttribute('role')).toBe(false);
    expect(target.hasAttribute('aria-level')).toBe(false);
    expect(target.hasAttribute('aria-expanded')).toBe(false);
    expect(target.hasAttribute('aria-rowcount')).toBe(false);
    expect(target.hasAttribute('aria-posinset')).toBe(false);
    expect(target.hasAttribute('data-pui-a11y-actions')).toBe(false);
    expect(target.hasAttribute('aria-controls')).toBe(false);
    expect(target.getAttribute('aria-labelledby')).toBe('host-label');
  });

  it('strips previously appended relation tokens when a relation key is omitted from the next snapshot', () => {
    const target = document.createElement('div');
    target.setAttribute('aria-labelledby', 'host-label');
    const objectRef = createA11ySemanticObjectRef();
    const first = {
      objectRef,
      states: {},
      actions: {},
      relations: { labelledBy: 'owned-label' },
      relationModes: { labelledBy: 'append' as const },
    };
    const next = {
      objectRef,
      states: {},
      actions: {},
      relations: {},
      relationModes: {},
    };
    applyWebA11ySnapshot(target, first);
    expect(target.getAttribute('aria-labelledby')).toBe('host-label owned-label');

    applyWebA11ySnapshot(target, next, first);
    expect(target.getAttribute('aria-labelledby')).toBe('host-label');
  });
});
