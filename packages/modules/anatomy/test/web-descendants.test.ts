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
    section.remove();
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
