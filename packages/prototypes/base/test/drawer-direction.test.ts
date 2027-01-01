import { afterEach, describe, expect, it } from 'vitest';
import { definePrototype } from '@proto.ui/core/authoring';
import { AdaptToWebComponent, setElementProps } from '@proto.ui/adapter-web-component';
import * as base from '../src/drawer';
import { asDrawerAcceptedSide } from '../src/drawer/accepted-side.proto';
import * as shadcn from '../../shadcn/src/drawer';

const roots: HTMLElement[] = [];
let created = 0,
  disposed = 0,
  id = 0;
const register = (p: any) =>
  AdaptToWebComponent(p, {
    diagnostics: {
      onLifecycleEvent(e) {
        if (e.type === 'instance.created') created++;
        if (e.type === 'instance.dispose.done') disposed++;
      },
    },
  });
for (const p of [
  base.drawerRoot,
  base.drawerContent,
  shadcn.drawerRoot,
  shadcn.drawerContent,
  shadcn.drawerHeader,
  shadcn.drawerFooter,
  shadcn.drawerTitle,
])
  register(p);
const flush = async () => {
  for (let i = 0; i < 25; i++) await Promise.resolve();
};
afterEach(async () => {
  roots.splice(0).forEach((r) => r.remove());
  await flush();
  await expect.poll(() => disposed).toBe(created);
});
function fixture(side = 'bottom', mixed = false) {
  const root = document.createElement(mixed ? base.drawerRoot.name : shadcn.drawerRoot.name);
  const content = document.createElement(shadcn.drawerContent.name) as any;
  setElementProps(root, { defaultOpen: false });
  setElementProps(content, { side, enterDuration: 0, leaveDuration: 0 });
  const header = document.createElement(shadcn.drawerHeader.name) as any;
  content.append(header);
  root.append(content);
  roots.push(root);
  return { root, content, header };
}
type Facts = { read?: () => string; values: string[] };
function probe(facts: Facts) {
  const name = `x-drawer-side-probe-${++id}`;
  register(
    definePrototype({
      name,
      setup(def) {
        const { side } = asDrawerAcceptedSide();
        def.expose.state('side', side);
        def.observe(
          side,
          def.action('seen', (run) => void facts.values.push(run.get(side)))
        );
        return (r) => r.el('div', {}, [r.slot()]);
      },
    })
  );
  const element = document.createElement(name) as any;
  facts.read = () => element.getExposes().side.get();
  return element as HTMLElement;
}
const tokens = (node: Element) => (node.getAttribute('data-pui-style') ?? '').split(' ');

describe('owner-local Drawer direction', () => {
  it.each(['top', 'right', 'bottom', 'left'])(
    'initial %s side reaches Header through accepted Content',
    async (side) => {
      const p = fixture(side),
        facts = { values: [] } as Facts;
      p.header.append(probe(facts));
      document.body.append(p.root);
      await flush();
      expect(facts.read!()).toBe(side);
      expect(Object.keys(p.header.getExposes())).toEqual([]);
      expect(tokens(p.header)).toEqual(
        expect.arrayContaining(['flex', 'flex-col', 'gap-0.5', 'p-4'])
      );
      expect(tokens(p.header).includes('text-center')).toBe(side === 'top' || side === 'bottom');
    }
  );
  it('valid-invalid-valid updates retain accepted side and remove stale directional rules', async () => {
    const p = fixture('top');
    document.body.append(p.root);
    await flush();
    setElementProps(p.content, { side: 'diagonal' });
    await flush();

    expect(tokens(p.header)).toContain('text-center');
    setElementProps(p.content, { side: 'left' });
    await flush();

    expect(tokens(p.header)).not.toContain('text-center');
    setElementProps(p.content, { side: 'bottom', maxExtent: { unit: 'logical', value: -1 } });
    await flush();

    setElementProps(p.content, { side: 'bottom', maxExtent: { unit: 'logical', value: 300 } });
    await flush();

    expect(tokens(p.header)).toContain('text-center');
  });
  it('mixed families and nested Roots observe only their own Content, including missing local Content', async () => {
    const outer = fixture('top', true),
      inner = fixture('right', true);
    const emptyRoot = document.createElement(base.drawerRoot.name);
    roots.push(emptyRoot);
    const a = { values: [] } as Facts,
      b = { values: [] } as Facts;
    const missing = { values: [] } as Facts;
    outer.header.append(probe(a));
    inner.header.append(probe(b));
    emptyRoot.append(probe(missing));
    outer.content.append(inner.root, emptyRoot);
    document.body.append(outer.root);
    await flush();
    expect(a.read!()).toBe('top');
    expect(b.read!()).toBe('right');
    expect(missing.read!()).toBe('');
    setElementProps(outer.content, { side: 'left' });
    await flush();
    expect(a.read!()).toBe('left');
    expect(b.read!()).toBe('right');
    expect(missing.read!()).toBe('');
    inner.root.remove();
    await flush();
    const count = b.values.length;
    setElementProps(outer.content, { side: 'bottom' });
    await flush();
    expect(b.values).toHaveLength(count);
  });
  it('an early observer binds late Content, releases replacement, and does not retain retired subscriptions', async () => {
    const root = document.createElement(base.drawerRoot.name);
    roots.push(root);
    const facts = { values: [] } as Facts;
    root.append(probe(facts));
    document.body.append(root);
    await flush();
    expect(facts.read!()).toBe('');
    const old = document.createElement(base.drawerContent.name) as any;
    setElementProps(old, { side: 'top', enterDuration: 0, leaveDuration: 0 });
    old.append(root.firstElementChild!);
    root.append(old);
    await flush();
    expect(facts.read!()).toBe('top');
    root.append(old.firstElementChild!);
    old.remove();
    await flush();
    expect(facts.read!()).toBe('');
    const next = document.createElement(base.drawerContent.name);
    setElementProps(next, { side: 'right', enterDuration: 0, leaveDuration: 0 });
    next.append(root.firstElementChild!);
    root.append(next);
    await flush();
    expect(facts.read!()).toBe('right');
  });
  it('retained observer reparent clears stale context and rebinds only once', async () => {
    const p = fixture('top');
    const facts = { values: [] } as Facts;
    const observer = probe(facts);
    p.header.append(observer);
    document.body.append(p.root);
    await flush();
    expect(facts.read!()).toBe('top');
    p.root.append(observer);
    await flush();
    expect(facts.read!()).toBe('');
    p.header.append(observer);
    await flush();
    expect(facts.read!()).toBe('top');
    const before = facts.values.length;
    setElementProps(p.content, { side: 'left' });
    await flush();
    expect(facts.read!()).toBe('left');
    expect(facts.values.slice(before)).toEqual(['left']);
  });
  it('removing the owner during direction publication stops later observation', async () => {
    const p = fixture('top');
    const facts = { values: [] } as Facts;
    const observer = probe(facts);
    p.header.append(observer);
    document.body.append(p.root);
    await flush();
    (observer as any).getExposes().side.subscribe((event: any) => {
      if (event.type === 'next' && event.next === 'left') p.root.remove();
    });
    setElementProps(p.content, { side: 'left' });
    await flush();
    expect(p.root.isConnected).toBe(false);
    const count = facts.values.length;
    await flush();
    expect(facts.values).toHaveLength(count);
  });
});
