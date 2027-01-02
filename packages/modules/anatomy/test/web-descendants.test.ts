import { expect, it, vi } from 'vitest';
import { PartParticipant } from '../src/web';

type Roles = { root: object; section: object; item: object };

it('tracks logical ancestors across portals, reorder, reparent and nested roots', async () => {
  const root = new PartParticipant<Roles, 'root'>('root', true);
  const nested = new PartParticipant<Roles, 'root'>('root', true);
  const left = new PartParticipant<Roles, 'section'>('section', false);
  const right = new PartParticipant<Roles, 'section'>('section', false);
  const a = new PartParticipant<Roles, 'item'>('item', false);
  const b = new PartParticipant<Roles, 'item'>('item', false);
  const inner = new PartParticipant<Roles, 'item'>('item', false);
  const controller = new AbortController();
  const container = document.createElement('div');
  document.body.append(container);
  const attach = (
    part: PartParticipant<Roles, keyof Roles>,
    parent = container,
    surface?: () => Element | null
  ) => {
    const node = document.createElement('div');
    parent.append(node);
    part.attach(node, controller.signal, {}, undefined, surface);
    return node;
  };
  const settle = async () => {
    await Promise.resolve();
    await Promise.resolve();
  };
  try {
    const host = attach(root);
    const section = attach(left, host);
    attach(right, host);
    attach(nested, section);
    inner.bind(nested);
    attach(inner, section);
    a.bind(left);
    b.bind(left);
    const first = attach(a, container, () => null);
    const second = attach(b);
    left.bind(root);
    right.bind(root);
    await settle();
    const [parent, sibling] = root.partsOf('section');
    const ids = () => root.descendantsOf(parent!, 'item').map((p) => p.id);
    expect(root.domain!.surfacesOf('item')).toEqual([second]);
    expect(ids()).toEqual([a.idOfSelf(), b.idOfSelf()]);
    expect(root.descendantsOf(parent!, 'section')).toEqual([]);
    expect(root.descendantsOf({ id: parent!.id }, 'item')).toEqual([]);
    expect(nested.descendantsOf(parent!, 'item')).toEqual([]);
    expect(root.descendantsOf(root.partsOf('root')[0]!, 'item')).toHaveLength(2);
    const compare = vi.spyOn(section, 'compareDocumentPosition');
    expect(left.idOfSelf()).toBe(parent!.id);
    expect(ids()).toHaveLength(2);
    expect(compare).not.toHaveBeenCalled();
    compare.mockRestore();
    section.remove();
    expect(left.idOfSelf()).toBe('');
    expect(ids()).toEqual([]);
    host.prepend(section);
    expect(ids()).toEqual([a.idOfSelf(), b.idOfSelf()]);
    const changes: string[][] = [];
    const stop = root.domain!.subscribe('item', () => changes.push(ids()));
    container.insertBefore(second, first);
    await settle();
    await vi.waitFor(() => expect(changes).toEqual([[b.idOfSelf(), a.idOfSelf()]]));
    a.bind(right);
    await settle();
    expect(changes.at(-1)).toEqual([b.idOfSelf()]);
    expect(root.descendantsOf(sibling!, 'item')[0]?.id).toBe(a.idOfSelf());
    left.bind(nested);
    await settle();
    expect(root.descendantsOf(parent!, 'item')).toEqual([]);
    expect(nested.descendantsOf(nested.partsOf('section')[0]!, 'item')[0]?.id).toBe(b.idOfSelf());
    stop();
    left.bind(root);
    await settle();
    expect(ids()).toEqual([]);
    const renewed = root.partsOf('section').find((part) => part.id === parent!.id)!;
    expect(root.descendantsOf(renewed, 'item').map((part) => part.id)).toEqual([b.idOfSelf()]);
    expect(changes.at(-1)).toEqual([]);
  } finally {
    controller.abort();
    container.remove();
  }
});

it('propagates a late domain through an intermediate scope that attaches after its child', () => {
  const root = new PartParticipant<Roles, 'root'>('root', true);
  const outer = new PartParticipant<Roles, 'section'>('section', false);
  const inner = new PartParticipant<Roles, 'section'>('section', false);
  const item = new PartParticipant<Roles, 'item'>('item', false);
  const life = new AbortController();
  const container = document.createElement('div');
  document.body.append(container);
  const attach = (part: PartParticipant<Roles, keyof Roles>) => {
    const node = document.createElement('div');
    container.append(node);
    part.attach(node, life.signal, {});
  };
  try {
    attach(root);
    inner.bind(outer);
    item.bind(inner);
    attach(item);
    outer.bind(root);
    attach(inner);
    attach(outer);
    const sections = root.partsOf('section');
    expect(sections).toHaveLength(2);
    const items = root.partsOf('item');
    expect(items).toHaveLength(1);
    expect(items[0]!.id).toBe(item.idOfSelf());
    for (const section of sections) {
      expect(root.descendantsOf(section, 'item')).toEqual(items);
    }
  } finally {
    life.abort();
    container.remove();
  }
});

it('retires the old lease even when a replacement uses the same node and id', () => {
  const root = new PartParticipant<Roles, 'root'>('root', true);
  const child = new PartParticipant<Roles, 'item'>('item', false);
  const first = new AbortController();
  const next = new AbortController();
  const node = document.createElement('div');
  document.body.append(node);
  try {
    root.attach(node, first.signal, {});
    child.bind(root);
    child.attach(node, next.signal, {});
    const [old] = root.partsOf('root');
    root.attach(node, next.signal, {});
    first.abort();
    const [current] = root.partsOf('root');
    expect(old!.id).toBe(current!.id);
    expect(root.descendantsOf(old!, 'item')).toEqual([]);
    expect(root.descendantsOf(current!, 'item')).toHaveLength(1);
    next.abort();
    expect(root.idOfSelf()).toBe('');
    expect(root.descendantsOf(current!, 'item')).toEqual([]);
  } finally {
    first.abort();
    next.abort();
    node.remove();
  }
});

it('keeps a logical scope alive without borrowing surfaces while its children reorder', () => {
  const root = new PartParticipant<Roles, 'root'>('root', true);
  const section = new PartParticipant<Roles, 'section'>('section', false);
  const life = new AbortController();
  const scope = new AbortController();
  const container = document.createElement('div');
  const first = document.createElement('button');
  const last = document.createElement('button');
  container.append(first, last);
  document.body.append(container);
  const logicalSurface = vi.fn(() => first);
  try {
    section.bind(root);
    section.attach(null, scope.signal, {}, undefined, logicalSurface);
    const [lease] = root.partsOf('section');
    expect(section.idOfSelf()).toBe(lease!.id);
    expect(root.domain!.surfacesOf('section')).toEqual([]);
    expect(logicalSurface).not.toHaveBeenCalled();
    const ids = [first, null, last].map((node) => {
      const item = new PartParticipant<Roles, 'item'>('item', false);
      item.bind(section);
      item.attach(node, life.signal, {});
      return item.idOfSelf();
    });
    const descendants = () => root.descendantsOf(lease!, 'item').map((read) => read.id);
    expect(descendants()).toEqual(ids);
    last.after(first);
    expect(descendants()).toEqual([ids[2], ids[1], ids[0]]);
    expect(root.domain!.surfacesOf('item')).toEqual([last, first]);
    scope.abort();
    expect(descendants()).toEqual([]);
  } finally {
    scope.abort();
    life.abort();
    container.remove();
  }
});

it('queries mixed cell roles in one scope, preserving DOM interleaving and node-less registration positions', () => {
  type GridRoles = { root: object; cell: { label: string }; headerCell: { label: string } };
  const root = new PartParticipant<GridRoles, 'root'>('root', true);
  const nested = new PartParticipant<GridRoles, 'root'>('root', true);
  const life = new AbortController();
  const headerLife = new AbortController();
  const host = document.createElement('div');
  document.body.append(host);
  try {
    const first = document.createElement('div');
    const header = document.createElement('div');
    const second = document.createElement('div');
    host.append(header, first, second);
    const d1 = new PartParticipant<GridRoles, 'cell'>('cell', false);
    const logical = new PartParticipant<GridRoles, 'headerCell'>('headerCell', false);
    const h = new PartParticipant<GridRoles, 'headerCell'>('headerCell', false);
    const d2 = new PartParticipant<GridRoles, 'cell'>('cell', false);
    const outside = new PartParticipant<GridRoles, 'headerCell'>('headerCell', false);
    for (const part of [d1, logical, h, d2]) part.bind(root);
    outside.bind(nested);
    d1.attach(first, life.signal, { label: 'data1' });
    logical.attach(null, life.signal, { label: 'logical' });
    h.attach(header, headerLife.signal, { label: 'header' });
    d2.attach(second, life.signal, { label: 'data2' });
    outside.attach(null, life.signal, { label: 'foreign' });

    const union = () => root.partsOfRoles('cell', 'headerCell').map((lease) => lease().label);
    const primary = () => root.partsOf('cell').map((lease) => lease().label);
    expect(primary()).toEqual(['data1', 'data2']);
    expect(union()).toEqual(['header', 'logical', 'data1', 'data2']);
    const lease = root.partsOfRoles('cell', 'headerCell')[0]!;
    host.append(header);
    expect(union()).toEqual(['data1', 'logical', 'data2', 'header']);
    expect(root.partsOfRoles('cell', 'headerCell')[3]).toBe(lease);
    expect(primary()).toEqual(['data1', 'data2']);
    header.remove();
    expect(union()).toEqual(['data1', 'logical', 'data2']);
    host.prepend(header);
    expect(root.partsOfRoles('cell', 'headerCell')[0]).toBe(lease);
    headerLife.abort();
    expect(union()).toEqual(['data1', 'logical', 'data2']);
    expect(() => lease()).toThrow();
    expect(() => root.partsOfRoles('cell', 'cell')).toThrow(TypeError);
  } finally {
    headerLife.abort();
    life.abort();
    host.remove();
  }
});
